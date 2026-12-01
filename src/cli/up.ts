import { existsSync } from "node:fs";
import path from "node:path";
import { startBoardServer } from "../server";
import type { Post, Reply } from "../shared/types";
import {
  configureTailscaleServe,
  detectLocalT3Url,
  getLocalHostname,
  getTailscaleInfo,
} from "../shared/tailscale";
import { hasLocalT3 } from "../t3/reader";
import { startLocalT3Watcher } from "../t3/relay";
import { loadConfig, saveConfig } from "./config";
import {
  ansi,
  checkLine,
  clockNow,
  copyToClipboard,
  formatPostEvent,
  formatReplyEvent,
  formatT3Log,
  kvLine,
  link,
  openUrlInBrowser,
  renderActiveSnapshot,
  renderHeaderBox,
  sectionLabel,
} from "./ui";

export interface UpFlags {
  port: number;
  httpsPort: number;
  tailscale: boolean;
  t3: boolean;
  notify: boolean;
  dbPath?: string;
}

async function ensureWebBuilt(): Promise<boolean> {
  const root = path.resolve(import.meta.dir, "..", "..");
  const indexHtml = path.join(root, "dist", "web", "index.html");
  if (existsSync(indexHtml)) return false;
  const proc = Bun.spawn(["bun", "run", path.join(root, "scripts", "build-web.ts")], {
    cwd: root,
    stdout: "ignore",
    stderr: "pipe",
  });
  await proc.exited;
  return true;
}

export async function runUp(flags: UpFlags): Promise<void> {
  const t0 = performance.now();
  const ts = await getTailscaleInfo();
  const hubHost = ts.hostName || getLocalHostname();

  console.log("");
  console.log(
    renderHeaderBox({
      title: "BOARD",
      subtitle: "v0.1.0",
      right: hubHost,
    })
  );
  console.log("");

  const builtWeb = await ensureWebBuilt();
  console.log(checkLine(true, "web ui", builtWeb ? "built bundle" : "ready"));

  let boardUrl = `http://127.0.0.1:${flags.port}`;
  let tailscaleDetail = "disabled (--no-tailscale)";
  let tailscaleOk = false;

  if (flags.tailscale && ts.available && ts.dnsName) {
    const served = await configureTailscaleServe(flags.port, flags.httpsPort);
    if (served.ok && served.url) {
      boardUrl = served.url;
      tailscaleOk = true;
      tailscaleDetail = `https :${flags.httpsPort} → 127.0.0.1:${flags.port}`;
    } else {
      boardUrl = `http://${ts.dnsName}:${flags.port}`;
      tailscaleDetail = `serve skipped (${served.error})`;
    }
  } else if (ts.available && ts.dnsName) {
    boardUrl = `http://${ts.dnsName}:${flags.port}`;
    tailscaleOk = true;
    tailscaleDetail = `tailnet http :${flags.port}`;
  } else if (flags.tailscale) {
    tailscaleDetail = "not running (using localhost)";
  }
  console.log(checkLine(tailscaleOk, "tailscale", tailscaleDetail));

  const running = startBoardServer({
    port: flags.port,
    hostname: "0.0.0.0",
    dbPath: flags.dbPath,
    hubHost,
    boardUrl,
    notifyMacos: flags.notify,
  });

  // Save default URL locally so `board post` / `board active` work with zero flags
  const existingCfg = loadConfig();
  if (!existingCfg.url || existingCfg.url.startsWith("http://127.0.0.1")) {
    saveConfig({ ...existingCfg, url: boardUrl });
  }

  let t3Watcher: ReturnType<typeof startLocalT3Watcher> = null;
  if (flags.t3 && hasLocalT3()) {
    const t3Url = await detectLocalT3Url();
    t3Watcher = startLocalT3Watcher(running.hub, {
      host: hubHost,
      t3Url,
    });
    await t3Watcher?.refreshNow();
    const localNode = running.hub.db.getT3Node(hubHost);
    const pCount = localNode?.payload.projects.length ?? 0;
    console.log(checkLine(true, "t3 watcher", `${pCount} projects · read-only`));
  } else {
    console.log(
      checkLine(false, "t3 watcher", flags.t3 ? "not installed (mcp bus only)" : "disabled")
    );
  }

  const elapsed = Math.round(performance.now() - t0);
  console.log(checkLine(true, "mcp server", `streamable http · ${elapsed}ms`));

  const mcpUrl = `${boardUrl}/mcp`;
  const handoffText = `We're using Board now: ${mcpUrl}`;

  console.log("");
  console.log(sectionLabel("Endpoints"));
  console.log(kvLine("UI", ansi.bold(link(boardUrl))));
  console.log(kvLine("MCP", ansi.cyan(link(mcpUrl))));
  console.log(kvLine("DOCS", ansi.dim(link(`${boardUrl}/llms.txt`))));

  console.log("");
  console.log(sectionLabel("Connect"));
  console.log(`  ${ansi.dim("$")} claude mcp add --transport http board ${ansi.cyan(mcpUrl)}`);
  console.log(`  ${ansi.dim("$")} board join ${ansi.dim(boardUrl)}`);
  console.log(`  ${ansi.dim("↳")} ${ansi.italic(`"${handoffText}"`)}`);

  if (process.stdin.isTTY) {
    console.log("");
    console.log(
      `  ${ansi.bold("c")} ${ansi.dim("copy handoff")}   ` +
        `${ansi.bold("s")} ${ansi.dim("status")}   ` +
        `${ansi.bold("o")} ${ansi.dim("open ui")}   ` +
        `${ansi.bold("q")} ${ansi.dim("quit")}`
    );
  }

  console.log("");
  console.log(sectionLabel("Live Activity"));

  // Subscribe to live hub events
  const unsub = running.hub.subscribe((ev) => {
    if (ev.type === "post") {
      console.log(formatPostEvent(ev.data as Post));
    } else if (ev.type === "reply") {
      console.log(formatReplyEvent(ev.data as Reply));
    } else if (ev.type === "t3_sync") {
      const info = ev.data as {
        host: string;
        projectCount: number;
        activeCount: number;
        firstSync: boolean;
      };
      const verb = info.firstSync ? "joined" : "updated";
      console.log(
        formatT3Log(
          info.host,
          `${verb} · ${info.activeCount} active · ${info.projectCount} projects`
        )
      );
    }
  });

  const shutdown = () => {
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
        // Ignore
      }
    }
    unsub();
    t3Watcher?.stop();
    running.stop();
    console.log(`\n${ansi.gray(clockNow())}  ${ansi.dim("Board stopped.")}`);
    process.exit(0);
  };

  if (process.stdin.isTTY) {
    try {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", async (chunk: string) => {
        if (chunk === "\u0003" || chunk === "q" || chunk === "Q") {
          shutdown();
          return;
        }
        if (chunk === "c" || chunk === "C") {
          const ok = await copyToClipboard(handoffText);
          console.log(
            `${ansi.gray(clockNow())}  ${ok ? ansi.green("✓") : ansi.yellow("·")} ${
              ok ? "Copied MCP handoff line to clipboard." : "Could not access clipboard."
            }`
          );
          return;
        }
        if (chunk === "o" || chunk === "O") {
          openUrlInBrowser(boardUrl);
          console.log(`${ansi.gray(clockNow())}  ${ansi.dim(`Opened ${boardUrl}`)}`);
          return;
        }
        if (chunk === "s" || chunk === "S") {
          console.log("");
          console.log(renderActiveSnapshot(running.hub.getState()));
          console.log("");
        }
      });
    } catch {
      // Non-fatal if raw mode unavailable
    }
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

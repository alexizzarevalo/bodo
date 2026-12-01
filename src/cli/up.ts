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
  clockNow,
  copyToClipboard,
  formatPostEvent,
  formatReplyEvent,
  formatT3Log,
  kvLine,
  link,
  openUrlInBrowser,
  renderActiveSnapshot,
} from "./ui";

export interface UpFlags {
  port: number;
  httpsPort: number;
  tailscale: boolean;
  t3: boolean;
  notify: boolean;
  dbPath?: string;
}

async function ensureWebBuilt(): Promise<void> {
  const root = path.resolve(import.meta.dir, "..", "..");
  const indexHtml = path.join(root, "dist", "web", "index.html");
  if (existsSync(indexHtml)) return;
  const proc = Bun.spawn(["bun", "run", path.join(root, "scripts", "build-web.ts")], {
    cwd: root,
    stdout: "ignore",
    stderr: "pipe",
  });
  await proc.exited;
}

export async function runUp(flags: UpFlags): Promise<void> {
  await ensureWebBuilt();

  const ts = await getTailscaleInfo();
  const hubHost = ts.hostName || getLocalHostname();

  let boardUrl = `http://127.0.0.1:${flags.port}`;
  if (flags.tailscale && ts.available && ts.dnsName) {
    const served = await configureTailscaleServe(flags.port, flags.httpsPort);
    boardUrl = served.ok && served.url ? served.url : `http://${ts.dnsName}:${flags.port}`;
  } else if (ts.available && ts.dnsName) {
    boardUrl = `http://${ts.dnsName}:${flags.port}`;
  }

  const running = startBoardServer({
    port: flags.port,
    hostname: "0.0.0.0",
    dbPath: flags.dbPath,
    hubHost,
    boardUrl,
    notifyMacos: flags.notify,
  });

  const existingCfg = loadConfig();
  if (!existingCfg.url || existingCfg.url.startsWith("http://127.0.0.1")) {
    saveConfig({ ...existingCfg, url: boardUrl });
  }

  let t3Watcher: ReturnType<typeof startLocalT3Watcher> = null;
  let t3Label = "";
  if (flags.t3 && hasLocalT3()) {
    const t3Url = await detectLocalT3Url();
    t3Watcher = startLocalT3Watcher(running.hub, { host: hubHost, t3Url });
    await t3Watcher?.refreshNow();
    const localNode = running.hub.db.getT3Node(hubHost);
    const pCount = localNode?.payload.projects.length ?? 0;
    t3Label = ` · T3 (${pCount})`;
  }

  const mcpUrl = `${boardUrl}/mcp`;
  const handoffText = `We're using Board now: ${mcpUrl}`;

  console.log("");
  console.log(`  ${ansi.green("●")} ${ansi.bold("Board")} ${ansi.dim(`· ${hubHost}${t3Label}`)}`);
  console.log("");
  console.log(kvLine("UI", link(boardUrl)));
  console.log(kvLine("MCP", ansi.cyan(link(mcpUrl))));

  if (process.stdin.isTTY) {
    console.log("");
    console.log(
      ansi.dim("  ") +
        `${ansi.bold("c")} ${ansi.dim("copy mcp")}  ` +
        `${ansi.bold("s")} ${ansi.dim("status")}  ` +
        `${ansi.bold("o")} ${ansi.dim("open")}  ` +
        `${ansi.bold("q")} ${ansi.dim("quit")}`
    );
  }
  console.log("");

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
      if (info.firstSync && info.host !== hubHost) {
        console.log(formatT3Log(info.host, `joined · ${info.projectCount} projects`));
      } else if (!info.firstSync) {
        console.log(formatT3Log(info.host, `${info.activeCount} active`));
      }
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
    console.log(`\n${ansi.gray(clockNow())}  ${ansi.dim("Stopped.")}`);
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
            `  ${ansi.gray(clockNow())}  ${ok ? ansi.green("✓") : ansi.yellow("·")} ${
              ok ? "Copied MCP handoff." : "Clipboard unavailable."
            }`
          );
          return;
        }
        if (chunk === "o" || chunk === "O") {
          openUrlInBrowser(boardUrl);
          return;
        }
        if (chunk === "s" || chunk === "S") {
          console.log("");
          console.log(renderActiveSnapshot(running.hub.getState()));
          console.log("");
        }
      });
    } catch {
      // Non-fatal
    }
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

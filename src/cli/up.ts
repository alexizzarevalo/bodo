import { existsSync } from "node:fs";
import path from "node:path";
import { startBoardServer } from "../server";
import type { NeedsYouItem, Post, Reply } from "../shared/types";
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
  installLaunchdService,
  isMacOS,
  isServiceInstalled,
  isServiceRunning,
  promptYesNo,
} from "./service";
import {
  ansi,
  clockNow,
  copyToClipboard,
  formatNeedsYouAlert,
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
  service: boolean;
  noPrompt: boolean;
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

  // Handle macOS launchd service detection & first-run opt-in prompt
  if (!flags.service && isMacOS()) {
    const svc = await isServiceRunning();
    if (svc.running) {
      const cfg = loadConfig();
      const url = cfg.url || `http://127.0.0.1:${flags.port}`;
      console.log("");
      console.log(
        `  ${ansi.green("●")} ${ansi.bold("Board")} ${ansi.dim(
          `service already running${svc.pid ? ` (pid ${svc.pid})` : ""}`
        )}`
      );
      console.log("");
      console.log(kvLine("UI", link(url)));
      console.log(kvLine("MCP", ansi.cyan(link(`${url}/mcp`))));
      console.log("");
      console.log(
        `  ${ansi.dim("Use")} ${ansi.bold("board watch")} ${ansi.dim("to follow live, or")} ${ansi.bold(
          "board service restart"
        )} ${ansi.dim("to reload.")}`
      );
      console.log("");
      return;
    }

    const cfg = loadConfig();
    if (!isServiceInstalled() && !cfg.servicePrompted && !flags.noPrompt && process.stdin.isTTY) {
      console.log("");
      const yes = await promptYesNo("Run Board in the background across reboots (launchd)?");
      saveConfig({ ...cfg, servicePrompted: true });
      if (yes) {
        const installed = await installLaunchdService({
          port: flags.port,
          httpsPort: flags.httpsPort,
          tailscale: flags.tailscale,
          t3: flags.t3,
          notify: flags.notify,
          dbPath: flags.dbPath,
        });
        if (!installed.ok) {
          console.error(`  ${ansi.red("✖")} Failed to install launchd service: ${installed.error}`);
          console.log(ansi.dim("  Falling back to foreground mode…"));
        } else {
          // Wait briefly for the launched daemon to write config/start listening
          for (let i = 0; i < 15; i++) {
            try {
              const r = await fetch(`http://127.0.0.1:${flags.port}/api/health`);
              if (r.ok) {
                const h = (await r.json()) as { mcpUrl?: string };
                const mcpUrl = h.mcpUrl || `http://127.0.0.1:${flags.port}/mcp`;
                const uiUrl = mcpUrl.replace(/\/mcp$/, "");
                console.log("");
                console.log(`  ${ansi.green("●")} ${ansi.bold("Board")} ${ansi.dim(`· ${hubHost} · launchd`)}`);
                console.log("");
                console.log(kvLine("UI", link(uiUrl)));
                console.log(kvLine("MCP", ansi.cyan(link(mcpUrl))));
                console.log("");
                console.log(
                  `  ${ansi.dim("Manage with")} ${ansi.bold("board service status")} ${ansi.dim("/")} ${ansi.bold(
                    "uninstall"
                  )} ${ansi.dim("· follow live with")} ${ansi.bold("board watch")}`
                );
                console.log("");
                return;
              }
            } catch {
              // Wait for startup
            }
            await Bun.sleep(200);
          }
          console.log(`  ${ansi.green("✓")} Installed launchd service (${installed.plist})`);
          console.log(`  ${ansi.dim("logs:")} ${installed.logPath}`);
          return;
        }
      }
    }
  }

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

  if (!flags.service && process.stdin.isTTY) {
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
    } else if (ev.type === "needs_you") {
      const item = ev.data as NeedsYouItem;
      if (item.kind !== "post") {
        console.log(formatNeedsYouAlert(item));
      }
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
    if (!flags.service && process.stdin.isTTY) {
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

  if (!flags.service && process.stdin.isTTY) {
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

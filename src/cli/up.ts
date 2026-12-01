import { existsSync } from "node:fs";
import path from "node:path";
import { startBoardServer } from "../server";
import {
  configureTailscaleServe,
  detectLocalT3Url,
  getLocalHostname,
  getTailscaleInfo,
} from "../shared/tailscale";
import { hasLocalT3 } from "../t3/reader";
import { startLocalT3Watcher } from "../t3/relay";
import { loadConfig, saveConfig } from "./config";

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
    stdout: "inherit",
    stderr: "inherit",
  });
  await proc.exited;
}

export async function runUp(flags: UpFlags): Promise<void> {
  await ensureWebBuilt();

  const ts = await getTailscaleInfo();
  const hubHost = ts.hostName || getLocalHostname();

  let boardUrl = `http://127.0.0.1:${flags.port}`;
  let tailscaleNote = "";

  if (flags.tailscale && ts.available && ts.dnsName) {
    const served = await configureTailscaleServe(flags.port, flags.httpsPort);
    if (served.ok && served.url) {
      boardUrl = served.url;
    } else {
      boardUrl = `http://${ts.dnsName}:${flags.port}`;
      tailscaleNote = `Note: tailscale serve skipped (${served.error}). Using plain tailnet HTTP.`;
    }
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
  }

  const mcpUrl = `${boardUrl}/mcp`;

  console.log("");
  console.log(`Board is up on ${hubHost}`);
  console.log(`  UI:   ${boardUrl}`);
  console.log(`  MCP:  ${mcpUrl}`);
  console.log(`  Docs: ${boardUrl}/llms.txt`);
  console.log(`  T3:   ${t3Watcher ? "watching local T3 state" : "not detected (MCP/HTTP bus only)"}`);
  if (tailscaleNote) console.log(`  ${tailscaleNote}`);
  console.log("");
  console.log("Connect agents:");
  console.log(`  claude mcp add --transport http board ${mcpUrl}`);
  console.log("");
  console.log("Or paste into any agent:");
  console.log(`  We're using Board now: ${mcpUrl}`);
  console.log("");
  console.log("Mirror T3 from another machine:");
  console.log(`  board join ${boardUrl}`);
  console.log("");

  const shutdown = () => {
    t3Watcher?.stop();
    running.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

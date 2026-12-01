import { detectLocalT3Url, getLocalHostname, getTailscaleInfo } from "../shared/tailscale";
import { hasLocalT3 } from "../t3/reader";
import { startRemoteT3Relay } from "../t3/relay";
import { loadConfig, saveConfig } from "./config";

export interface JoinFlags {
  hubUrl: string;
  port: number;
  host?: string;
}

export async function runJoin(flags: JoinFlags): Promise<void> {
  const hubUrl = flags.hubUrl.replace(/\/$/, "");
  const ts = await getTailscaleInfo();
  const host = flags.host || ts.hostName || getLocalHostname();

  // Save hub URL for local `board post` / `board active`
  saveConfig({ ...loadConfig(), url: hubUrl });

  if (!hasLocalT3()) {
    console.log(`Saved hub URL (${hubUrl}) to ~/.board/config.json.`);
    console.log("No local T3 installation found (~/.t3/userdata/statev2.sqlite).");
    console.log(`Agents on this machine can connect directly to: ${hubUrl}/mcp`);
    return;
  }

  const t3Url = await detectLocalT3Url();
  const relayPublicUrl = ts.available && ts.dnsName ? `http://${ts.dnsName}:${flags.port}` : null;

  const relay = startRemoteT3Relay({
    hubUrl,
    host,
    t3Url,
    relayPort: flags.port,
    relayPublicUrl,
  });

  console.log("");
  console.log(`Joined Board hub: ${hubUrl}`);
  console.log(`  Host:   ${host}`);
  console.log(`  Relay:  ${relay.relayUrl}`);
  console.log(`  T3 URL: ${t3Url || "local only"}`);
  console.log(`  MCP:    ${hubUrl}/mcp`);
  console.log("");

  const shutdown = () => {
    relay.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

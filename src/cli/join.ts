import { detectLocalT3Url, getLocalHostname, getTailscaleInfo } from "../shared/tailscale";
import { hasLocalT3 } from "../t3/reader";
import { startRemoteT3Relay } from "../t3/relay";
import { loadConfig, saveConfig } from "./config";
import {
  ansi,
  checkLine,
  clockNow,
  kvLine,
  link,
  renderHeaderBox,
  sectionLabel,
} from "./ui";

export interface JoinFlags {
  hubUrl: string;
  port: number;
  host?: string;
  bind?: string;
}

export async function runJoin(flags: JoinFlags): Promise<void> {
  const hubUrl = flags.hubUrl.replace(/\/$/, "");
  const ts = await getTailscaleInfo();
  const host = flags.host || ts.hostName || getLocalHostname();

  saveConfig({ ...loadConfig(), url: hubUrl });

  console.log("");
  console.log(
    renderHeaderBox({
      title: "BODO RELAY",
      subtitle: "t3 peer",
      right: host,
    })
  );
  console.log("");

  if (!hasLocalT3()) {
    console.log(checkLine(true, "config", `saved ${hubUrl}`));
    console.log(checkLine(false, "t3", "not installed on this host"));
    console.log("");
    console.log(kvLine("MCP", ansi.cyan(link(`${hubUrl}/mcp`))));
    console.log("");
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
    bind: flags.bind ?? (ts.available ? ts.ipv4 : null) ?? "127.0.0.1",
  });

  console.log(checkLine(true, "hub", hubUrl));
  console.log(checkLine(true, "t3 watcher", "mirroring local statev2.sqlite"));
  console.log(checkLine(true, "action relay", relay.relayUrl));
  console.log("");
  console.log(sectionLabel("Endpoints"));
  console.log(kvLine("UI", ansi.bold(link(hubUrl))));
  console.log(kvLine("MCP", ansi.cyan(link(`${hubUrl}/mcp`))));
  if (t3Url) console.log(kvLine("T3", ansi.dim(link(t3Url))));
  console.log("");
  console.log(`${ansi.gray(clockNow())}  ${ansi.dim("Syncing every 4s. Press Ctrl+C to stop.")}`);

  const shutdown = () => {
    relay.stop();
    console.log(`\n${ansi.gray(clockNow())}  ${ansi.dim("Relay stopped.")}`);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

import os from "node:os";

export interface TailscaleInfo {
  available: boolean;
  dnsName: string | null;
  hostName: string;
  tailnetName: string | null;
}

export function getLocalHostname(): string {
  return os.hostname().replace(/\.local$/, "");
}

export async function getTailscaleInfo(): Promise<TailscaleInfo> {
  const fallbackHost = getLocalHostname();
  try {
    const proc = Bun.spawn(["tailscale", "status", "--json"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const text = await new Response(proc.stdout).text();
    const exit = await proc.exited;
    if (exit !== 0 || !text.trim()) {
      return { available: false, dnsName: null, hostName: fallbackHost, tailnetName: null };
    }
    const parsed = JSON.parse(text) as {
      Self?: { DNSName?: string; HostName?: string };
      MagicDNSSuffix?: string;
      BackendState?: string;
    };
    const dnsName = parsed.Self?.DNSName?.replace(/\.$/, "") ?? null;
    const hostName = parsed.Self?.HostName || fallbackHost;
    return {
      available: parsed.BackendState === "Running" && Boolean(dnsName),
      dnsName,
      hostName,
      tailnetName: parsed.MagicDNSSuffix ?? null,
    };
  } catch {
    return { available: false, dnsName: null, hostName: fallbackHost, tailnetName: null };
  }
}

export async function detectLocalT3Url(): Promise<string | null> {
  const ts = await getTailscaleInfo();
  if (ts.available && ts.dnsName) {
    return `https://${ts.dnsName}`;
  }
  return null;
}

export async function configureTailscaleServe(
  localPort: number,
  httpsPort = 8443
): Promise<{ ok: boolean; url: string | null; error?: string }> {
  const ts = await getTailscaleInfo();
  if (!ts.available || !ts.dnsName) {
    return { ok: false, url: null, error: "Tailscale is not running on this machine." };
  }
  try {
    const args = [
      "tailscale",
      "serve",
      "--bg",
      `--https=${httpsPort}`,
      `http://127.0.0.1:${localPort}`,
    ];
    const proc = Bun.spawn(args, {
      stdout: "pipe",
      stderr: "pipe",
    });
    const stderr = await new Response(proc.stderr).text();
    const exit = await proc.exited;
    if (exit !== 0) {
      return { ok: false, url: null, error: stderr.trim() || `tailscale serve exited ${exit}` };
    }
    const portSuffix = httpsPort === 443 ? "" : `:${httpsPort}`;
    return { ok: true, url: `https://${ts.dnsName}${portSuffix}` };
  } catch (err) {
    return { ok: false, url: null, error: String(err) };
  }
}

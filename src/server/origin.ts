/**
 * Bodo has no login: reaching the port is the permission. Browsers break that
 * assumption, because any site you visit can make requests to your localhost
 * and tailnet. These checks keep other sites out. CLI, MCP, and relay clients
 * don't send an Origin header, so they are unaffected.
 */

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function hostnameOf(host: string): string {
  return parseUrl(`http://${host}`)?.hostname.toLowerCase() ?? "";
}

/** Public DNS names can be rebound to a private address, so only accept names an attacker can't own. */
function isTrustedHostname(hostname: string, boardHostname: string): boolean {
  if (!hostname) return false;
  if (hostname === boardHostname) return true;
  if (hostname.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  if (!hostname.includes(".")) return true; // localhost, MagicDNS short names
  return hostname.endsWith(".ts.net") || hostname.endsWith(".local") || hostname.endsWith(".localhost");
}

/** Returns why a request must be refused, or null when it is allowed. */
export function rejectCrossSite(req: Request, boardUrl: string): string | null {
  const board = parseUrl(boardUrl);
  const host = (req.headers.get("host") || new URL(req.url).host).toLowerCase();

  if (!isTrustedHostname(hostnameOf(host), board?.hostname.toLowerCase() ?? "")) {
    return "Untrusted Host header.";
  }

  const origin = req.headers.get("origin");
  if (origin !== null) {
    // "null" and malformed origins are never same-site
    const originHost = parseUrl(origin)?.host.toLowerCase();
    if (!originHost || (originHost !== host && originHost !== board?.host.toLowerCase())) {
      return "Cross-origin requests are not allowed.";
    }
  } else if (req.headers.get("sec-fetch-site") === "cross-site" && req.headers.get("sec-fetch-mode") !== "navigate") {
    return "Cross-site requests are not allowed.";
  }

  return null;
}

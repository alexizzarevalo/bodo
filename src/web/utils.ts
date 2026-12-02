export function timeAgo(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export async function parseErrorResponse(res: Response, fallback: string): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return fallback;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (typeof parsed.error === "string" && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // Plain text error
    }
    return text.slice(0, 180);
  } catch {
    return fallback;
  }
}

export function isActiveT3Status(status: string): boolean {
  return (
    status === "running" ||
    status === "queued" ||
    status === "preparing" ||
    status === "starting" ||
    status === "waiting"
  );
}

export function isFailedT3Status(status: string): boolean {
  return status === "failed" || status === "error" || status === "errored";
}

export function readStored(key: string): string {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or storage disabled
  }
}

export function ago(iso: string): string {
  const t = timeAgo(iso);
  return !t ? "" : t === "now" ? "just now" : `${t} ago`;
}

export function dayLabel(iso: string): string {
  const date = new Date(iso);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: days < 7 ? "long" : undefined,
    month: days < 7 ? undefined : "short",
    day: days < 7 ? undefined : "numeric",
  });
}

const HOSTED_T3 = "https://app.t3.codes";

// The T3 iPhone and Android apps claim app.t3.codes thread links, so on a phone a tap opens the app
const onPhone = () => matchMedia("(hover: none) and (pointer: coarse)").matches;

/**
 * Where "Open T3" goes. Thread links from the hub end in /<environment>/<thread> on that machine's
 * T3 web app; on a phone the same thread opens in the T3 app instead.
 */
export function t3Href(t3Url: string): string {
  if (!onPhone()) return t3Url;
  try {
    const [environmentId, threadId] = new URL(t3Url).pathname.split("/").filter(Boolean).slice(-2);
    if (!environmentId || !threadId) return t3Url;
    const segment = (id: string) =>
      encodeURIComponent(decodeURIComponent(id)).replace(/[.!~*'()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return `${HOSTED_T3}/threads/${segment(environmentId)}/${segment(threadId)}`;
  } catch {
    return t3Url;
  }
}

/** A button's words for a link an agent attached: where it goes. */
export function linkLabel(url: string): string {
  try {
    return `Open ${new URL(url).hostname.replace(/^www\./, "")}`;
  } catch {
    return "Open link";
  }
}

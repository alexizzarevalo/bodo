import { createHmac, randomUUID } from "node:crypto";
import type { Post, PostSource, Reply, WorkState } from "../shared/types";

export type WebhookEventType = "reply" | "handoff" | "todo_done" | "test";

export interface WebhookPayload {
  event: WebhookEventType;
  boardUrl: string;
  agent: string;
  text: string;
  post?: {
    id: string;
    state: WorkState;
    agent: string;
    host: string;
    repo: string | null;
    branch: string | null;
    topic: string | null;
    to: string | null;
    message: string;
    details: string | null;
    createdAt: string;
    resolvedAt: string | null;
  };
  reply?: {
    id: string;
    author: string;
    source: PostSource;
    message: string;
    createdAt: string;
  };
  replies?: Array<{
    id: string;
    author: string;
    source: PostSource;
    message: string;
    createdAt: string;
  }>;
}

export interface WebhookSendResult {
  ok: boolean;
  status: number | null;
  error?: string;
}

const TAILNET_V4 = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;
const LINK_LOCAL_V4 = /^169\.254\./;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function isTailnetOrLoopback(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(h)) return true;
  if (h.endsWith(".ts.net")) return true;
  if (TAILNET_V4.test(h)) return true;
  return false;
}

/**
 * Validates an outbound webhook URL:
 * - Allows `https://` to any non-link-local host (e.g. Grok Bot webhook triggers, tailnet HTTPS).
 * - Allows `http://` only to loopback or Tailscale tailnet hosts (`100.64.0.0/10`, `*.ts.net`).
 * - Rejects link-local metadata endpoints (`169.254.*`, `fe80:*`).
 */
export function validateWebhookUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Webhook URL is required." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Webhook URL must be a valid http(s) URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Webhook URL must start with https:// or http://." };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host) return { ok: false, error: "Webhook URL is missing a hostname." };
  if (LINK_LOCAL_V4.test(host) || host.startsWith("fe80:") || host.startsWith("[fe80:")) {
    return { ok: false, error: "Link-local webhook addresses are not allowed." };
  }
  if (parsed.protocol === "http:" && !isTailnetOrLoopback(host)) {
    return {
      ok: false,
      error: "Plaintext http:// webhooks are only allowed for Tailscale (*.ts.net, 100.64.0.0/10) or localhost.",
    };
  }
  return { ok: true, url: parsed.toString() };
}

/**
 * Standard Webhooks HMAC-SHA256 signing (used natively by Grok Bot webhook triggers).
 * Signed content: `${webhookId}.${timestamp}.${rawBody}`.
 * Secrets prefixed with `whsec_` are base64-decoded after stripping the prefix;
 * raw secrets without the prefix are used directly as UTF-8 bytes.
 */
export function signStandardWebhook(
  secret: string,
  rawBody: string,
  opts: { id?: string; timestamp?: number } = {}
): {
  "webhook-id": string;
  "webhook-timestamp": string;
  "webhook-signature": string;
} {
  const webhookId = opts.id ?? `msg_${randomUUID().replace(/-/g, "")}`;
  const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const trimmed = secret.trim();
  const key = trimmed.startsWith("whsec_")
    ? Buffer.from(trimmed.slice("whsec_".length), "base64")
    : Buffer.from(trimmed, "utf8");
  const signedContent = `${webhookId}.${timestamp}.${rawBody}`;
  const sig = createHmac("sha256", key).update(signedContent, "utf8").digest("base64");
  return {
    "webhook-id": webhookId,
    "webhook-timestamp": timestamp,
    "webhook-signature": `v1,${sig}`,
  };
}

export function summarizePost(post: Post): NonNullable<WebhookPayload["post"]> {
  return {
    id: post.id,
    state: post.state,
    agent: post.agent,
    host: post.host,
    repo: post.repo,
    branch: post.branch,
    topic: post.topic,
    to: post.to,
    message: post.message,
    details: post.details,
    createdAt: post.createdAt,
    resolvedAt: post.resolvedAt,
  };
}

export function summarizeReply(reply: Reply): NonNullable<WebhookPayload["reply"]> {
  return {
    id: reply.id,
    author: reply.author,
    source: reply.source,
    message: reply.message,
    createdAt: reply.createdAt,
  };
}

export async function sendWebhook(opts: {
  url: string;
  secret?: string | null;
  payload: WebhookPayload;
  timeoutMs?: number;
}): Promise<WebhookSendResult> {
  const checked = validateWebhookUrl(opts.url);
  if (!checked.ok) return { ok: false, status: null, error: checked.error };

  const rawBody = JSON.stringify(opts.payload);
  const webhookId = `msg_${randomUUID().replace(/-/g, "")}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": "bodo/0.1",
    "webhook-id": webhookId,
    "webhook-timestamp": String(timestamp),
  };
  if (opts.secret?.trim()) {
    Object.assign(headers, signStandardWebhook(opts.secret, rawBody, { id: webhookId, timestamp }));
  }

  try {
    const res = await fetch(checked.url, {
      method: "POST",
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    if (res.ok) return { ok: true, status: res.status };
    const text = (await res.text().catch(() => "")).trim().slice(0, 200);
    return {
      ok: false,
      status: res.status,
      error: text ? `HTTP ${res.status}: ${text}` : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

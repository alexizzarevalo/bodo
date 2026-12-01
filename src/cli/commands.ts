import type { BoardState, Post, Reply, WorkState } from "../shared/types";
import { getLocalHostname, getTailscaleInfo } from "../shared/tailscale";
import { inferGitContext, loadConfig, resolveHubUrl, saveConfig } from "./config";
import {
  ansi,
  clockNow,
  formatPostEvent,
  formatReplyEvent,
  formatT3Log,
  renderActiveSnapshot,
  renderHeaderBox,
  sectionLabel,
  stateBadge,
  timeAgoShort,
} from "./ui";

export async function runPost(opts: {
  message: string;
  state: WorkState;
  agent?: string;
  host?: string;
  repo?: string;
  branch?: string;
  topic?: string;
  choices?: string[];
  url?: string;
}): Promise<void> {
  const hubUrl = resolveHubUrl(opts.url);
  const [git, ts] = await Promise.all([inferGitContext(), getTailscaleInfo()]);

  const payload = {
    message: opts.message,
    state: opts.state,
    agent: opts.agent || process.env.BOARD_AGENT || process.env.USER || "cli",
    source: "cli" as const,
    host: opts.host || ts.hostName || getLocalHostname(),
    repo: opts.repo ?? git.repo,
    branch: opts.branch ?? git.branch,
    topic: opts.topic ?? null,
    choices: opts.choices,
  };

  const res = await fetch(`${hubUrl}/api/posts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    console.error(`Failed to post (${res.status}): ${await res.text()}`);
    process.exit(1);
  }

  const created = (await res.json()) as Post;
  console.log(
    `${stateBadge(created.state)}  ${ansi.dim(created.id)}  ${ansi.bold(created.agent)}${
      created.repo ? ansi.dim(` · ${created.repo}`) : ""
    }`
  );
}

export async function runActive(opts: {
  repo?: string;
  host?: string;
  url?: string;
  json?: boolean;
}): Promise<void> {
  const hubUrl = resolveHubUrl(opts.url);
  const params = new URLSearchParams();
  if (opts.repo) params.set("repo", opts.repo);
  if (opts.host) params.set("host", opts.host);
  const qs = params.toString() ? `?${params.toString()}` : "";

  const res = await fetch(`${hubUrl}/api/state${qs}`);
  if (!res.ok) {
    console.error(`Failed to reach board at ${hubUrl} (${res.status})`);
    process.exit(1);
  }
  const state = (await res.json()) as BoardState;

  if (opts.json) {
    console.log(JSON.stringify(state, null, 2));
    return;
  }

  console.log("");
  console.log(renderActiveSnapshot(state));
  console.log("");
}

export async function runTail(opts: {
  limit: number;
  repo?: string;
  host?: string;
  url?: string;
}): Promise<void> {
  const hubUrl = resolveHubUrl(opts.url);
  const params = new URLSearchParams({ limit: String(opts.limit) });
  if (opts.repo) params.set("repo", opts.repo);
  if (opts.host) params.set("host", opts.host);

  const res = await fetch(`${hubUrl}/api/state?${params.toString()}`);
  if (!res.ok) {
    console.error(`Failed to reach board at ${hubUrl} (${res.status})`);
    process.exit(1);
  }
  const state = (await res.json()) as BoardState;
  if (state.stream.length === 0) {
    console.log(ansi.dim("No posts yet."));
    return;
  }

  console.log("");
  console.log(sectionLabel(`Stream · ${state.stream.length}`));
  for (const p of state.stream) {
    const repoPart = p.repo ? (p.branch ? `${p.repo} (${p.branch})` : p.repo) : p.branch ? `(${p.branch})` : null;
    const where = [repoPart, p.host].filter(Boolean).join(" · ");
    console.log(
      `  ${stateBadge(p.state)}  ${ansi.bold(p.agent)} ${ansi.dim(where)} ${ansi.gray(
        `${timeAgoShort(p.createdAt)} · ${p.id}`
      )}`
    );
    console.log(`     ${p.message}`);
    for (const r of p.replies) {
      console.log(`     ${ansi.cyan("↳")} ${ansi.bold(r.author)} ${r.message}`);
    }
  }
  console.log("");
}

export async function runWatch(opts: { url?: string }): Promise<void> {
  const hubUrl = resolveHubUrl(opts.url);

  console.log("");
  console.log(
    renderHeaderBox({
      title: "BOARD WATCH",
      subtitle: "live stream",
      right: hubUrl.replace(/^https?:\/\//, ""),
    })
  );
  console.log("");

  const stateRes = await fetch(`${hubUrl}/api/state`);
  if (!stateRes.ok) {
    console.error(`Could not connect to ${hubUrl} (${stateRes.status})`);
    process.exit(1);
  }
  const initial = (await stateRes.json()) as BoardState;
  console.log(renderActiveSnapshot(initial));
  console.log("");
  console.log(sectionLabel("Live Activity"));

  const res = await fetch(`${hubUrl}/api/events`, {
    headers: { accept: "text/event-stream" },
  });
  if (!res.ok || !res.body) {
    console.error(`SSE stream failed (${res.status})`);
    process.exit(1);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventName = "";
  let dataBuf = "";

  const handleEvent = (ev: string, raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      if (ev === "post") console.log(formatPostEvent(parsed as Post));
      else if (ev === "reply") console.log(formatReplyEvent(parsed as Reply));
      else if (ev === "t3_sync") {
        const info = parsed as { host: string; projectCount: number; activeCount: number };
        console.log(
          formatT3Log(info.host, `${info.activeCount} active · ${info.projectCount} projects`)
        );
      }
    } catch {
      // Ignore malformed SSE payload
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl = buffer.indexOf("\n");
    while (nl !== -1) {
      const line = buffer.slice(0, nl).replace(/\r$/, "");
      buffer = buffer.slice(nl + 1);
      if (line === "") {
        if (eventName && dataBuf) {
          handleEvent(eventName, dataBuf);
        }
        eventName = "";
        dataBuf = "";
      } else if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataBuf += (dataBuf ? "\n" : "") + line.slice(5).trim();
      }
      nl = buffer.indexOf("\n");
    }
  }
  console.log(`${ansi.gray(clockNow())}  ${ansi.dim("Stream closed.")}`);
}

export async function runReply(opts: {
  postId: string;
  message: string;
  author?: string;
  url?: string;
}): Promise<void> {
  const hubUrl = resolveHubUrl(opts.url);
  const res = await fetch(`${hubUrl}/api/posts/${encodeURIComponent(opts.postId)}/replies`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: opts.message,
      author: opts.author || process.env.USER || "cli",
      source: "cli",
    }),
  });
  if (!res.ok) {
    console.error(`Failed to reply (${res.status}): ${await res.text()}`);
    process.exit(1);
  }
  console.log(`${ansi.cyan("↳")} Replied to ${ansi.dim(opts.postId)}`);
}

export function runSetUrl(url: string): void {
  const clean = url.replace(/\/$/, "");
  saveConfig({ ...loadConfig(), url: clean });
  console.log(`${ansi.green("✓")} Default Board URL set to ${ansi.bold(clean)}`);
}

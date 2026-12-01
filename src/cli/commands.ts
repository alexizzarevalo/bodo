import type { BoardState, WorkState } from "../shared/types";
import { getLocalHostname, getTailscaleInfo } from "../shared/tailscale";
import { inferGitContext, loadConfig, resolveHubUrl, saveConfig } from "./config";

export async function runPost(opts: {
  message: string;
  state: WorkState;
  agent?: string;
  host?: string;
  repo?: string;
  branch?: string;
  topic?: string;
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

  const created = (await res.json()) as { id: string; state: string };
  console.log(`Posted [${created.state}] ${created.id}`);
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

  if (state.needsYou.length > 0) {
    console.log(`NEEDS YOU (${state.needsYou.length})`);
    for (const item of state.needsYou) {
      const where = [item.repo, item.branch, item.host].filter(Boolean).join(" · ");
      console.log(`  [${item.state}] ${item.actor} (${where}): ${item.message}`);
    }
    console.log("");
  }

  const activeT3 = state.now.t3Threads.filter(
    (t) =>
      t.runStatus === "running" ||
      t.runStatus === "queued" ||
      t.runStatus === "preparing" ||
      t.runStatus === "starting" ||
      t.runStatus === "waiting" ||
      t.pendingRequests.length > 0
  );

  console.log(`ACTIVE (${activeT3.length} T3, ${state.now.agents.length} agents)`);
  if (activeT3.length === 0 && state.now.agents.length === 0) {
    console.log("  nothing active right now");
  }
  for (const t of activeT3) {
    console.log(
      `  [T3 ${t.runStatus}] ${t.projectTitle}${t.branch ? ` (${t.branch})` : ""} · ${t.host} · ${t.title}`
    );
  }
  for (const a of state.now.agents) {
    console.log(
      `  [${a.state}] ${a.agent}${a.repo ? ` · ${a.repo}` : ""}${a.branch ? ` (${a.branch})` : ""} · ${a.host} · ${a.message}`
    );
  }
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
    console.log("No posts yet.");
    return;
  }

  for (const p of state.stream) {
    const where = [p.repo, p.branch, p.host].filter(Boolean).join(" · ");
    console.log(`[${p.state}] ${p.agent} (${where}) ${p.id}: ${p.message}`);
    for (const r of p.replies) {
      console.log(`    ↳ ${r.author}: ${r.message}`);
    }
  }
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
  console.log(`Replied to ${opts.postId}`);
}

export function runSetUrl(url: string): void {
  const clean = url.replace(/\/$/, "");
  saveConfig({ ...loadConfig(), url: clean });
  console.log(`Default Board URL set to ${clean}`);
}

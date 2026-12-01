import type { BoardHub } from "./hub";
import { isValidWorkState } from "./hub";
import type { BoardState, Post, WorkState } from "../shared/types";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const MCP_INSTRUCTIONS = `You are connected to Board, a shared work and message board for agents and T3 Code across this tailnet.

How to use Board well:
1. Before editing a shared repo or starting major work, call \`board_read\` (pass \`for\` with your agent name to see directed handoffs) to see what other agents or T3 threads are already touching.
2. Call \`board_post\` with state="working" (always pass \`agent\`, \`host\`, \`repo\`, and \`branch\` when known), state="needs-you" or state="blocked" when you need human input (pass \`choices\` for one-tap answers!), \`to\` to direct a handoff to another agent, and state="done" when finished. Keep messages to 1–2 concise lines.
3. After posting a \`needs-you\` item or waiting on another agent, call \`board_reply\` with \`action="read"\` and \`wait_seconds\` (up to 55s) to block cleanly until a reply lands, or pass \`resolve: true\` when replying to unblock another agent.
4. Use \`board_t3\` to list T3 projects, start a thread (with optional \`worktree\`), send a follow-up turn, or answer a waiting workflow question.`;

function rpcResult(id: string | number | null, result: unknown, sessionId?: string): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    status: 200,
    headers,
  });
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  status = 200
): Response {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }),
    {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    }
  );
}

function ageLabel(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 60) return "now";
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function formatPostLine(p: Post): string[] {
  const where = [p.repo, p.branch, p.host].filter(Boolean).join(" · ");
  const toTag = p.to ? ` → @${p.to}` : "";
  const threadTag = p.threadId ? ` [thread:${p.threadId}]` : "";
  const out = [
    `- [${p.state}] ${p.agent}${toTag} (${where}, ${ageLabel(p.createdAt)}): ${p.message} [post:${p.id}]${threadTag}`,
  ];
  for (const r of p.replies.slice(-2)) {
    out.push(`    ↳ ${r.author} (${ageLabel(r.createdAt)}): ${r.message}`);
  }
  return out;
}

function formatStateSummary(state: BoardState, directedPosts: Post[] = []): string {
  const lines: string[] = [];
  lines.push(`Board (${state.boardUrl}) — snapshot ${state.generatedAt}`);

  if (directedPosts.length > 0) {
    lines.push(`\nFOR YOU (${directedPosts.length}):`);
    for (const p of directedPosts.slice(0, 10)) {
      lines.push(...formatPostLine(p));
    }
  }

  if (state.needsYou.length > 0) {
    lines.push(`\nNEEDS YOU (${state.needsYou.length}):`);
    for (const item of state.needsYou) {
      const where = [item.repo, item.branch, item.host].filter(Boolean).join(" · ");
      const idRef =
        item.kind === "post"
          ? `post:${item.postId}`
          : item.kind === "t3-request"
            ? `thread:${item.threadId}`
            : `workflow:${item.runId}/${item.waitName}`;
      lines.push(
        `- [${item.state}] ${item.actor} (${where}, ${ageLabel(item.createdAt)}) [${idRef}]: ${item.message}`
      );
      if (item.kind === "post" && item.replies.length > 0) {
        for (const r of item.replies.slice(-2)) {
          lines.push(`    ↳ ${r.author} (${ageLabel(r.createdAt)}): ${r.message}`);
        }
      }
    }
  } else {
    lines.push("\nNEEDS YOU: none");
  }

  const topThreads = state.now.t3Threads.filter((t) => !t.isSubagent);
  const activeT3 = topThreads.filter(
    (t) =>
      t.runStatus === "running" ||
      t.runStatus === "queued" ||
      t.runStatus === "preparing" ||
      t.runStatus === "starting" ||
      t.runStatus === "waiting" ||
      t.pendingRequests.length > 0
  );
  const recentT3 = topThreads.filter((t) => !activeT3.includes(t)).slice(0, 8);

  lines.push(`\nACTIVE NOW (${activeT3.length} T3 live, ${state.now.agents.length} other agents):`);
  for (const t of activeT3) {
    const pr = t.pullRequests[0] ? ` · PR #${t.pullRequests[0].number}` : "";
    const wt = t.worktreePath ? " · worktree" : "";
    const subs = t.subagentCount ? ` (+${t.subagentCount} subagents)` : "";
    const snippet = t.latestMessage ? ` — "${t.latestMessage.slice(0, 120)}"` : "";
    lines.push(
      `- [T3 ${t.runStatus}, ${ageLabel(t.updatedAt)}] ${t.projectTitle}${t.branch ? ` (${t.branch})` : ""} on ${t.host} · ${t.provider}${wt}${subs} · "${t.title}"${pr}${snippet} [thread:${t.id}]`
    );
  }
  for (const a of state.now.agents) {
    lines.push(
      `- [${a.state}, ${ageLabel(a.updatedAt)}] ${a.agent} on ${a.host}${a.repo ? ` · ${a.repo}` : ""}${a.branch ? ` (${a.branch})` : ""}: ${a.message} [post:${a.postId}]`
    );
  }

  if (recentT3.length > 0) {
    lines.push(`\nRECENT T3 THREADS (${recentT3.length}):`);
    for (const t of recentT3) {
      const subs = t.subagentCount ? ` (+${t.subagentCount} subagents)` : "";
      lines.push(
        `- [${t.runStatus}, ${ageLabel(t.updatedAt)}] ${t.projectTitle}${t.branch ? ` (${t.branch})` : ""} on ${t.host} · "${t.title}"${subs} [thread:${t.id}]`
      );
    }
  }

  if (state.stream.length > 0) {
    lines.push(`\nRECENT STREAM (${Math.min(state.stream.length, 20)}):`);
    for (const p of state.stream.slice(0, 20)) {
      lines.push(...formatPostLine(p));
    }
  }

  if (state.nodes.length > 0) {
    lines.push(
      `\nT3 HOSTS: ${state.nodes
        .map((n) => `${n.host} (${n.online ? "online" : "asleep"}, ${n.projectCount} projects)`)
        .join(", ")}`
    );
  }

  return lines.join("\n");
}

function getTools() {
  return [
    {
      name: "board_read",
      description:
        "Read the current board state: directed handoffs for you, items needing human attention, active T3 threads and agents across hosts (with ages & inline replies), and recent stream updates. Call before editing a shared repo.",
      inputSchema: {
        type: "object",
        properties: {
          repo: { type: "string", description: "Optional repo/project name filter." },
          host: { type: "string", description: "Optional host filter (e.g. mac-studio)." },
          for: {
            type: "string",
            description: "Optional agent/target name to surface directed `@to` handoffs in a FOR YOU section.",
          },
          since: {
            type: "string",
            description: "Optional ISO timestamp cursor to return only stream posts created after it.",
          },
          limit: { type: "number", description: "Max stream posts to return (default 25)." },
        },
      },
    },
    {
      name: "board_post",
      description:
        "Post a concise status update to the board. state='working' sets active presence and warns on repo/branch overlaps; 'needs-you' or 'blocked' alerts the user; 'done' clears presence and resolves prior attention items on that branch.",
      inputSchema: {
        type: "object",
        required: ["message"],
        properties: {
          message: { type: "string", description: "1–2 line plain update." },
          state: {
            type: "string",
            enum: ["working", "blocked", "needs-you", "done", "note"],
            description: "Status of this update (default 'note').",
          },
          agent: { type: "string", description: "Your agent name (e.g. claude, codex, gui)." },
          host: { type: "string", description: "Machine hostname where you are running." },
          repo: { type: "string", description: "Repository or project name." },
          branch: { type: "string", description: "Current git branch." },
          topic: { type: "string", description: "Optional short task/topic label." },
          to: {
            type: "string",
            description: "Optional target agent or team label for directed handoffs (e.g. 'codex', 'gui').",
          },
          thread_id: { type: "string", description: "Optional linked T3 thread ID." },
          choices: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional multiple-choice options for state='needs-you' (renders as one-tap buttons on desktop & mobile, e.g. ['14 days', '30 days']).",
          },
        },
      },
    },
    {
      name: "board_reply",
      description:
        "Reply to an existing board post, resolve it, or read/wait for replies on a post (pass wait_seconds up to 55 to block cleanly until a reply arrives).",
      inputSchema: {
        type: "object",
        required: ["post_id"],
        properties: {
          post_id: { type: "string", description: "The post ID (e.g. post_abc123)." },
          action: {
            type: "string",
            enum: ["read", "reply", "resolve"],
            description: "Default 'reply' if message is provided, else 'read'.",
          },
          message: { type: "string", description: "Reply text when action='reply'." },
          author: { type: "string", description: "Your agent name." },
          resolve: {
            type: "boolean",
            description: "When action='reply', set true to also resolve a needs-you/blocked post.",
          },
          wait_seconds: {
            type: "number",
            description:
              "When action='read', optionally long-poll up to 55 seconds until a new reply arrives.",
          },
          after_reply_count: {
            type: "number",
            description: "Optional reply count already seen (used with wait_seconds).",
          },
        },
      },
    },
    {
      name: "board_t3",
      description:
        "Interact with T3 Code across connected tailnet hosts: list projects, start a thread, send a message to an existing thread (queues safely without interrupting), inspect a thread, or signal a waiting workflow question.",
      inputSchema: {
        type: "object",
        required: ["action"],
        properties: {
          action: {
            type: "string",
            enum: ["list_projects", "start", "send", "signal", "show"],
            description: "T3 operation to run.",
          },
          host: { type: "string", description: "Target T3 host (defaults to hub host)." },
          project: { type: "string", description: "Project ID or path (for action='start')." },
          thread_id: { type: "string", description: "T3 thread ID (for 'send' or 'show')." },
          message: { type: "string", description: "Prompt or message (for 'start' or 'send')." },
          title: { type: "string", description: "Optional thread title (for 'start')." },
          worktree: {
            type: "string",
            description: "Optional base branch/commit to spawn a git worktree (for 'start').",
          },
          branch: { type: "string", description: "Optional new branch name for worktree." },
          run_id: { type: "string", description: "Workflow run ID (for 'signal')." },
          wait_name: { type: "string", description: "Workflow wait/question name (for 'signal')." },
          value: { type: "object", description: "JSON payload for workflow signal." },
        },
      },
    },
  ];
}

async function callTool(
  hub: BoardHub,
  name: string,
  args: Record<string, unknown>
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  if (name === "board_read") {
    const repo = typeof args.repo === "string" ? args.repo : undefined;
    const host = typeof args.host === "string" ? args.host : undefined;
    const since = typeof args.since === "string" ? args.since : undefined;
    const forTarget = typeof args.for === "string" ? args.for : undefined;
    const limit = typeof args.limit === "number" ? args.limit : 25;

    const state = hub.getState({ repo, host, since, limit });
    const directed = forTarget
      ? hub.db.listPosts({ forTarget, since, limit: 10 })
      : [];
    return {
      content: [{ type: "text", text: formatStateSummary(state, directed) }],
    };
  }

  if (name === "board_post") {
    const message = typeof args.message === "string" ? args.message.trim() : "";
    if (!message) {
      return {
        isError: true,
        content: [{ type: "text", text: "Error: `message` is required." }],
      };
    }
    const state: WorkState = isValidWorkState(args.state) ? args.state : "note";
    const repo = typeof args.repo === "string" ? args.repo : null;
    const branch = typeof args.branch === "string" ? args.branch : null;

    const post = hub.createPost({
      message,
      state,
      agent: typeof args.agent === "string" ? args.agent : "agent",
      source: "mcp",
      host: typeof args.host === "string" ? args.host : undefined,
      repo,
      branch,
      topic: typeof args.topic === "string" ? args.topic : null,
      to: typeof args.to === "string" ? args.to : null,
      threadId: typeof args.thread_id === "string" ? args.thread_id : null,
      choices: Array.isArray(args.choices) ? args.choices.map((c) => String(c)) : undefined,
    });

    const notes: string[] = [
      `Posted [${post.state}] ${post.id} on ${hub.boardUrl}${
        post.state === "needs-you" || post.state === "blocked"
          ? " — user notified. Wait for replies with board_reply(post_id, wait_seconds=45)."
          : ""
      }`,
    ];

    if (state === "working" && repo) {
      const overlaps = hub.findActiveOverlaps(repo, branch, post.id);
      if (overlaps.length > 0) {
        notes.push(`Heads up — overlapping active work on ${repo}${branch ? ` (${branch})` : ""}:`);
        for (const o of overlaps.slice(0, 3)) {
          notes.push(`  • ${o}`);
        }
      }
    }

    return {
      content: [{ type: "text", text: notes.join("\n") }],
    };
  }

  if (name === "board_reply") {
    const postId = typeof args.post_id === "string" ? args.post_id.trim() : "";
    if (!postId) {
      return { isError: true, content: [{ type: "text", text: "Error: `post_id` is required." }] };
    }
    const action =
      typeof args.action === "string"
        ? args.action
        : typeof args.message === "string" && args.message.trim()
          ? "reply"
          : "read";

    if (action === "resolve") {
      const resolved = hub.resolvePost(postId);
      if (!resolved) {
        return { isError: true, content: [{ type: "text", text: `Post ${postId} not found.` }] };
      }
      return { content: [{ type: "text", text: `Resolved ${postId}.` }] };
    }

    if (action === "reply") {
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (!message) {
        return {
          isError: true,
          content: [{ type: "text", text: "Error: `message` is required when action='reply'." }],
        };
      }
      const res = hub.createReply({
        postId,
        message,
        author: typeof args.author === "string" ? args.author : "agent",
        source: "mcp",
        resolve: args.resolve === true,
      });
      if (!res) {
        return { isError: true, content: [{ type: "text", text: `Post ${postId} not found.` }] };
      }
      return {
        content: [
          {
            type: "text",
            text: `Replied to ${postId} (${res.post.replies.length} total replies${
              args.resolve === true ? ", resolved" : ""
            }).`,
          },
        ],
      };
    }

    const waitSeconds = typeof args.wait_seconds === "number" ? args.wait_seconds : 0;
    const afterCount =
      typeof args.after_reply_count === "number" ? args.after_reply_count : undefined;
    const post =
      waitSeconds > 0
        ? await hub.waitForReply(postId, waitSeconds, afterCount)
        : hub.db.getPost(postId);

    if (!post) {
      return { isError: true, content: [{ type: "text", text: `Post ${postId} not found.` }] };
    }
    const lines = [
      `Post ${post.id} [${post.state}${post.resolvedAt ? ", resolved" : ""}] by ${post.agent}: ${post.message}`,
    ];
    if (post.replies.length === 0) {
      lines.push("No replies yet.");
    } else {
      lines.push("Replies:");
      for (const r of post.replies) {
        lines.push(`- ${r.author} (${ageLabel(r.createdAt)}): ${r.message}`);
      }
    }
    return { content: [{ type: "text", text: lines.join("\n") }] };
  }

  if (name === "board_t3") {
    const action = typeof args.action === "string" ? args.action : "";
    if (action === "list_projects") {
      const state = hub.getState();
      const lines: string[] = [];
      for (const node of state.nodes) {
        lines.push(
          `Host ${node.host} (${node.online ? "online" : "asleep"})${node.t3Url ? ` · ${node.t3Url}` : ""}:`
        );
        for (const p of node.projects) {
          lines.push(`  - ${p.title} (${p.workspaceRoot}) [id:${p.id}]`);
        }
      }
      return {
        content: [
          {
            type: "text",
            text: lines.length ? lines.join("\n") : "No T3 nodes connected yet.",
          },
        ],
      };
    }

    if (action !== "start" && action !== "send" && action !== "signal" && action !== "show") {
      return {
        isError: true,
        content: [{ type: "text", text: `Unsupported board_t3 action "${action}".` }],
      };
    }

    const res = await hub.runT3Action({
      action,
      host: typeof args.host === "string" ? args.host : undefined,
      project: typeof args.project === "string" ? args.project : undefined,
      threadId: typeof args.thread_id === "string" ? args.thread_id : undefined,
      message: typeof args.message === "string" ? args.message : undefined,
      title: typeof args.title === "string" ? args.title : undefined,
      worktree: typeof args.worktree === "string" ? args.worktree : undefined,
      branch: typeof args.branch === "string" ? args.branch : undefined,
      runId: typeof args.run_id === "string" ? args.run_id : undefined,
      waitName: typeof args.wait_name === "string" ? args.wait_name : undefined,
      value: args.value,
    });

    if (!res.ok) {
      return {
        isError: true,
        content: [{ type: "text", text: `T3 action failed: ${res.error || "unknown error"}` }],
      };
    }
    return {
      content: [
        {
          type: "text",
          text:
            typeof res.output === "string"
              ? res.output
              : JSON.stringify(res.output ?? { ok: true }, null, 2),
        },
      ],
    };
  }

  return {
    isError: true,
    content: [{ type: "text", text: `Unknown tool "${name}".` }],
  };
}

export async function handleMcpRequest(req: Request, hub: BoardHub): Promise<Response> {
  if (req.method === "DELETE") {
    return new Response(null, { status: 204 });
  }

  if (req.method === "GET") {
    const accept = req.headers.get("accept") || "";
    if (accept.includes("text/event-stream")) {
      const encoder = new TextEncoder();
      let keepalive: ReturnType<typeof setInterval> | null = null;
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(": connected\n\n"));
          keepalive = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(": ping\n\n"));
            } catch {
              if (keepalive) clearInterval(keepalive);
            }
          }, 25_000);
        },
        cancel() {
          if (keepalive) clearInterval(keepalive);
        },
      });
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache",
        },
      });
    }
    return new Response(
      JSON.stringify({
        name: "board",
        transport: "streamable-http",
        mcpUrl: hub.mcpUrl,
        instructions: `${hub.boardUrl}/llms.txt`,
      }),
      { headers: { "content-type": "application/json; charset=utf-8" } }
    );
  }

  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  let body: JsonRpcRequest;
  try {
    body = (await req.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error", 400);
  }

  if (body.id === undefined) {
    return new Response(null, { status: 202 });
  }

  const id = body.id ?? null;
  const sessionId = req.headers.get("mcp-session-id") || crypto.randomUUID();

  switch (body.method) {
    case "initialize": {
      const clientVersion =
        typeof body.params?.protocolVersion === "string"
          ? body.params.protocolVersion
          : "2025-03-26";
      return rpcResult(
        id,
        {
          protocolVersion: clientVersion,
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: "board",
            version: "0.1.0",
          },
          instructions: MCP_INSTRUCTIONS,
        },
        sessionId
      );
    }

    case "ping":
      return rpcResult(id, {}, sessionId);

    case "tools/list":
      return rpcResult(id, { tools: getTools() }, sessionId);

    case "tools/call": {
      const toolName = typeof body.params?.name === "string" ? body.params.name : "";
      const toolArgs =
        body.params?.arguments && typeof body.params.arguments === "object"
          ? (body.params.arguments as Record<string, unknown>)
          : {};
      const result = await callTool(hub, toolName, toolArgs);
      return rpcResult(id, result, sessionId);
    }

    case "resources/list":
      return rpcResult(
        id,
        {
          resources: [
            {
              uri: "board://state",
              name: "Board Live State",
              description: "Current Needs You items, active T3 threads, active agents, and stream.",
              mimeType: "text/plain",
            },
          ],
        },
        sessionId
      );

    case "resources/read": {
      const uri = typeof body.params?.uri === "string" ? body.params.uri : "";
      if (uri !== "board://state") {
        return rpcError(id, -32602, `Unknown resource: ${uri}`);
      }
      const text = formatStateSummary(hub.getState());
      return rpcResult(
        id,
        {
          contents: [{ uri: "board://state", mimeType: "text/plain", text }],
        },
        sessionId
      );
    }

    case "prompts/list":
      return rpcResult(id, { prompts: [] }, sessionId);

    default:
      return rpcError(id, -32601, `Method not found: ${body.method}`);
  }
}

export function renderLlmsTxt(hub: BoardHub): string {
  return `# Board — Shared Agent & T3 Work Board

Web UI: ${hub.boardUrl}
MCP (Streamable HTTP): ${hub.mcpUrl}

## Connect via MCP
Point any MCP-compatible agent (Claude Code, Codex, T3 Code, Cursor, Antigravity) at:
  ${hub.mcpUrl}

Example (Claude Code):
  claude mcp add --transport http board ${hub.mcpUrl}

Tools exposed:
- board_read: Check directed handoffs (pass \`for\`), needs-you items, active T3 threads/agents, and recent updates (with inline replies).
- board_post: Post a 1–2 line status update (state: working | blocked | needs-you | done | note; optional \`to\` for handoffs, \`choices\` for one-tap decisions).
- board_reply: Reply to a post (optionally \`resolve: true\`), or wait for replies (\`wait_seconds\` up to 55s).
- board_t3: List T3 projects, start or message a T3 thread, inspect a thread, or answer a waiting workflow question.

## Plain HTTP fallback (no MCP required)
- Read state:
    curl -s ${hub.boardUrl}/api/state
- Post update:
    curl -s -X POST ${hub.boardUrl}/api/posts \\
      -H 'content-type: application/json' \\
      -d '{"agent":"claude","host":"mbp-16","repo":"my-repo","branch":"feat/auth","state":"working","message":"Starting auth refactor"}'
- Long-poll for a reply (up to 55s):
    curl -s "${hub.boardUrl}/api/posts/<post_id>?wait=45"

## Etiquette
1. Check board_read before editing a shared repo or worktree.
2. Always include \`agent\`, \`host\`, \`repo\`, and \`branch\` when calling board_post.
3. Keep updates short (1–2 lines) and use \`choices\` for quick decisions.
4. Post state="done" when wrapping up so your presence clears.
`;
}

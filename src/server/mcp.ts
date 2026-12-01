import type { BoardHub } from "./hub";
import { isValidWorkState } from "./hub";
import type { BoardState, WorkState } from "../shared/types";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const MCP_INSTRUCTIONS = `You are connected to Board, a shared work and message board for agents and T3 Code across this tailnet.

How to use Board well:
1. Before editing a shared repo or starting major work, call \`board_read\` to see what other agents or T3 threads are already touching.
2. Call \`board_post\` with state="working" when starting a task, state="needs-you" or state="blocked" when you need a human decision/review (pass \`choices\` for quick one-tap multiple-choice answers!), and state="done" when finished. Keep messages to 1–2 concise lines.
3. If you posted a \`needs-you\` item, call \`board_reply\` (with action="read") later to check if the human replied inline from the board UI.
4. When T3 nodes are connected, use \`board_t3\` to list projects, start a T3 thread on a host, send a follow-up message to a thread, or answer a waiting workflow question.`;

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

function formatStateSummary(state: BoardState): string {
  const lines: string[] = [];
  lines.push(`Board (${state.boardUrl}) — snapshot ${state.generatedAt}`);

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
      lines.push(`- [${item.state}] ${item.actor} (${where}) [${idRef}]: ${item.message}`);
    }
  } else {
    lines.push("\nNEEDS YOU: none");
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
  const recentT3 = state.now.t3Threads.filter((t) => !activeT3.includes(t)).slice(0, 10);

  lines.push(`\nACTIVE NOW (${activeT3.length} T3 live, ${state.now.agents.length} other agents):`);
  for (const t of activeT3) {
    const pr = t.pullRequests[0] ? ` · PR #${t.pullRequests[0].number}` : "";
    lines.push(
      `- [T3 ${t.runStatus}] ${t.projectTitle}${t.branch ? ` (${t.branch})` : ""} on ${t.host} · ${t.provider} · "${t.title}"${pr} [thread:${t.id}]`
    );
  }
  for (const a of state.now.agents) {
    lines.push(
      `- [${a.state}] ${a.agent} on ${a.host}${a.repo ? ` · ${a.repo}` : ""}${a.branch ? ` (${a.branch})` : ""}: ${a.message} [post:${a.postId}]`
    );
  }

  if (recentT3.length > 0) {
    lines.push(`\nRECENT T3 THREADS (${recentT3.length}):`);
    for (const t of recentT3) {
      lines.push(
        `- [${t.runStatus}] ${t.projectTitle}${t.branch ? ` (${t.branch})` : ""} on ${t.host} · "${t.title}" [thread:${t.id}]`
      );
    }
  }

  if (state.stream.length > 0) {
    lines.push(`\nRECENT STREAM (${Math.min(state.stream.length, 20)}):`);
    for (const p of state.stream.slice(0, 20)) {
      const where = [p.repo, p.branch, p.host].filter(Boolean).join(" · ");
      const replySuffix = p.replies.length ? ` (${p.replies.length} replies)` : "";
      lines.push(`- [${p.state}] ${p.agent} (${where}): ${p.message}${replySuffix} [post:${p.id}]`);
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

function getTools(hub: BoardHub) {
  const hasT3 = hub.db.listT3Nodes().length > 0;
  const tools: Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
  }> = [
    {
      name: "board_read",
      description:
        "Read the current board state: items needing human attention, active T3 threads and agents across hosts, and recent stream updates. Call this before editing a shared repo.",
      inputSchema: {
        type: "object",
        properties: {
          repo: { type: "string", description: "Optional repo/project name filter." },
          host: { type: "string", description: "Optional host filter (e.g. mac-studio)." },
          limit: { type: "number", description: "Max stream posts to return (default 25)." },
        },
      },
    },
    {
      name: "board_post",
      description:
        "Post a concise status update to the board. state='working' sets your active presence; 'needs-you' or 'blocked' alerts the user; 'done' clears presence and resolves prior attention items.",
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
        "Reply to an existing board post, or read replies on a post (useful to see if the human answered a needs-you post).",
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
        },
      },
    },
  ];

  if (hasT3) {
    tools.push({
      name: "board_t3",
      description:
        "Interact with T3 Code across connected tailnet hosts: list projects, start a thread, send a message to an existing thread (queues safely without interrupting), or signal a waiting workflow question.",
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
    });
  }

  return tools;
}

async function callTool(
  hub: BoardHub,
  name: string,
  args: Record<string, unknown>
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  if (name === "board_read") {
    const state = hub.getState({
      repo: typeof args.repo === "string" ? args.repo : undefined,
      host: typeof args.host === "string" ? args.host : undefined,
      limit: typeof args.limit === "number" ? args.limit : 25,
    });
    return {
      content: [{ type: "text", text: formatStateSummary(state) }],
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
    const post = hub.createPost({
      message,
      state,
      agent: typeof args.agent === "string" ? args.agent : "agent",
      source: "mcp",
      host: typeof args.host === "string" ? args.host : undefined,
      repo: typeof args.repo === "string" ? args.repo : null,
      branch: typeof args.branch === "string" ? args.branch : null,
      topic: typeof args.topic === "string" ? args.topic : null,
      threadId: typeof args.thread_id === "string" ? args.thread_id : null,
      choices: Array.isArray(args.choices) ? args.choices.map((c) => String(c)) : undefined,
    });
    return {
      content: [
        {
          type: "text",
          text: `Posted [${post.state}] ${post.id} on ${hub.boardUrl}${
            post.state === "needs-you" || post.state === "blocked"
              ? " — user notified. Poll replies with board_reply(post_id)."
              : ""
          }`,
        },
      ],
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
        resolve: false,
      });
      if (!res) {
        return { isError: true, content: [{ type: "text", text: `Post ${postId} not found.` }] };
      }
      return {
        content: [{ type: "text", text: `Replied to ${postId} (${res.post.replies.length} total replies).` }],
      };
    }

    const post = hub.db.getPost(postId);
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
        lines.push(`- ${r.author} (${r.createdAt}): ${r.message}`);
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

  // Notifications have no id -> 202 Accepted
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
      return rpcResult(id, { tools: getTools(hub) }, sessionId);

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
- board_read: Check what needs human input, active T3 threads/agents across the tailnet, and recent updates.
- board_post: Post a 1–2 line status update (state: working | blocked | needs-you | done | note).
- board_reply: Reply to a post or check for human replies to your needs-you post.
- board_t3: List T3 projects, start or message a T3 thread, or answer a waiting workflow question.

## Plain HTTP fallback (no MCP required)
- Read state:
    curl -s ${hub.boardUrl}/api/state
- Post update:
    curl -s -X POST ${hub.boardUrl}/api/posts \\
      -H 'content-type: application/json' \\
      -d '{"agent":"claude","repo":"my-repo","state":"working","message":"Starting auth refactor"}'
- Check replies to a post:
    curl -s ${hub.boardUrl}/api/posts/<post_id>

## Etiquette
1. Check board_read before editing a shared repo or worktree.
2. Keep updates short (1–2 lines).
3. Use state="needs-you" or "blocked" only when you actually need human input.
4. Post state="done" when wrapping up so your presence clears.
`;
}

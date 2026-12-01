import { describe, expect, test } from "bun:test";
import { startBoardServer } from "../src/server";

describe("board server, REST API, and Streamable HTTP MCP", () => {
  test("full lifecycle: post, presence, needs-you, reply, MCP tools, and T3 sync", async () => {
    const running = startBoardServer({
      port: 0,
      hostname: "127.0.0.1",
      dbPath: ":memory:",
      hubHost: "test-studio",
      boardUrl: "http://127.0.0.1:3999",
    });

    const base = `http://127.0.0.1:${running.server.port}`;

    try {
      // 1. MCP initialize
      const initRes = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-03-26", clientInfo: { name: "test", version: "1.0" } },
        }),
      });
      expect(initRes.status).toBe(200);
      const initJson = (await initRes.json()) as {
        result: { serverInfo: { name: string }; instructions: string };
      };
      expect(initJson.result.serverInfo.name).toBe("board");
      expect(initJson.result.instructions).toContain("board_read");
      const sessionId = initRes.headers.get("mcp-session-id");
      expect(sessionId).toBeTruthy();

      // 2. MCP tools/list (before T3 node sync: 3 tools)
      const listRes = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", "mcp-session-id": sessionId! },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      });
      const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
      expect(listJson.result.tools.map((t) => t.name)).toEqual([
        "board_read",
        "board_post",
        "board_reply",
      ]);

      // 3. MCP board_post (needs-you)
      const postRes = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", "mcp-session-id": sessionId! },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "board_post",
            arguments: {
              agent: "claude",
              host: "mbp-16",
              repo: "shape",
              branch: "ui-polish",
              state: "needs-you",
              message: "Ready to review PR #42",
              choices: ["Approve & merge", "Hold for changes"],
            },
          },
        }),
      });
      const postJson = (await postRes.json()) as {
        result: { content: Array<{ text: string }> };
      };
      const text = postJson.result.content[0]!.text;
      expect(text).toContain("Posted [needs-you]");
      const postIdMatch = text.match(/post_[a-f0-9]+/);
      expect(postIdMatch).toBeTruthy();
      const postId = postIdMatch![0]!;

      // 4. State shows item in Needs You + active presence
      const state1 = (await (await fetch(`${base}/api/state`)).json()) as {
        needsYou: Array<{ id: string; choices?: string[] }>;
        now: { agents: Array<{ agent: string }> };
      };
      expect(state1.needsYou.length).toBe(1);
      expect(state1.needsYou[0]!.choices).toEqual(["Approve & merge", "Hold for changes"]);
      expect(state1.now.agents.length).toBe(1);

      // 5. Human replies -> resolves needs-you
      const replyRes = await fetch(`${base}/api/posts/${postId}/replies`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "Looks good, ship it", author: "you", source: "human" }),
      });
      expect(replyRes.status).toBe(201);

      const state2 = (await (await fetch(`${base}/api/state`)).json()) as {
        needsYou: Array<{ id: string }>;
      };
      expect(state2.needsYou.length).toBe(0);

      // 6. Agent reads reply via MCP board_reply
      const readReplyRes = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", "mcp-session-id": sessionId! },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "board_reply", arguments: { post_id: postId, action: "read" } },
        }),
      });
      const readReplyJson = (await readReplyRes.json()) as {
        result: { content: Array<{ text: string }> };
      };
      expect(readReplyJson.result.content[0]!.text).toContain("Looks good, ship it");

      // 7. Sync a T3 node -> board_t3 appears in MCP tools/list & thread appears in state
      const syncRes = await fetch(`${base}/api/nodes/sync`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          host: "mac-studio",
          t3Url: "https://mac-studio.example.ts.net",
          relayUrl: null,
          projects: [{ id: "proj-1", title: "shape", workspaceRoot: "/Users/me/Projects/shape" }],
          threads: [
            {
              id: "thr-1",
              host: "mac-studio",
              t3Url: "https://mac-studio.example.ts.net",
              projectId: "proj-1",
              projectTitle: "shape",
              title: "Polish sidebar spacing",
              provider: "codex",
              branch: "main",
              worktreePath: null,
              isSubagent: false,
              parentThreadId: null,
              runStatus: "running",
              latestMessage: null,
              updatedAt: new Date().toISOString(),
              pullRequests: [],
              pendingRequests: [],
            },
          ],
          workflowQuestions: [],
        }),
      });
      expect(syncRes.status).toBe(200);

      const listRes2 = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", "mcp-session-id": sessionId! },
        body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/list" }),
      });
      const listJson2 = (await listRes2.json()) as { result: { tools: Array<{ name: string }> } };
      expect(listJson2.result.tools.map((t) => t.name)).toContain("board_t3");

      // 8. /llms.txt renders instructions
      const llms = await (await fetch(`${base}/llms.txt`)).text();
      expect(llms).toContain("Streamable HTTP");
      expect(llms).toContain("board_read");
    } finally {
      running.stop();
    }
  });
});

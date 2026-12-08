import { expect, test } from "bun:test";
import { startBoardServer } from "../src/server";
import type { Post } from "../src/shared/types";

test("Later snoozes a question for a while, then it comes back with its choices", async () => {
  const running = startBoardServer({ port: 0, dbPath: ":memory:", hubHost: "studio" });
  const base = `http://127.0.0.1:${running.server.port}`;
  const http = async <T = any>(method: string, path: string, body?: unknown) =>
    (await (
      await fetch(`${base}${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    ).json()) as T;
  const { hub, db } = running as any;
  const inNeeds = (id: string) => hub.getState().needsYou.some((i: any) => i.postId === id);
  const inSnoozed = (id: string) => (hub.getState().snoozed ?? []).some((i: any) => i.postId === id);
  try {
    const q = await http<Post>("POST", "/api/posts", {
      agent: "mos", host: "studio", state: "needs-you", message: "Ship A or B?", choices: ["A", "B"],
    });
    expect(inNeeds(q.id)).toBe(true);

    // Snooze: off Needs you, listed as snoozed, still open with its choices
    const snoozed = await http<Post>("POST", `/api/posts/${q.id}/snooze`, { minutes: 60 });
    expect(snoozed.state).toBe("needs-you");
    expect(snoozed.resolvedAt).toBeNull();
    expect(Date.parse(snoozed.snoozedUntil!) - Date.now()).toBeGreaterThan(59 * 60_000);
    expect(inNeeds(q.id)).toBe(false);
    expect(inSnoozed(q.id)).toBe(true);
    expect(hub.getState().snoozed[0].choices).toEqual(["A", "B"]);

    // Agents are told not to re-ask
    const read = await http("POST", "/mcp", {
      jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "bodo_read", arguments: { for: "mos" } },
    });
    expect(JSON.stringify(read)).toContain("snoozed by the human");

    // "Ask me now" brings it back
    await http("POST", `/api/posts/${q.id}/unsnooze`);
    expect(inNeeds(q.id)).toBe(true);
    expect(inSnoozed(q.id)).toBe(false);

    // Time runs out: the ticker brings it back on its own and it may alert again
    await http("POST", `/api/posts/${q.id}/snooze`, { minutes: 60 });
    db.db.query("UPDATE posts SET snoozed_until = ?1 WHERE id = ?2").run(new Date(Date.now() - 1000).toISOString(), q.id);
    expect(db.tick()).toBe(true);
    expect(inNeeds(q.id)).toBe(true);
    expect(db.markAlertNotified(`post:${q.id}`)).toBe(true);

    // Only open questions can be snoozed
    await http("POST", `/api/posts/${q.id}/resolve`);
    expect((await http("POST", `/api/posts/${q.id}/snooze`)).error).toBeTruthy();
  } finally {
    running.stop();
  }
});

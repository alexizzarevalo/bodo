import { expect, test } from "bun:test";
import type { Post } from "../src/shared/types";
import { foldStarted } from "../src/web/fold";

let n = 0;
const post = (state: Post["state"], extra: Partial<Post> = {}): Post => ({
  id: `p${n++}`, createdAt: "", agent: "claude", source: "mcp", host: "studio", repo: "shop", branch: "main",
  topic: null, to: null, state, message: "", details: null, threadId: null, choices: [], recommended: null,
  resolvedAt: null, pickup: null, nudgedAt: null, replies: [], ...extra,
});
/** Rows left over, and what is in each Done. */
const fold = (posts: Post[], keep?: (p: Post) => boolean) => {
  const { rows, startedBy } = foldStarted(posts, keep);
  return rows.map((r) => [r.id, ...(startedBy.get(r.id) ?? []).map((s) => s.id)].join(" "));
};

test("a Done takes in the Started posts it finished, newest first", () => {
  const [d2, w3, d1, w2, w1] = [post("done"), post("working"), post("done"), post("working"), post("working")];
  expect(fold([d2, w3, d1, w2, w1])).toEqual([`${d2.id} ${w3.id}`, `${d1.id} ${w2.id} ${w1.id}`]);
  // Started since
  const now = post("working");
  expect(fold([now, d1, w1])).toEqual([now.id, `${d1.id} ${w1.id}`]);
});

test("only the same session's work is folded", () => {
  const done = (extra = {}) => post("done", extra);
  for (const [d, w] of [
    [{}, { agent: "codex" }],
    [{}, { host: "laptop" }],
    [{}, { repo: "docs" }],
    [{ branch: "a" }, { branch: "b" }],
    [{ threadId: "t1" }, { threadId: "t2" }],
    [{}, { to: "codex" }],
    [{}, { replies: [{ id: "r", postId: "", createdAt: "", author: "you", source: "human" as const, message: "wait" }] }],
  ] as Array<[Partial<Post>, Partial<Post>]>) {
    expect(fold([done(d), post("working", w)])).toHaveLength(2);
  }
  for (const [d, w] of [
    [{ agent: "Claude" }, {}],
    [{ repo: "Shop", branch: null }, {}],
    [{ threadId: "t1" }, {}],
    [{ threadId: "t1", repo: "docs", host: "laptop" }, { threadId: "t1" }],
  ] as Array<[Partial<Post>, Partial<Post>]>) {
    expect(fold([done(d), post("working", w)])).toHaveLength(1);
  }
  // Notes and questions in between stay
  expect(fold([done(), post("note"), post("needs-you"), post("working")])).toHaveLength(3);
  const held = post("working");
  expect(fold([done(), held], (p) => p === held)).toHaveLength(2);
});

import type { T3ActionRequest } from "../shared/types";
import { parseErrorResponse } from "./utils";

/** `keepalive` lets a write that is still in flight survive the tab closing. */
async function post(path: string, body: unknown, fallback: string): Promise<Response> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    keepalive: true,
  });
  if (!res.ok && res.status !== 502) throw new Error(await parseErrorResponse(res, fallback));
  return res;
}

export async function replyToPost(postId: string, message: string, resolve = false): Promise<void> {
  await post(
    `/api/posts/${encodeURIComponent(postId)}/replies`,
    { message, author: "you", source: "human", resolve },
    "Could not send reply"
  );
}

export async function resolvePost(postId: string): Promise<void> {
  await post(`/api/posts/${encodeURIComponent(postId)}/resolve`, {}, "Could not mark done");
}

export async function deferToTodo(postId: string): Promise<void> {
  await post(`/api/posts/${encodeURIComponent(postId)}/todo`, {}, "Could not move to tasks");
}

export async function nudge(postId: string): Promise<void> {
  const path = `/api/posts/${encodeURIComponent(postId)}/nudge`;
  const res = await post(path, {}, "Could not nudge");
  if (!res.ok) throw new Error(await parseErrorResponse(res, "Could not reach T3"));
}

export async function t3Action(req: T3ActionRequest, fallback: string): Promise<unknown> {
  const res = await post("/api/t3/action", req, fallback);
  const json = (await res.json()) as { ok: boolean; output?: unknown; error?: string };
  if (!json.ok) throw new Error(json.error || fallback);
  return json.output;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

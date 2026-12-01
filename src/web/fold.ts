import type { Post } from "../shared/types";

/** Whether `done` finished what `started` began: the same rules a "done" clears a row by. */
function finishes(done: Post, started: Post): boolean {
  if (done.agent.toLowerCase() !== started.agent.toLowerCase()) return false;
  if (done.threadId && started.threadId) return done.threadId === started.threadId;
  return (
    done.host === started.host &&
    done.repo?.toLowerCase() === started.repo?.toLowerCase() &&
    (!done.branch || !started.branch || done.branch === started.branch)
  );
}

/**
 * Puts each Started post inside the Done that finished it. Takes posts newest
 * first. A post somebody replied to, or that `keep` holds on to, stays a row.
 */
export function foldStarted(
  posts: Post[],
  keep: (post: Post) => boolean = () => false
): { rows: Post[]; startedBy: Map<string, Post[]> } {
  const rows: Post[] = [];
  const dones: Post[] = [];
  const startedBy = new Map<string, Post[]>();
  for (const p of posts) {
    if (p.state === "working" && !p.to && p.replies.length === 0 && !keep(p)) {
      // The nearest one after it
      const done = dones.findLast((d) => finishes(d, p));
      if (done) {
        startedBy.set(done.id, [...(startedBy.get(done.id) ?? []), p]);
        continue;
      }
    }
    if (p.state === "done") dones.push(p);
    rows.push(p);
  }
  return { rows, startedBy };
}

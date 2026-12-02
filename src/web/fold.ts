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

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

/** A finished update nobody needs to read on its own: no replies, not for anyone. */
const routine = (p: Post) => p.state === "done" && p.replies.length === 0 && !p.to;

/**
 * Folds a run of finished updates from the same agent on the same repo, on the same day, into
 * the newest of them. Takes rows newest first; `keep` holds a post out as its own row.
 */
export function groupRepeats(
  rows: Post[],
  keep: (post: Post) => boolean = () => false
): { rows: Post[]; earlierBy: Map<string, Post[]> } {
  const out: Post[] = [];
  const earlierBy = new Map<string, Post[]>();
  for (const p of rows) {
    const lead = out.at(-1);
    if (
      lead &&
      routine(lead) &&
      routine(p) &&
      !keep(p) &&
      lead.agent.toLowerCase() === p.agent.toLowerCase() &&
      lead.repo?.toLowerCase() === p.repo?.toLowerCase() &&
      sameDay(lead.createdAt, p.createdAt)
    ) {
      earlierBy.set(lead.id, [...(earlierBy.get(lead.id) ?? []), p]);
      continue;
    }
    out.push(p);
  }
  return { rows: out, earlierBy };
}

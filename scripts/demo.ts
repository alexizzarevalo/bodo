/**
 * Demo boards for editing the UI: fake data, in memory, rebuilt and reloaded on
 * save. Never touches dist/web, ~/.bodo or T3, so it is safe next to a live hub.
 */
import { watch } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { startBoardServer } from "../src/server/index";
import type { CreatePostInput, T3Thread, T3WorkflowQuestion } from "../src/shared/types";
import { buildWeb } from "./build-web";
import { desktopShot, phoneShot } from "./demo-shots";
import { sniffImage } from "../src/server/images";

const { values: flags } = parseArgs({
  options: {
    port: { type: "string", default: "4400" },
    host: { type: "string", default: "127.0.0.1" },
  },
});

const root = path.resolve(import.meta.dir, "..");
const webDir = path.join(root, "dist", "demo");
const T3_URL = "https://example.com";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

// ---------------------------------------------------------------- data

type DemoPost = Omit<CreatePostInput, "source" | "host" | "images"> & {
  host?: string;
  /** Made-up screenshots to attach. */
  shots?: Array<() => Uint8Array>;
  age: number;
  replies?: Array<{ author: string; message: string; human?: boolean }>;
  /** Minutes since the human answered. */
  answered?: number;
  pickedUp?: boolean;
};
type DemoThread = Partial<T3Thread> & { title: string; age: number };

interface Scenario {
  name: string;
  about: string;
  posts: DemoPost[];
  threads: DemoThread[];
  questions: T3WorkflowQuestion[];
  /** Keep new work arriving. */
  live?: boolean;
}

const LONG_NOTE =
  "Handoff: the rate limiter now lives in `src/server/limits.ts`. Old middleware is gone, so call `limit()` directly. I left two TODOs where the burst window is hard-coded, and the tests cover the sliding window but not clock skew.\n\n- Next: wire into `/api/upload`\n- Then delete the legacy config";

const history: DemoPost[] = [
  { agent: "claude", repo: "storefront", state: "done", age: 4, message: "Merged PR #132. All checks green.", shots: [() => phoneShot("#f43f5e"), () => phoneShot("#f43f5e", 1)] },
  { agent: "claude", repo: "storefront", state: "working", age: 21, message: "Review comments on PR #132 are fixed, waiting for checks" },
  { agent: "claude", repo: "storefront", state: "working", age: 52, message: "Starting the saved-cards page" },
  { agent: "codex", repo: "ops", state: "done", age: 30, message: "Scheduled production check: no change. Ledger updated." },
  { agent: "codex", repo: "ops", state: "done", age: 34, message: "Scheduled production check: no change. Ledger updated." },
  { agent: "codex", repo: "ops", state: "done", age: 38, message: "Scheduled production check found one stale cache entry and cleared it." },
  { agent: "codex", repo: "api", state: "note", to: "claude", age: 22, message: LONG_NOTE },
  {
    agent: "antigravity",
    repo: "docs",
    state: "needs-you",
    age: 64,
    message: "Publish the migration guide now, or wait for the 2.0 release?",
    choices: ["Publish now", "Wait"],
    replies: [{ author: "you", message: "Publish now", human: true }],
    answered: 60,
    pickedUp: true,
  },
  { agent: "claude", repo: "api", state: "done", branch: "fix/cache-key", age: 95, message: "**Root cause:** stale cache key in `getUser()`. Fixed, with a regression test." },
  { agent: "claude", repo: "api", state: "working", branch: "fix/cache-key", age: 130, message: "Looking into stale profiles after a rename" },
  { agent: "codex", repo: "mobile", state: "done", host: "laptop", age: 1500, message: "Finished the `bun test` run, see https://example.com/runs/481 for details" },
  { agent: "antigravity", repo: "storefront", state: "done", age: 1620, message: "Landing page copy pass is live.", shots: [() => desktopShot("#10b981", 1)] },
  ...Array.from({ length: 12 }, (_, i): DemoPost => ({
    agent: ["claude", "codex", "antigravity"][i % 3]!,
    repo: ["api", "docs", "storefront", "mobile"][i % 4]!,
    state: i % 3 === 1 ? "note" : "done",
    age: 3000 + i * 700,
    message: `Merged PR #${120 - i}. ${i % 2 ? "Follow-ups are in the issue." : "All checks green."}`,
  })),
];

const idleThreads: DemoThread[] = [
  { title: "Dark mode tokens", age: 15, projectTitle: "storefront", runStatus: "interrupted" },
  { title: "Docs orchestrator", age: 38, projectTitle: "docs", provider: "antigravity", runStatus: "completed", subagentCount: 2 },
];

const scenarios: Scenario[] = [
  {
    name: "busy",
    about: "questions, approvals, failures, many agents",
    posts: [
      { agent: "codex", repo: "api", host: "laptop", state: "blocked", topic: "Missing secret", age: 2, message: "`WEBHOOK_SECRET` is not set in preview, so I can't verify signatures. Add it, or should I stub it?" },
      { agent: "claude", repo: "storefront", state: "needs-you", topic: "Backup retention", age: 9, threadId: "t1", message: "Keep 14 or 30 days of backups? 30 covers a full billing cycle and costs about $4 more a month.", choices: ["14 days", "30 days"], recommended: "30 days" },
      {
        agent: "antigravity",
        repo: "docs",
        state: "needs-you",
        age: 31,
        message: "Which of these should the getting-started page lead with? I have drafts of all three and the rest of the navigation depends on this one.",
        choices: ["The CLI install, because most visitors already have a terminal open", "The hosted dashboard", "A short video"],
        recommended: "The CLI install, because most visitors already have a terminal open",
        replies: [{ author: "claude", message: "The install page gets 4x the traffic, if that helps." }],
      },
      {
        agent: "codex",
        repo: "mobile",
        state: "needs-you",
        topic: "Rollout order",
        age: 35,
        message: "Roll the new sign-in out to everyone today, or 10% first? I'd start at 10%.",
        shots: [() => phoneShot("#8b5cf6")],
        details: "What changes:\n\n- Passkeys become the default on iOS 17 and later\n- Existing sessions stay signed in\n- `AUTH_V2` can be switched off without a release\n\nAt 10% we would see about 4,000 sign-ins a day, which is enough to catch a failure rate above 0.5%.",
        choices: ["Everyone", "10% first"],
        recommended: "10% first",
      },
      {
        agent: "claude",
        repo: "docs",
        state: "needs-you",
        topic: "Docs pages",
        age: 3,
        message: "Which component pages should get the new docs layout next? Pick any; I'd start with Actions and Forms.",
        shots: [() => desktopShot("#6366f1"), () => desktopShot("#0ea5e9", 1), () => phoneShot("#6366f1"), () => desktopShot("#f97316", 2)],
        choices: ["Actions", "Forms", "Navigation", "Overlays", "Data display"],
        multiSelect: true,
        recommended: "Actions",
      },
      {
        agent: "mos-orchestrator",
        repo: "os",
        state: "needs-you",
        topic: "AWS sign-in",
        age: 1,
        message: "Sign in to AWS so I can push the release. The link works for 10 minutes.",
        actionUrl: "https://example.com/sso/start",
        expiresInMinutes: 10,
        choices: ["Signed in"],
      },
      {
        agent: "mos-orchestrator",
        repo: "os",
        state: "needs-you",
        topic: "Call steps",
        age: 2,
        message: "Run the 7 call steps you said you'd do tomorrow morning.",
        remindAt: new Date(Date.now() + 14 * 3_600_000).toISOString(),
      },
      {
        agent: "mos-orchestrator",
        repo: "os",
        state: "needs-you",
        topic: "AWS sign-in",
        age: 40,
        message: "Sign in to AWS (first link).",
        // Runs out on the board's first tick, to show an expired question
        expiresInMinutes: 0.01,
      },
      {
        agent: "ops",
        repo: "api",
        state: "needs-you",
        age: 38,
        message: "The nightly export has failed three times since Friday. Please check that the storage bucket still allows writes from the export account, because the error says access denied and nothing in the repo changed that week. If it does, I think the token was rotated and the new one was never added to the job. Once you confirm which it is, I can rerun the last three nights and check the row counts against the source tables before anyone uses them on Monday.",
        choices: ["Bucket is fine", "I fixed the bucket", "Skip it"],
        recommended: "Bucket is fine",
      },
      { agent: "claude", repo: "mobile", state: "working", branch: "feat/menubar", age: 3, message: "Building the menubar primitive, focus management next." },
      { agent: "api-orchestrator", threadId: "t0", repo: "api", state: "working", branch: "fix/webhook-retry", age: 4, message: "Backoff is capped at 5 minutes. PR next, then the billing team's replay script." },
      { agent: "codex", repo: "docs", state: "working", age: 12, message: "Rewriting the API reference examples" },
      {
        agent: "claude",
        repo: "storefront",
        threadId: "t4",
        state: "needs-you",
        age: 41,
        message: "Should dark mode follow the system setting, or have its own switch?",
        choices: ["Follow the system", "Own switch"],
        replies: [{ author: "you", message: "Follow the system", human: true }],
        answered: 22,
      },
      {
        agent: "codex",
        repo: "mobile",
        state: "needs-you",
        age: 12,
        message: "Can I drop support for the 2023 API version?",
        choices: ["Yes", "Not yet"],
        replies: [{ author: "you", message: "Not yet", human: true }],
        answered: 6,
      },
      ...["api", "storefront", "mobile", "docs", "api", "mobile"].map((repo, i): DemoPost => ({
        agent: `worker-${i + 1}`,
        repo,
        branch: `task/${i + 1}`,
        state: "working",
        age: 14 + i * 3,
        message: ["Porting tests to the new runner", "Checking bundle size", "Reviewing PR #131"][i % 3]!,
      })),
      ...history,
    ],
    threads: [
      { title: "Fix webhook retry backoff so failed deliveries stop hammering the billing service", age: 0, projectTitle: "api", branch: "fix/webhook-retry", subagentCount: 3, latestMessage: "Running the integration suite, 41 of 63 passing" },
      { title: "🛠️ api orchestrator", age: 0, projectTitle: "api", provider: "claudeAgent", latestAsk: "Move webhook retries onto a queue so one slow partner can't hold up checkout" },
      { title: "Port settings page", age: 1, projectTitle: "storefront", provider: "codex", pullRequests: [{ number: 212, repository: "example/storefront", url: "https://example.com/pull/212" }] },
      { title: "Run migration 0042", age: 6, projectTitle: "api", runStatus: "waiting", pendingRequests: [{ id: "req1", threadId: "t2", kind: "command-approval", summary: "bun run db:migrate --env production", createdAt: ago(6) }] },
      { title: "Flaky checkout test", age: 8, projectTitle: "storefront", runStatus: "failed", latestMessage: "Build failed: TS2345" },
      { title: "Docs layout", age: 12, projectTitle: "kit", runStatus: "completed", latestMessage: "The Button page has the new docs layout, with examples and every state. Roll it out to the other component pages, starting with Actions and Forms?" },
      ...idleThreads,
    ],
    questions: [
      { runId: "run1", waitName: "approve-release", workflowName: "Release", prompt: "Ship 2.4.0 to everyone?", choices: ["Ship it", "Hold"], createdAt: ago(18) },
    ],
  },
  {
    name: "calm",
    about: "nothing needs you, one agent working",
    posts: history,
    threads: [{ title: "API orchestrator", age: 0, projectTitle: "api", provider: "antigravity", subagentCount: 3, latestMessage: "Started the full sequence" }, ...idleThreads],
    questions: [],
  },
  { name: "empty", about: "first run, no data", posts: [], threads: [], questions: [] },
  { name: "live", about: "something new every few seconds", posts: history, threads: idleThreads, questions: [], live: true },
];

// ---------------------------------------------------------------- boards

function startScenario(s: Scenario, port: number): string {
  const { hub } = startBoardServer({
    port,
    hostname: flags.host,
    dbPath: ":memory:",
    hubHost: "studio",
    webDir,
  });
  const sql = hub.db.db;

  const activeAges = new Map<string, number>();

  for (const { age, replies, answered, pickedUp, shots, ...post } of s.posts.toReversed()) {
    const images = (shots ?? []).map((make) => {
      const bytes = make();
      return hub.db.saveImage(bytes, sniffImage(bytes)!).id;
    });
    const { id } = hub.createPost({ host: "studio", ...post, images, source: "mcp" });
    for (const r of replies ?? []) {
      hub.createReply({ postId: id, author: r.author, message: r.message, source: r.human ? "human" : "mcp", resolve: r.human });
    }
    if (answered !== undefined) {
      sql
        .query("UPDATE posts SET resolved_at = ?1, picked_up_at = ?2 WHERE id = ?3")
        .run(ago(answered), pickedUp ? ago(answered - 1) : null, id);
      // It is a thread that stopped, or an agent that went elsewhere
      sql.query("DELETE FROM presence WHERE post_id = ?1").run(id);
    } else if (post.state !== "done" && age < 45) activeAges.set(id, age);
    sql.query("UPDATE posts SET created_at = ?1 WHERE id = ?2").run(ago(age), id);
    sql.query("UPDATE presence SET updated_at = ?1 WHERE post_id = ?2").run(ago(age), id);
  }
  if (s.posts.length === 0) return `http://${flags.host}:${port}`;

  let threads: T3Thread[] = s.threads.map(({ age, ...t }, i) => ({
    id: `t${i}`,
    host: "studio",
    t3Url: T3_URL,
    projectId: t.projectTitle ?? "api",
    projectTitle: "api",
    provider: "claude",
    branch: "main",
    worktreePath: null,
    isSubagent: false,
    parentThreadId: null,
    runStatus: "running",
    latestMessage: null,
    updatedAt: ago(age),
    pullRequests: [],
    pendingRequests: [],
    ...t,
  }));
  let questions = s.questions;
  const messages: Record<string, Array<{ role: string; text: string }>> = {};

  const sync = () => {
    // Agents drop off after a while unless they keep checking in
    for (const [postId, age] of activeAges) {
      sql.query("UPDATE presence SET updated_at = ?1 WHERE post_id = ?2").run(ago(age), postId);
    }
    hub.syncT3Node({
      host: "studio",
      t3Url: T3_URL,
      relayUrl: null,
      projects: ["api", "docs", "mobile", "storefront"].map((id) => ({
        id,
        title: id,
        workspaceRoot: `/code/${id}`,
        // Some picked in T3, the rest get a letter
        icon: id === "api" ? { name: "server", color: "sky" } : id === "storefront" ? { name: "shopping-bag", color: "orange" } : null,
      })),
      threads,
      workflowQuestions: questions,
    });
  };

  // Stands in for T3: actions change the demo, and reach nothing real
  hub.runT3Action = async (req) => {
    const id = req.threadId ?? "";
    const thread = threads.find((t) => t.id === id);
    const log = (messages[id] ??= [
      { role: "user", text: thread?.title ?? "Start" },
      { role: "assistant", text: thread?.latestMessage ?? "Running `bun test`, **41 of 63** passing." },
    ]);
    if (req.action === "show") return { ok: true, output: { messages: log } };
    if (req.action === "send") log.push({ role: "user", text: req.message ?? "" });
    if (req.action === "signal") questions = questions.filter((q) => q.runId !== req.runId);
    if (req.action === "start") {
      const project = req.project ?? "api";
      threads = [
        {
          ...threads[0]!,
          id: crypto.randomUUID(),
          title: req.title || req.message || "New thread",
          projectId: project,
          projectTitle: project,
          subagentCount: 0,
          pullRequests: [],
          pendingRequests: [],
          runStatus: "running",
          latestMessage: "Starting…",
          updatedAt: ago(0),
        },
        ...threads,
      ];
    }
    sync();
    return { ok: true };
  };

  sync();
  setInterval(sync, 15_000);
  if (s.live) {
    let n = 0;
    const repos = ["api", "storefront", "docs", "mobile"];
    setInterval(() => {
      const repo = repos[n % 4]!;
      const worker = { agent: `worker-${n % 12}`, host: "studio", repo, source: "mcp" as const };
      const step = n++ % 6;
      if (step === 1) {
        hub.createPost({ ...worker, agent: "claude", state: "needs-you", topic: `Release ${n}`, message: "Ship this to everyone, or hold it for review?", choices: ["Ship it", "Hold"] });
      } else if (step === 3) {
        void hub.runT3Action({ action: "start", project: repo, title: `Thread ${n}: tidy up the ${repo} tests` });
      } else if (step === 5) {
        hub.createPost({ ...worker, agent: `worker-${(n + 5) % 12}`, state: "done", message: `Finished task ${n}. All checks green.` });
      } else {
        hub.createPost({ ...worker, state: "working", message: `Starting task ${n} in ${repo}` });
      }
    }, 5000);
  }
  return `http://${flags.host}:${port}`;
}

// ---------------------------------------------------------------- build

const RELOAD = `<script>
  let build;
  setInterval(async () => {
    const next = await fetch("/build.json").then((r) => r.text()).catch(() => build);
    if (build !== undefined && next !== build) {
      sessionStorage.setItem("demo-scroll", scrollY);
      location.reload();
    }
    build = next;
  }, 500);
  // The page is empty until data arrives, so the browser can't restore scroll itself
  const scroll = Number(sessionStorage.getItem("demo-scroll"));
  sessionStorage.removeItem("demo-scroll");
  if (scroll) {
    const started = Date.now();
    const restore = () => {
      scrollTo(0, scroll);
      if (scrollY < scroll && Date.now() - started < 2000) requestAnimationFrame(restore);
    };
    restore();
  }
</script>`;

async function build(): Promise<void> {
  const started = performance.now();
  try {
    await buildWeb(webDir, { dev: true });
    const index = Bun.file(path.join(webDir, "index.html"));
    await Bun.write(index, (await index.text()).replace("</body>", `${RELOAD}</body>`));
    await Bun.write(path.join(webDir, "build.json"), String(Date.now()));
    console.log(`Built in ${Math.round(performance.now() - started)}ms`);
  } catch (err) {
    // Keep serving the last good build
    console.error(err);
  }
}

await rm(webDir, { recursive: true, force: true });
await build();

let building = false;
let dirty = false;
async function rebuild() {
  if (building) {
    dirty = true;
    return;
  }
  building = true;
  do {
    dirty = false;
    await build();
  } while (dirty);
  building = false;
}

let timer: Timer | undefined;
for (const dir of ["src/web", "src/shared"]) {
  watch(path.join(root, dir), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => void rebuild(), 60);
  });
}

console.log("\nDemo boards (fake data, reset on restart):");
scenarios.forEach((s, i) => {
  console.log(`  ${startScenario(s, Number(flags.port) + i)}  ${s.name}: ${s.about}`);
});
console.log("\nEdit src/web and save; the page reloads itself. Ctrl+C stops.\n");

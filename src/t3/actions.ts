import type { T3ActionRequest } from "../shared/types";
import { defaultT3Home } from "./reader";

async function runT3Cli(args: string[]): Promise<{ ok: boolean; output?: unknown; error?: string }> {
  try {
    const proc = Bun.spawn(["t3", ...args], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    const exit = await proc.exited;
    if (exit !== 0) {
      return {
        ok: false,
        error: stderr.trim() || stdout.trim() || `t3 exited with code ${exit}`,
      };
    }
    const trimmed = stdout.trim();
    if (!trimmed) return { ok: true, output: { ok: true } };
    try {
      return { ok: true, output: JSON.parse(trimmed) };
    } catch {
      return { ok: true, output: trimmed };
    }
  } catch (err) {
    return {
      ok: false,
      error: `Failed to execute t3 CLI: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function executeLocalT3Action(
  req: T3ActionRequest,
  t3Home = defaultT3Home()
): Promise<{ ok: boolean; output?: unknown; error?: string }> {
  const baseArgs = ["--base-dir", t3Home];

  switch (req.action) {
    case "start": {
      if (!req.project?.trim() || !req.message?.trim()) {
        return { ok: false, error: "`project` and `message` are required for T3 start." };
      }
      const args = ["thread", "start", ...baseArgs, "--json"];
      if (req.title?.trim()) {
        args.push("--title", req.title.trim());
      } else {
        args.push("--generate-title");
      }
      if (req.worktree?.trim()) {
        args.push("--worktree", req.worktree.trim());
      }
      if (req.branch?.trim()) {
        args.push("--branch", req.branch.trim());
      }
      args.push(req.project.trim(), req.message.trim());
      return runT3Cli(args);
    }

    case "send": {
      if (!req.threadId?.trim() || !req.message?.trim()) {
        return { ok: false, error: "`threadId` and `message` are required for T3 send." };
      }
      return runT3Cli([
        "thread",
        "send",
        ...baseArgs,
        "--json",
        req.threadId.trim(),
        req.message.trim(),
      ]);
    }

    case "show": {
      if (!req.threadId?.trim()) {
        return { ok: false, error: "`threadId` is required for T3 show." };
      }
      return runT3Cli(["thread", "show", ...baseArgs, "--json", req.threadId.trim()]);
    }

    case "signal": {
      if (!req.runId?.trim() || !req.waitName?.trim()) {
        return { ok: false, error: "`runId` and `waitName` are required for T3 signal." };
      }
      const payload = JSON.stringify(req.value ?? {});
      return runT3Cli([
        "workflow",
        "signal",
        ...baseArgs,
        "--run",
        req.runId.trim(),
        "--wait",
        req.waitName.trim(),
        payload,
      ]);
    }

    default:
      return { ok: false, error: `Unknown T3 action: ${String(req.action)}` };
  }
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface BoardClientConfig {
  url?: string;
  servicePrompted?: boolean;
}

export function boardHomeDir(): string {
  return process.env.BOARD_HOME || path.join(os.homedir(), ".board");
}

export function configPath(): string {
  return path.join(boardHomeDir(), "config.json");
}

export function loadConfig(): BoardClientConfig {
  try {
    const p = configPath();
    if (!existsSync(p)) return {};
    return JSON.parse(readFileSync(p, "utf8")) as BoardClientConfig;
  } catch {
    return {};
  }
}

export function saveConfig(next: BoardClientConfig): void {
  const dir = boardHomeDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(configPath(), JSON.stringify(next, null, 2) + "\n", "utf8");
}

export function resolveHubUrl(flagUrl?: string): string {
  const raw =
    flagUrl ||
    process.env.BOARD_URL ||
    loadConfig().url ||
    "http://127.0.0.1:3333";
  return raw.replace(/\/$/, "");
}

export async function inferGitContext(): Promise<{ repo: string | null; branch: string | null }> {
  try {
    const topProc = Bun.spawn(["git", "rev-parse", "--show-toplevel"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const topText = (await new Response(topProc.stdout).text()).trim();
    const topExit = await topProc.exited;
    if (topExit !== 0 || !topText) return { repo: null, branch: null };

    const branchProc = Bun.spawn(["git", "rev-parse", "--abbrev-ref", "HEAD"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const branchText = (await new Response(branchProc.stdout).text()).trim();
    const branchExit = await branchProc.exited;

    return {
      repo: path.basename(topText),
      branch: branchExit === 0 && branchText ? branchText : null,
    };
  } catch {
    return { repo: null, branch: null };
  }
}

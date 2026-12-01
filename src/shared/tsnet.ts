import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { boardHomeDir } from "../cli/config";

const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidTsnetHostname(name: string): boolean {
  return HOSTNAME_RE.test(name);
}

export function tsnetSourceDir(): string {
  return path.resolve(import.meta.dir, "..", "..", "tsnet");
}

export function tsnetBinaryPath(): string {
  const ext = process.platform === "win32" ? ".exe" : "";
  return path.join(boardHomeDir(), "bin", `bodo-tsnet${ext}`);
}

export function tsnetStateDir(hostname: string): string {
  return path.join(boardHomeDir(), "tsnet", hostname);
}

function needsRebuild(binPath: string, srcDir: string): boolean {
  if (!existsSync(binPath)) return true;
  try {
    const binMtime = statSync(binPath).mtimeMs;
    for (const file of ["main.go", "go.mod", "go.sum"]) {
      const p = path.join(srcDir, file);
      if (existsSync(p) && statSync(p).mtimeMs > binMtime) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

export async function ensureTsnetBinary(): Promise<{
  ok: boolean;
  binPath: string;
  error?: string;
}> {
  const binPath = tsnetBinaryPath();
  const srcDir = tsnetSourceDir();

  if (!needsRebuild(binPath, srcDir)) {
    return { ok: true, binPath };
  }

  if (!existsSync(path.join(srcDir, "main.go"))) {
    return {
      ok: false,
      binPath,
      error: `tsnet helper source not found at ${srcDir}`,
    };
  }

  const goBin = Bun.which("go");
  if (!goBin) {
    return {
      ok: false,
      binPath,
      error:
        "Go is required to build the tsnet helper (install Go or use --url with your own proxy).",
    };
  }

  mkdirSync(path.dirname(binPath), { recursive: true });

  const proc = Bun.spawn(
    [goBin, "build", "-trimpath", "-ldflags=-s -w", "-o", binPath, "."],
    {
      cwd: srcDir,
      stdout: "pipe",
      stderr: "pipe",
    }
  );
  const stderr = await new Response(proc.stderr).text();
  const exit = await proc.exited;
  if (exit !== 0) {
    return {
      ok: false,
      binPath,
      error: stderr.trim() || `go build exited with code ${exit}`,
    };
  }

  return { ok: true, binPath };
}

export interface TsnetProxyOptions {
  hostname: string;
  target: string;
  stateDir?: string;
  onAuthUrl?: (url: string) => void;
  onReady?: (url: string) => void;
  onError?: (message: string) => void;
}

export interface TsnetProxyHandle {
  ready: Promise<{ ok: boolean; url?: string; error?: string }>;
  stop: () => void;
}

async function readLines(
  stream: ReadableStream<Uint8Array>,
  onLine: (line: string) => void
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx = buf.indexOf("\n");
      while (idx !== -1) {
        const line = buf.slice(0, idx).replace(/\r$/, "");
        buf = buf.slice(idx + 1);
        if (line.length > 0) onLine(line);
        idx = buf.indexOf("\n");
      }
    }
    const tail = buf.trim();
    if (tail.length > 0) onLine(tail);
  } catch {
    // Stream closed on shutdown
  }
}

export async function startTsnetProxy(
  opts: TsnetProxyOptions
): Promise<TsnetProxyHandle> {
  const built = await ensureTsnetBinary();
  if (!built.ok) {
    return {
      ready: Promise.resolve({ ok: false, error: built.error }),
      stop: () => {},
    };
  }

  const stateDir = opts.stateDir || tsnetStateDir(opts.hostname);
  mkdirSync(stateDir, { recursive: true });

  let stopped = false;
  let currentProc: ReturnType<typeof Bun.spawn> | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let readySettled = false;
  let resolveReady!: (res: { ok: boolean; url?: string; error?: string }) => void;

  const ready = new Promise<{ ok: boolean; url?: string; error?: string }>((resolve) => {
    resolveReady = (res) => {
      if (readySettled) return;
      readySettled = true;
      resolve(res);
    };
  });

  let backoffMs = 2000;

  const spawnChild = () => {
    if (stopped) return;
    let lastErr = "";

    const proc = Bun.spawn(
      [
        built.binPath,
        "--hostname",
        opts.hostname,
        "--dir",
        stateDir,
        "--target",
        opts.target,
      ],
      {
        stdout: "pipe",
        stderr: "pipe",
      }
    );
    currentProc = proc;

    if (proc.stdout && typeof proc.stdout !== "number") {
      void readLines(proc.stdout, (line) => {
        if (line.startsWith("AUTH_URL ")) {
          const authUrl = line.slice("AUTH_URL ".length).trim();
          if (authUrl) opts.onAuthUrl?.(authUrl);
          return;
        }
        if (line.startsWith("READY ")) {
          const url = line.slice("READY ".length).trim();
          backoffMs = 2000;
          if (url) {
            opts.onReady?.(url);
            resolveReady({ ok: true, url });
          }
        }
      });
    }

    if (proc.stderr && typeof proc.stderr !== "number") {
      void readLines(proc.stderr, (line) => {
        lastErr = line;
        opts.onError?.(line);
      });
    }

    void proc.exited.then((code) => {
      if (currentProc === proc) currentProc = null;
      if (stopped) {
        resolveReady({ ok: false, error: "Stopped" });
        return;
      }
      if (!readySettled) {
        resolveReady({
          ok: false,
          error: lastErr || `bodo-tsnet exited with code ${code}`,
        });
        return;
      }
      // Unexpected exit after becoming ready: restart with backoff
      const delay = backoffMs;
      backoffMs = Math.min(backoffMs * 2, 15_000);
      restartTimer = setTimeout(() => {
        restartTimer = null;
        spawnChild();
      }, delay);
    });
  };

  spawnChild();

  return {
    ready,
    stop: () => {
      stopped = true;
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (currentProc) {
        try {
          currentProc.kill("SIGTERM");
        } catch {
          // Ignore
        }
        currentProc = null;
      }
    },
  };
}

import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { boardHomeDir } from "./config";
import { ansi } from "./ui";

export const LAUNCHD_LABEL = "com.brijr.bodo";

export function plistPath(): string {
  return path.join(os.homedir(), "Library", "LaunchAgents", `${LAUNCHD_LABEL}.plist`);
}

export function isMacOS(): boolean {
  return process.platform === "darwin";
}

export function isServiceInstalled(): boolean {
  return isMacOS() && existsSync(plistPath());
}

function getUid(): number {
  return typeof process.getuid === "function" ? process.getuid() : 501;
}

async function runLaunchctl(args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["launchctl", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const exit = await proc.exited;
  return { ok: exit === 0, stdout: stdout.trim(), stderr: stderr.trim() };
}

export async function isServiceRunning(): Promise<{ running: boolean; pid: number | null }> {
  if (!isMacOS()) return { running: false, pid: null };
  const uid = getUid();
  const res = await runLaunchctl(["print", `gui/${uid}/${LAUNCHD_LABEL}`]);
  if (!res.ok) return { running: false, pid: null };
  const pidMatch = res.stdout.match(/pid\s*=\s*(\d+)/);
  const stateRunning = /state\s*=\s*running/.test(res.stdout);
  const pid = pidMatch ? Number(pidMatch[1]) : null;
  return { running: stateRunning || Boolean(pid), pid };
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface InstallServiceOptions {
  port?: number;
  httpsPort?: number;
  tailscale?: boolean;
  t3?: boolean;
  notify?: boolean;
  dbPath?: string;
  name?: string;
  url?: string;
  bind?: string;
}

export async function installLaunchdService(
  opts: InstallServiceOptions = {}
): Promise<{ ok: boolean; plist: string; logPath: string; error?: string }> {
  if (!isMacOS()) {
    return {
      ok: false,
      plist: plistPath(),
      logPath: "",
      error: "launchd is only supported on macOS.",
    };
  }

  const home = os.homedir();
  const boardDir = boardHomeDir();
  mkdirSync(boardDir, { recursive: true });
  mkdirSync(path.dirname(plistPath()), { recursive: true });

  const bunBin = process.execPath;
  const entryScript = path.resolve(import.meta.dir, "..", "..", "bin", "bodo.ts");

  const programArgs = [bunBin, "run", entryScript, "up", "--service"];
  if (opts.port && opts.port !== 3333) programArgs.push("--port", String(opts.port));
  if (opts.httpsPort && opts.httpsPort !== 8443) {
    programArgs.push("--https-port", String(opts.httpsPort));
  }
  if (opts.name) programArgs.push("--name", opts.name);
  if (opts.url) programArgs.push("--url", opts.url);
  if (opts.bind) programArgs.push("--bind", opts.bind);
  if (opts.tailscale === false) programArgs.push("--no-tailscale");
  if (opts.t3 === false) programArgs.push("--no-t3");
  if (opts.notify) programArgs.push("--notify");
  if (opts.dbPath) programArgs.push("--db", opts.dbPath);

  const envPath = [
    path.join(home, ".bun", "bin"),
    path.join(home, ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ].join(":");

  const logPath = path.join(boardDir, "bodo.log");
  const errPath = path.join(boardDir, "bodo.err.log");

  const argsXml = programArgs.map((a) => `    <string>${xmlEscape(a)}</string>`).join("\n");

  const plistContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LAUNCHD_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${argsXml}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xmlEscape(envPath)}</string>
    <key>HOME</key>
    <string>${xmlEscape(home)}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xmlEscape(logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(errPath)}</string>
</dict>
</plist>
`;

  const targetPlist = plistPath();
  writeFileSync(targetPlist, plistContent, "utf8");

  const uid = getUid();
  // Unload any prior instance cleanly and wait briefly for launchd teardown
  const bootedOut = await runLaunchctl(["bootout", `gui/${uid}/${LAUNCHD_LABEL}`]);
  if (bootedOut.ok) {
    await Bun.sleep(400);
  }

  let boot = await runLaunchctl(["bootstrap", `gui/${uid}`, targetPlist]);
  for (let attempt = 0; !boot.ok && attempt < 4; attempt++) {
    await Bun.sleep(300);
    boot = await runLaunchctl(["bootstrap", `gui/${uid}`, targetPlist]);
  }
  if (!boot.ok) {
    // Fallback to kickstart if already registered
    const kick = await runLaunchctl(["kickstart", "-k", `gui/${uid}/${LAUNCHD_LABEL}`]);
    if (!kick.ok) {
      return {
        ok: false,
        plist: targetPlist,
        logPath,
        error: boot.stderr || kick.stderr || "launchctl bootstrap failed",
      };
    }
  }

  return { ok: true, plist: targetPlist, logPath };
}

export async function uninstallLaunchdService(): Promise<{ ok: boolean; error?: string }> {
  if (!isMacOS()) {
    return { ok: false, error: "launchd is only supported on macOS." };
  }
  const uid = getUid();
  await runLaunchctl(["bootout", `gui/${uid}/${LAUNCHD_LABEL}`]);
  const target = plistPath();
  if (existsSync(target)) {
    unlinkSync(target);
  }
  return { ok: true };
}

export async function restartLaunchdService(): Promise<{ ok: boolean; error?: string }> {
  if (!isMacOS()) {
    return { ok: false, error: "launchd is only supported on macOS." };
  }
  const uid = getUid();
  if (!isServiceInstalled()) {
    return { ok: false, error: "Service is not installed. Run `bodo service install`." };
  }
  const res = await runLaunchctl(["kickstart", "-k", `gui/${uid}/${LAUNCHD_LABEL}`]);
  return res.ok ? { ok: true } : { ok: false, error: res.stderr || "kickstart failed" };
}

export async function runServiceCommand(
  sub: string | undefined,
  opts: InstallServiceOptions = {}
): Promise<void> {
  if (!isMacOS()) {
    console.error("Background service management via launchd is macOS-only.");
    process.exit(1);
  }

  switch (sub) {
    case "install": {
      const res = await installLaunchdService(opts);
      if (!res.ok) {
        console.error(`Failed to install launchd service: ${res.error}`);
        process.exit(1);
      }
      console.log(`${ansi.green("✓")} Installed and started ${ansi.bold(LAUNCHD_LABEL)}`);
      console.log(`  ${ansi.dim("plist")} ${res.plist}`);
      console.log(`  ${ansi.dim("logs")}  ${res.logPath}`);
      if (opts.name) {
        console.log(`  ${ansi.dim("name")}  ${opts.name} (tsnet HTTPS on :443)`);
      } else if (opts.url) {
        console.log(`  ${ansi.dim("url")}   ${opts.url}`);
      }
      break;
    }

    case "uninstall": {
      const res = await uninstallLaunchdService();
      if (!res.ok) {
        console.error(`Failed to uninstall: ${res.error}`);
        process.exit(1);
      }
      console.log(`${ansi.green("✓")} Uninstalled ${ansi.bold(LAUNCHD_LABEL)}`);
      break;
    }

    case "restart": {
      const res = await restartLaunchdService();
      if (!res.ok) {
        console.error(`Failed to restart: ${res.error}`);
        process.exit(1);
      }
      console.log(`${ansi.green("✓")} Restarted ${ansi.bold(LAUNCHD_LABEL)}`);
      break;
    }

    case "status":
    default: {
      const installed = isServiceInstalled();
      const state = await isServiceRunning();
      const dot = state.running ? ansi.green("●") : ansi.gray("○");
      console.log(
        `${dot} ${ansi.bold(LAUNCHD_LABEL)}  ${
          state.running
            ? `running ${state.pid ? ansi.dim(`(pid ${state.pid})`) : ""}`
            : installed
              ? ansi.dim("installed, stopped")
              : ansi.dim("not installed")
        }`
      );
      if (installed) {
        console.log(`  ${ansi.dim("plist")} ${plistPath()}`);
        console.log(`  ${ansi.dim("logs")}  ${path.join(boardHomeDir(), "bodo.log")}`);
      }
      break;
    }
  }
}

export async function promptYesNo(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  process.stdout.write(`  ${question} ${ansi.dim("[y/N]")} `);
  return new Promise<boolean>((resolve) => {
    const onData = (chunk: Buffer) => {
      const line = chunk.toString("utf8").trim().toLowerCase();
      process.stdin.off("data", onData);
      process.stdin.pause();
      resolve(line === "y" || line === "yes");
    };
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}

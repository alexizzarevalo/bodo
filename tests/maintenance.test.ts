import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { BoardDb } from "../src/server/db";
import { runDailyMaintenance, startMaintenanceScheduler } from "../src/server/maintenance";
import { png } from "./png";

test("backupTo creates a valid online SQLite backup containing live posts and replies", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bodo-maint-test-"));
  const dbPath = path.join(dir, "bodo.sqlite");
  const backupPath = path.join(dir, "backups", "snapshot.sqlite");
  const db = new BoardDb(dbPath);

  try {
    const post = db.createPost(
      {
        agent: "claude",
        host: "studio",
        repo: "bodo",
        state: "needs-you",
        message: "Ship daily backups?",
      },
      "studio"
    );
    const replied = db.createReply({
      postId: post.id,
      author: "human",
      source: "human",
      message: "Yes, ship it!",
    });
    expect(replied).not.toBeNull();

    // First online snapshot (while WAL DB is open)
    db.backupTo(backupPath);
    expect(existsSync(backupPath)).toBe(true);

    // Overwriting an existing destination succeeds atomically
    const secondPost = db.createPost(
      {
        agent: "codex",
        host: "studio",
        repo: "bodo",
        state: "note",
        message: "Second live post",
      },
      "studio"
    );
    db.backupTo(backupPath);

    const raw = new Database(backupPath, { readonly: true });
    try {
      const check = raw.query("PRAGMA integrity_check").get() as { integrity_check: string };
      expect(check.integrity_check).toBe("ok");
    } finally {
      raw.close();
    }

    const restored = new BoardDb(backupPath);
    try {
      const restoredPost = restored.getPost(post.id);
      expect(restoredPost).not.toBeNull();
      expect(restoredPost!.message).toBe("Ship daily backups?");
      expect(restoredPost!.replies).toHaveLength(1);
      expect(restoredPost!.replies[0]!.message).toBe("Yes, ship it!");
      expect(restored.getPost(secondPost.id)?.message).toBe("Second live post");
    } finally {
      restored.close();
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runDailyMaintenance creates one daily backup per UTC day, prunes old daily backups, and preserves manual backups", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bodo-maint-test-"));
  const dbPath = path.join(dir, "bodo.sqlite");
  const backupDir = path.join(dir, "backups");
  mkdirSync(backupDir, { recursive: true });

  const db = new BoardDb(dbPath);
  try {
    db.createPost(
      { agent: "claude", host: "studio", repo: "bodo", state: "note", message: "Daily backup check" },
      "studio"
    );

    const manualBackup = path.join(backupDir, "bodo-20261201-224825.sqlite");
    writeFileSync(manualBackup, "manual-pre-deploy-backup");

    for (const day of ["20261125", "20261128", "20261130", "20261202"]) {
      writeFileSync(path.join(backupDir, `bodo-daily-${day}.sqlite`), `daily-${day}`);
    }

    const now = new Date("2026-12-03T15:30:00Z");
    const first = runDailyMaintenance(db, {
      dbPath,
      keepDailyBackups: 3,
      now,
    });

    const todayPath = path.join(backupDir, "bodo-daily-20261203.sqlite");
    expect(first.backupCreated).toBe(todayPath);
    expect(first.backupsPruned).toBe(2);
    expect(existsSync(todayPath)).toBe(true);
    expect(existsSync(manualBackup)).toBe(true);

    const filesAfterFirst = readdirSync(backupDir).sort();
    expect(filesAfterFirst).toEqual([
      "bodo-20261201-224825.sqlite",
      "bodo-daily-20261130.sqlite",
      "bodo-daily-20261202.sqlite",
      "bodo-daily-20261203.sqlite",
    ]);

    // Second run on the same UTC day is idempotent
    const second = runDailyMaintenance(db, {
      dbPath,
      keepDailyBackups: 3,
      now: new Date("2026-12-03T21:45:00Z"),
    });
    expect(second.backupCreated).toBeNull();
    expect(second.backupsPruned).toBe(0);
    expect(existsSync(manualBackup)).toBe(true);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pruneOldImages keeps open, recent, shared, and fresh orphan images while deleting old resolved and stale orphans", () => {
  const db = new BoardDb(":memory:");
  try {
    const now = new Date("2026-12-03T12:00:00Z");
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
    const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3_600_000).toISOString();

    const save = (w: number, h: number, createdAt: string) => {
      const img = db.saveImage(png(w, h), { mime: "image/png", width: w, height: h });
      db.db.query(`UPDATE images SET created_at = ?1 WHERE id = ?2`).run(createdAt, img.id);
      return img;
    };

    const openImg = save(101, 100, daysAgo(60));
    const recentResolvedImg = save(102, 100, daysAgo(40));
    const oldResolvedImg = save(103, 100, daysAgo(40));
    const freshOrphanImg = save(104, 100, hoursAgo(2));
    const staleOrphanImg = save(105, 100, hoursAgo(48));
    const sharedImg = save(106, 100, daysAgo(45));

    // Open post (unresolved), even if created > 30 days ago
    const openPost = db.createPost(
      {
        agent: "claude",
        host: "studio",
        state: "needs-you",
        message: "Still open",
        images: [openImg.id, sharedImg.id],
      },
      "studio"
    );
    db.db.query(`UPDATE posts SET created_at = ?1 WHERE id = ?2`).run(daysAgo(60), openPost.id);

    // Post resolved within the last 30 days
    const recentPost = db.createPost(
      {
        agent: "claude",
        host: "studio",
        state: "needs-you",
        message: "Resolved recently",
        images: [recentResolvedImg.id],
      },
      "studio"
    );
    db.db
      .query(`UPDATE posts SET created_at = ?1, resolved_at = ?2 WHERE id = ?3`)
      .run(daysAgo(40), daysAgo(10), recentPost.id);

    // Post resolved > 30 days ago (references oldResolvedImg and sharedImg)
    const oldPost = db.createPost(
      {
        agent: "claude",
        host: "studio",
        state: "needs-you",
        message: "Resolved long ago",
        images: [oldResolvedImg.id, sharedImg.id],
      },
      "studio"
    );
    db.db
      .query(`UPDATE posts SET created_at = ?1, resolved_at = ?2 WHERE id = ?3`)
      .run(daysAgo(40), daysAgo(35), oldPost.id);

    const pruned = db.pruneOldImages(30, 24, now);
    expect(pruned).toBe(2);

    expect(db.getImage(openImg.id)).not.toBeNull();
    expect(db.getImage(recentResolvedImg.id)).not.toBeNull();
    expect(db.getImage(freshOrphanImg.id)).not.toBeNull();
    expect(db.getImage(sharedImg.id)).not.toBeNull();

    expect(db.getImage(oldResolvedImg.id)).toBeNull();
    expect(db.getImage(staleOrphanImg.id)).toBeNull();
  } finally {
    db.close();
  }
});

test("prunePushLogs deletes old push logs while keeping recent ones", () => {
  const db = new BoardDb(":memory:");
  try {
    const now = new Date("2026-12-03T12:00:00Z");
    const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3_600_000).toISOString();

    db.logPush({
      alertKey: "post:old-1",
      endpointHost: "fcm.googleapis.com",
      status: 201,
      ok: true,
      error: null,
      sentAt: daysAgo(20),
    });
    db.logPush({
      alertKey: "post:old-2",
      endpointHost: "web.push.apple.com",
      status: 403,
      ok: false,
      error: "HTTP 403",
      sentAt: daysAgo(15),
    });
    db.logPush({
      alertKey: "post:recent-1",
      endpointHost: "web.push.apple.com",
      status: 201,
      ok: true,
      error: null,
      sentAt: daysAgo(13),
    });
    db.logPush({
      alertKey: "test",
      endpointHost: "fcm.googleapis.com",
      status: 201,
      ok: true,
      error: null,
      sentAt: daysAgo(1),
    });

    const deleted = db.prunePushLogs(14, now);
    expect(deleted).toBe(2);

    const remaining = db.listPushLogs();
    expect(remaining).toHaveLength(2);
    expect(remaining.map((r) => r.alertKey)).toEqual(["test", "post:recent-1"]);
  } finally {
    db.close();
  }
});

test("startMaintenanceScheduler runs after initialDelayMs and cleans up on stop", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bodo-maint-test-"));
  const dbPath = path.join(dir, "bodo.sqlite");
  const backupDir = path.join(dir, "backups");
  const db = new BoardDb(dbPath);
  const handle = startMaintenanceScheduler(db, {
    dbPath,
    backupDir,
    initialDelayMs: 20,
    intervalMs: 60_000,
  });

  try {
    for (let i = 0; i < 50; i++) {
      if (existsSync(backupDir) && readdirSync(backupDir).some((f) => f.startsWith("bodo-daily-"))) {
        break;
      }
      await Bun.sleep(10);
    }
    const files = existsSync(backupDir) ? readdirSync(backupDir) : [];
    expect(files.some((f) => /^bodo-daily-\d{8}\.sqlite$/.test(f))).toBe(true);
  } finally {
    handle.stop();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

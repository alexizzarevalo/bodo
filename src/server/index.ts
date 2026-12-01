import { existsSync } from "node:fs";
import path from "node:path";
import { handleApiRequest } from "./api";
import { BoardDb } from "./db";
import { BoardHub } from "./hub";
import { handleMcpRequest, renderLlmsTxt } from "./mcp";

export interface StartServerOptions {
  port?: number;
  hostname?: string;
  dbPath?: string;
  hubHost: string;
  boardUrl?: string;
  notifyMacos?: boolean;
}

export interface RunningBoardServer {
  server: ReturnType<typeof Bun.serve>;
  hub: BoardHub;
  db: BoardDb;
  stop: () => void;
}

const WEB_DIR = path.resolve(import.meta.dir, "..", "..", "dist", "web");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
  headers.set("access-control-allow-headers", "content-type, accept, mcp-session-id");
  headers.set("access-control-expose-headers", "mcp-session-id");
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export function startBoardServer(opts: StartServerOptions): RunningBoardServer {
  const port = opts.port ?? 3333;
  const hostname = opts.hostname ?? "0.0.0.0";
  const db = new BoardDb(opts.dbPath);
  const boardUrl = opts.boardUrl || `http://127.0.0.1:${port}`;

  const hub = new BoardHub(db, {
    hubHost: opts.hubHost,
    boardUrl,
    notifyMacos: opts.notifyMacos,
  });

  const server = Bun.serve({
    port,
    hostname,
    idleTimeout: 120,
    async fetch(req) {
      if (req.method === "OPTIONS") {
        return withCors(new Response(null, { status: 204 }));
      }

      const url = new URL(req.url);

      if (url.pathname === "/mcp") {
        return withCors(await handleMcpRequest(req, hub));
      }

      if (url.pathname === "/llms.txt" || url.pathname === "/instructions") {
        return withCors(
          new Response(renderLlmsTxt(hub), {
            headers: { "content-type": "text/plain; charset=utf-8" },
          })
        );
      }

      if (url.pathname.startsWith("/api/")) {
        const apiRes = await handleApiRequest(req, url, hub);
        if (apiRes) return withCors(apiRes);
        return withCors(
          new Response(JSON.stringify({ error: "Not found" }), {
            status: 404,
            headers: { "content-type": "application/json" },
          })
        );
      }

      // Serve bundled web UI
      const reqPath = url.pathname === "/" ? "/index.html" : url.pathname;
      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
      const candidate = path.join(WEB_DIR, safePath);
      const filePath = existsSync(candidate) ? candidate : path.join(WEB_DIR, "index.html");

      if (!existsSync(filePath)) {
        return new Response(
          "Web UI not built yet. Run `bun run build:web`.\n",
          { status: 503, headers: { "content-type": "text/plain" } }
        );
      }

      const ext = path.extname(filePath);
      return new Response(Bun.file(filePath), {
        headers: {
          "content-type": MIME[ext] || "application/octet-stream",
          "cache-control": ext === ".html" ? "no-cache" : "public, max-age=300",
        },
      });
    },
  });

  return {
    server,
    hub,
    db,
    stop: () => {
      server.stop(true);
      db.close();
    },
  };
}

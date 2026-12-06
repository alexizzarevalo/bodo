// Caches static app shell for instant PWA launch and handles Web Push notifications.
// Never caches /api/*, /mcp, or SSE streams.
const SHELL_CACHE = "bodo-shell-v1";
const SHELL_PATHS = new Set([
  "/",
  "/index.html",
  "/styles.css",
  "/main.js",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/icon.svg",
  "/apple-touch-icon.png",
  "/favicon.svg",
  "/favicon.ico",
]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(["/", "/styles.css", "/main.js", "/manifest.json"]).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!SHELL_PATHS.has(url.pathname)) return;

  const cacheKey = url.pathname === "/index.html" ? "/" : url.pathname;
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(cacheKey);
      const network = fetch(req)
        .then((res) => {
          if (res.ok && res.type === "basic") {
            cache.put(cacheKey, res.clone()).catch(() => {});
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      const fresh = await network;
      return fresh || new Response("Offline", { status: 503 });
    })
  );
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {}
  event.waitUntil(
    self.registration.showNotification(message.title || "Bodo", {
      body: message.body || "",
      tag: message.item || "bodo",
      icon: "/icon-192.png",
      data: { item: message.item || null },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { item } = event.notification.data || {};
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (!open) return self.clients.openWindow(item ? `/?item=${encodeURIComponent(item)}` : "/");
      if (item) open.postMessage({ type: "open-item", item });
      return open.focus();
    })()
  );
});

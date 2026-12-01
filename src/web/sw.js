// Shows alerts while Bodo is closed, and opens the one you tap. It caches nothing.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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

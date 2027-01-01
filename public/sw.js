// Keeps the app itself on the phone so it opens with no signal. Church data is
// never cached here: it lives in IndexedDB and is cleared on sign-out.
const CACHE = "docket-v4";
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request("/", { cache: "reload" }))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("message", (e) => {
  if (e.data?.type === "keep") e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.urls.map(async (u) => { if (!(await c.match(u))) await c.add(u).catch(() => {}); }))));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // Newest version when there is signal; the kept one after 4 seconds of trying.
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const net = fetch(e.request).then((r) => { if (r.ok && url.pathname === "/") cache.put("/", r.clone()); return r; });
      const kept = await cache.match("/");
      if (!kept) return net;
      return Promise.race([net, new Promise((_, no) => setTimeout(no, 4000))]).catch(() => kept);
    })());
  } else if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|woff2)$/.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })));
  }
});
// Alerts from the church. Nothing in them is kept here.
self.addEventListener("push", (e) => e.waitUntil((async () => {
  const n = e.data?.json() ?? {};
  const open = (await clients.matchAll({ type: "window" })).filter((c) => c.visibilityState === "visible");
  for (const c of open) c.postMessage({ type: "notice" });
  // The app shows it itself when it is open. Safari takes alerts away from an app that stays quiet, so there it always rings.
  if (open.length && /Chrome|Firefox/.test(navigator.userAgent)) return;
  const actions = [n.act && { action: "open", title: n.act }, n.later && { action: "later", title: `Remind me at ${n.later}` }].filter(Boolean);
  await self.registration.showNotification(n.title || "Docket", { body: n.body, tag: n.tag, renotify: Boolean(n.tag), icon: "/icon-192.png", badge: "/badge.png", data: { id: n.id, link: n.link }, actions });
})()));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { id, link } = e.notification.data ?? {};
  if (e.action === "later") return e.waitUntil(fetch("/api/v1/notifications/later", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).then((r) => { if (!r.ok) throw 0; }).catch(() => self.registration.showNotification("Could not set that reminder", { body: "Open Docket to send your report.", icon: "/icon-192.png", badge: "/badge.png", data: { link } })));
  e.waitUntil((async () => {
    const [c] = await clients.matchAll({ type: "window" });
    if (!c) return void (await clients.openWindow(`/#/${link || "notices"}`));
    c.postMessage({ type: "go", link: link || "notices" });
    await c.focus().catch(() => {});
  })());
});

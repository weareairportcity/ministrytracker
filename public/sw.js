// Keeps the app itself on the phone so it opens with no signal. Church data is
// never cached here: it lives in IndexedDB and is cleared on sign-out.
const CACHE = "docket-v3";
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

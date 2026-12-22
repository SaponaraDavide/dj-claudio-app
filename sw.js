// Keeps the app itself on the device, so it opens without Internet. Songs are elsewhere (IndexedDB).
const CACHE = "dj-claudio-2";
const FILES = ["./", "app.css", "app.js", "ball.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("dj-claudio-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return;
  // Newest version when online, saved one without Internet or when it is too slow.
  event.respondWith(fetch(event.request, { signal: AbortSignal.timeout(4000) }).then(reply => {
    if (reply.ok) { const copy = reply.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy))); }
    return reply;
  }).catch(() => caches.match(event.request, { ignoreSearch: true }).then(saved => saved ?? Response.error())));
});

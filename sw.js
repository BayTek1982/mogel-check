/* Zuerst Internet, ohne Internet die gespeicherte Fassung. Alle eigenen Dateien werden beim ersten Besuch abgelegt. */
const CACHE = "mogel-v5";
const DATEIEN = ["./", "stil.css", "logik.js", "app.js", "kompass-start.js", "kompass-farben.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "fonts/jetbrains-mono-bold.woff2", "vendor/html5-qrcode.min.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(DATEIEN.map(d => new Request(d, {cache: "reload"})))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("mogel-v") && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request;
  if(r.method !== "GET" || new URL(r.url).origin !== location.origin || r.headers.has("range")) return;
  e.respondWith((r.mode === "navigate" ? fetch(r) : fetch(r, {cache: "no-cache"})).then(a => {
    if(a.ok && a.status === 200){ const c = a.clone(); caches.open(CACHE).then(x => x.put(r, c)).catch(() => {}); }
    return a;
  }).catch(() => caches.match(r, {ignoreSearch: true}).then(a => a || (r.mode === "navigate" ? caches.match("./") : undefined)).then(a => a || Response.error())));
});

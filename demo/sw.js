/* Treino · Демо v1 — офлайн для разговорника и экрана. Перевод (сеть) не кэшируется. */
const C = "treino-demo-v2-2026-12-11";
const FILES = ["./", "./index.html", "./lite/", "./lite/index.html", "./phrases.json", "./ui.pt.json", "./ui.en.json", "./ui.ru.json", "./ui.es.json", "./ui.de.json"];
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("treino-demo-") && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // сеть первой (свежий текст), без сети — из кэша
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

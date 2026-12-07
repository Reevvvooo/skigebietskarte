// Minimaler Service Worker: macht die Seite als App installierbar und hält die
// Oberfläche bei schlechtem Netz verfügbar. Karten, Wetter, Routing und
// Ortssuche (andere Server) werden nie abgefangen und bleiben immer live.
const CACHE = "skikarte-v3";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    // no-cache: immer beim Server nachfragen, damit neue Versionen sofort ankommen
    const res = await fetch(request, { cache: "no-cache" });
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Update-Prüfung: immer direkt fragen, nicht zwischenspeichern (jede Abfrage hat eine eigene URL)
  if (url.pathname.endsWith("/version.json")) return;
  // Gebündelte Dateien haben einen Hash im Namen und ändern sich nie
  if (url.pathname.includes("/assets/")) event.respondWith(cacheFirst(req));
  else event.respondWith(networkFirst(req));
});

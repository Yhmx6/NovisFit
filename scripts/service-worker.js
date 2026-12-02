/* The build replaces both tokens with the immutable release manifest. */
const CACHE = __FIRSTSET_CACHE__;
const FILES = __FIRSTSET_FILES__;
const assets = new Set(FILES);

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(FILES);
      // A refresh can load the new release even if another tab still has the old UI open.
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // An open tab may still load its previous release’s lazy OCR or PDF module.
      const previous = keys.filter(key=>key.startsWith("firstset-offline-")&&key!==CACHE);
      await Promise.all(previous.slice(0,-1).map(key=>caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data !== "check-offline") return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const hits = await Promise.all(
        FILES.map((url) => cache.match(url, { ignoreVary: true })),
      );
      event.ports[0]?.postMessage(hits.every(Boolean) ? "ready" : "missing");
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const key = request.mode === "navigate" ? "/index.html" : url.pathname;
  if (!assets.has(key)) {
    if (key.startsWith("/assets/")) event.respondWith((async()=>{
      const names=(await caches.keys()).filter(k=>k.startsWith("firstset-offline-")).reverse();
      for(const name of names){const previous=await (await caches.open(name)).match(key,{ignoreVary:true});if(previous)return previous;}
      return fetch(request);
    })());
    return;
  }
  event.respondWith(
    (async () => {
      if(request.mode==="navigate") {
        try{const page=await fetch(request,{cache:"no-cache"});if(page.ok)return page;}catch{/* fall back to the installed version */}
      }
      const cache = await caches.open(CACHE);
      // The build manifest contains only public, same-origin, immutable files.
      // Cross-origin module mode can send a different Origin header than precaching.
      const hit = await cache.match(key, { ignoreVary: true });
      return hit || fetch(request);
    })(),
  );
});

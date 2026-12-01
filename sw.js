// A3Z Finance â€“ Faza 3.4.3: konzistentan offline app shell
const CACHE_NAME = "a3z-finance-faza3-offline-v14";
const CACHE_PREFIX = "a3z-finance-";
const APP_SHELL = [
  "./", "./index.html", "./manifest.json", "./css/style.css",
  "./js/main.js", "./js/cloud-auth.js", "./js/projects.js",
  "./js/ui-home.js", "./js/ui.js", "./js/calc.js", "./js/months.js",
  "./js/storage.js", "./js/date-fields.js", "./js/periodFinance.js", "./js/utils.js",
  "./js/formHelpers.js", "./js/expenseCategories.js",
  "./js/merge-engine.mjs", "./vendor/xlsx.bundle.js",
  "./js/backup.js", "./js/transactions.js", "./js/importExport.js",
  "./icons/logo-192.png", "./icons/logo-512.png", "./images/logo.png"
];
const SHELL_URLS = new Set(APP_SHELL.map(path => new URL(path, self.registration.scope).href));
const INDEX_URL = new URL("./index.html", self.registration.scope).href;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    // Never delete a cache that existed before this install attempt.
    // It may still be serving the currently active offline application.
    const cacheAlreadyExisted = (await caches.keys()).includes(CACHE_NAME);
    const cache = await caches.open(CACHE_NAME);
    try {
      await cache.addAll(APP_SHELL);
    } catch (error) {
      if (!cacheAlreadyExisted) await caches.delete(CACHE_NAME);
      throw error;
    }
  })());
  // Bez skipWaiting(): otvorena aplikacija ostaje na istoj verziji.
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
  })());
  // Bez clients.claim(): veÄ‡ otvorene stranice ne mijenjaju kontroler usred rada.
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(INDEX_URL);
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch {
        return new Response("Aplikacija nije dostupna offline.", {
          status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  if (!SHELL_URLS.has(url.href)) return; // Ostali zahtjevi nisu dio offline paketa.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return new Response("Resurs nije dostupan offline.", {
        status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
  })());
});

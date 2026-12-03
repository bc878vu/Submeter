/* Sub-Meter Electricity Billing — service worker.
   App-shell cache ONLY. Safe by design:
   - Supabase API traffic (*.supabase.co) and CDN scripts are NEVER
     intercepted — those requests pass straight to the network.
   - config.js is NETWORK-FIRST: it changes when the Supabase URL/anon
     key are wired in, so a fresh copy must always win over the cache.
   - Page navigations are network-first with a cache fallback, so a new
     deploy reaches the user as soon as they are online.
   - Other same-origin shell files use stale-while-revalidate.
   Bump CACHE_VERSION on every shell change so old caches are dropped. */
var CACHE_VERSION = "submeter-v1";
var SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/app.js",
  "/export-utils.js",
  "/config.js",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-512-maskable.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return Promise.all(SHELL.map(function (url) {
        return cache.add(url).catch(function () { /* one missing file must not break install */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_VERSION; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return; // POST/PUT/DELETE pass through untouched
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase + CDNs: never intercept

  // config.js — network-first, cache only as an offline fallback.
  if (url.pathname === "/config.js") {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_VERSION).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () { return caches.match(req); })
    );
    return;
  }

  // Navigations — network-first so new deploys land immediately when online.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_VERSION).then(function (c) { c.put("/index.html", copy); });
        return res;
      }).catch(function () { return caches.match("/index.html"); })
    );
    return;
  }

  // Same-origin shell assets — stale-while-revalidate.
  event.respondWith(
    caches.match(req).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_VERSION).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});

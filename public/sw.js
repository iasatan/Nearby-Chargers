const CACHE = "nearby-chargers-shell-v3";
const SHELL = ["./", "index.html", "calculator.html", "calculator.js", "styles.css", "nearby-chargers.css", "app-config.js", "nearby-chargers-core.js",
    "nearby-chargers.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
    event.waitUntil(caches.keys()
        .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
        .then(() => self.clients.claim()));
});

// Network first for same-origin shell files so updates apply; fall back to cache offline.
// Catalogue API, maps tiles and other cross-origin requests are left to the browser.
self.addEventListener("fetch", event => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/chargers/")) return;
    event.respondWith(fetch(request).then(response => {
        if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
    }).catch(() => caches.match(request).then(hit => hit || (request.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});

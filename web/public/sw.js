// Minimal, conservative service worker — enables PWA install + an offline
// fallback without interfering with Next.js RSC/navigation.
const CACHE = "salapi-v4";
const ASSETS = ["/icon.svg", "/icon-maskable.svg", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS).catch(() => {})));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  // The public install metadata changes with the app's claims and icon list.
  // Refresh it from the network instead of keeping an older cached description.
  // Only the exact, same-origin manifest can enter this public cache path.
  const url = new URL(request.url);
  if (
    url.origin === self.location.origin &&
    url.pathname === "/manifest.webmanifest" &&
    !url.search
  ) {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then(async (response) => {
          if (response.ok) {
            try {
              const cache = await caches.open(CACHE);
              await cache.put(request, response.clone());
            } catch {
              // A cache/storage failure must not hide fresh public metadata.
            }
          }
          return response;
        })
        .catch(async (error) => {
          const cached = await caches.match(request);
          if (cached) return cached;
          throw error;
        })
    );
    return;
  }

  // Only handle top-level navigations: network-first, offline fallback.
  if (request.mode === "navigate") {
    const { pathname } = new URL(request.url);

    // OAuth must reach the server so callback errors are not hidden behind
    // the generic offline page.
    if (pathname.startsWith("/auth/") || pathname === "/signin") return;

    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            "<!doctype html><html lang='en'><meta charset=utf-8><title>Salapi — offline</title>" +
              "<meta name=viewport content='width=device-width,initial-scale=1,viewport-fit=cover'>" +
              "<style>*{box-sizing:border-box}body{display:grid;min-height:100svh;margin:0;padding:24px;place-items:center;background:#f7f7f7;color:#171717;font:16px/1.5 system-ui,sans-serif}" +
              "main{width:min(100%,28rem);padding:32px;border:1px solid #ebebeb;border-radius:24px;background:white;text-align:center}" +
              "h1{margin:0 0 8px;font-size:24px;line-height:1.25}p{margin:0 0 20px;color:#5c5c5c}a{display:inline-flex;min-height:44px;align-items:center;justify-content:center;padding:0 20px;border-radius:999px;background:#335cff;color:white;font-weight:600;text-decoration:none}</style>" +
              "<body><main><h1>You're offline</h1><p>Reconnect to use Salapi.</p><a href='/app'>Try again</a></main>",
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          )
      )
    );
    return;
  }

  // Static icons: cache-first.
  if (ASSETS.some((a) => request.url.endsWith(a))) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request))
    );
  }
});

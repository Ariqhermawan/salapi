// Minimal, conservative service worker — enables PWA install + an offline
// fallback without interfering with Next.js RSC/navigation.
const CACHE = "salapi-v8";
// The offline screen's drawing is cached too, in its Light and Dark files: it is needed exactly when the network is not there.
const ASSETS = ["/icon.svg", "/icon-maskable.svg", "/manifest.webmanifest", "/illustrations/empty-offline.webp", "/illustrations/empty-offline-dark.webp"];

// Figma 17 (source `Offline17`), for a page opened with no connection at all. The app's own offline screen covers
// a page that loses the connection later. Self-contained: no network, no account data. It follows the look chosen in
// You › Appearance, as the app does: one inline script (the same reading as THEME_BOOT_SCRIPT in lib/ui/theme.ts:
// localStorage, then the cookie, Light for anyone who never chose, Device read from the phone) sets data-theme before
// the first paint, and Dark swaps in the dark page, text, browser bar colour and drawing. This Response carries no CSP
// header, so the script runs; without it the page stays Light.
const OFFLINE_THEME_SCRIPT =
  "(function(){try{var k='salapi-theme',s=null;try{s=localStorage.getItem(k)}catch(e){}" +
  "var m=/(?:^|;\\s*)salapi-theme=([^;]*)/.exec(document.cookie),v=m?m[1].trim():null," +
  "ok=function(x){return x==='device'||x==='light'||x==='dark'},c=ok(s)?s:ok(v)?v:'light'," +
  "t=c==='device'?(self.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):c;" +
  "if(t==='dark'){document.documentElement.setAttribute('data-theme','dark');" +
  "var b=document.querySelector('meta[name=theme-color]');if(b)b.setAttribute('content','#171717')}}catch(e){}})()";
// The language chosen in the app (its salapi_locale cookie), in the words of the app's own offline screen
// (lib/i18n/app-shell.ts); English is the page as written. And as there, the page leaves by itself once the connection is back.
const OFFLINE_WORDS = {
  tl: ["Offline ka", "Kumonekta ulit para gamitin ang Salapi. Ligtas ang pera mo on-chain.", "Subukan ulit"],
  id: ["Kamu offline", "Sambungkan lagi internetmu untuk pakai Salapi. Uangmu tetap aman on-chain.", "Coba lagi"],
  vi: ["Bạn đang offline", "Kết nối mạng lại để dùng Salapi. Tiền của bạn vẫn an toàn on-chain.", "Thử lại"],
};
const OFFLINE_WORDS_SCRIPT =
  "(function(){var m=/(?:^|;\\s*)salapi_locale=(tl|id|vi)(?:;|$)/.exec(document.cookie);" +
  "if(m){document.documentElement.lang=m[1];(" + JSON.stringify(OFFLINE_WORDS) + ")[m[1]].forEach(function(t,i){" +
  "document.querySelector(['h1','p','a'][i]).textContent=t})}" +
  "addEventListener('online',function(){location.reload()})})()";
// Light and Dark each have their own <img>, and one whose file is not saved yet leaves the page (a drawing swapped in by
// CSS `content` would leave an empty frame with a broken-picture mark there).
const OFFLINE_HTML =
  "<!doctype html><html lang=en><meta charset=utf-8>" +
  "<meta name=viewport content='width=device-width,initial-scale=1,viewport-fit=cover'>" +
  "<meta name=theme-color content='#f7f7f7'><title>Salapi</title>" +
  "<script>" + OFFLINE_THEME_SCRIPT + "</script>" +
  "<style>html{color-scheme:light}html,body{height:100%;margin:0}body{display:grid;place-items:center;padding:0 24px;background:#f7f7f7;" +
  "color:#171717;font:400 16px/24px 'Outfit Variable',Outfit,ui-sans-serif,system-ui,sans-serif;text-align:center}" +
  "h1{margin:0;font-size:16px;line-height:24px;font-weight:500}p{margin:4px 0 0;color:#5c5c5c;font-size:14px;line-height:20px}" +
  "a{display:inline-flex;align-items:center;justify-content:center;min-height:52px;margin-top:16px;padding:0 24px;" +
  "border-radius:999px;background:linear-gradient(180deg,#2547d0,#4d82ff);color:#fff;font-weight:500;text-decoration:none}" +
  "a:active{scale:.96}" +
  "html[data-theme=dark]{color-scheme:dark}html[data-theme=dark] body{background:#171717;color:#fff}" +
  "html[data-theme=dark] p{color:#a3a3a3}" +
  "img{display:block;margin:0 auto 16px;opacity:.32}img[src*=dark],html[data-theme=dark] img{display:none}" +
  "html[data-theme=dark] img[src*=dark]{display:block}</style>" +
  "<main><img src='/illustrations/empty-offline.webp' width=240 height=240 alt='' onerror='this.remove()'>" +
  "<img src='/illustrations/empty-offline-dark.webp' width=240 height=240 alt='' onerror='this.remove()'>" +
  "<h1>You're offline</h1><p>Reconnect to use Salapi. Your money is safe on-chain.</p>" +
  "<a href=''>Try again</a></main><script>" + OFFLINE_WORDS_SCRIPT + "</script></html>";

const offlinePage = () => new Response(OFFLINE_HTML, {
  headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
});
// With signal but no working data (a finished data package) a page request neither answers nor fails. After this long
// without an answer the offline page comes, with its Try again. Only the wait for the answer counts, not the page itself.
const PAGE_WAIT_MS = 15_000;

// Each file is saved on its own: cache.addAll keeps nothing when one file fails, so one lost answer used to cost every
// picture, for good. A file that does not arrive keeps the copy of the version before (activate deletes that cache
// next), marked, so that the next call tries for the current file again; with no copy either it stays missing until then.
// Never rejects: that would hold back the update.
const FORMER = "x-salapi-former";
const saveMissing = async () => {
  try {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(ASSETS.map(async (path) => {
      const kept = await cache.match(path);
      if (kept && !kept.headers.has(FORMER)) return;
      try {
        // Checked with the server: the browser may hold yesterday's drawing for a day, and what is saved here stays.
        await cache.add(new Request(path, { cache: "no-cache" }));
      } catch {
        const former = !kept && await caches.match(path);
        if (!former) return;
        const headers = new Headers(former.headers);
        headers.set(FORMER, "1");
        await cache.put(path, new Response(former.body, { headers }));
      }
    }));
  } catch {
    // No storage at all: pages and pictures still come from the network, and the offline page's words are in this file.
  }
};

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(saveMissing());
});

// Sent by components/PwaRegister.tsx on each page load, once the screen has settled.
self.addEventListener("message", (e) => {
  if (e.data === "save-missing") e.waitUntil(saveMissing());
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
    if (pathname.startsWith("/auth/")) return;

    // Sign-in's own answer always comes through, however long it takes and whatever it says. Only a request that could not
    // reach the server at all gets the offline page, in place of the browser's error page.
    if (pathname === "/signin") {
      event.respondWith(fetch(request).catch(offlinePage));
      return;
    }

    let wait;
    event.respondWith(
      Promise.race([
        fetch(request),
        new Promise((_, giveUp) => { wait = setTimeout(giveUp, PAGE_WAIT_MS); }),
      ]).catch(offlinePage).finally(() => clearTimeout(wait))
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

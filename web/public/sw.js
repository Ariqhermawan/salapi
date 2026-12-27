// Minimal, conservative service worker — enables PWA install + an offline
// fallback without interfering with Next.js RSC/navigation.
const CACHE = "salapi-v9";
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
// The request is let go then: the browser holds the next one for the same address behind one that is still open, so Try
// again met 15 more seconds of silence from a server that was well again.
const PAGE_WAIT_MS = 15_000;
const openPage = (request) => {
  const stop = new AbortController();
  const wait = setTimeout(() => stop.abort(), PAGE_WAIT_MS);
  return fetch(request, { signal: stop.signal }).catch(offlinePage).finally(() => clearTimeout(wait));
};

// Cold start of the app on an Android phone (owner, 27 Dec 2026: about 3 s of a still logo before Home). /app is answered
// at once with this page, which needs no network, while the real one is on its way; it then opens /app again and gets that
// one answer. Its logo is the one Android's start screen shows (icon-maskable.svg cut round, 240 px, in the middle), so
// nothing jumps: the boat rocks in its disc, which a turn leaves as it is, and rings run out over the water. No words.
// lib/ui/cold-start.ts reads `salapi-boot`, and globals.css draws the same logo, so Home fades in from where this page was.
const BOOT_LOGO = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='29 29 454 454'%3E%3Ccircle cx='256' cy='256' r='227' fill='%231d4ed8'/%3E%3Cg transform='translate(138.25 138.25) scale(3.68)' fill='none' stroke='%23ffffff' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M 6 46 Q 32 60 58 46' stroke-width='5'/%3E%3Cpath d='M 41 18 A 10 10 0 1 0 32 27 A 10 10 0 1 1 23 36' stroke-width='7'/%3E%3C/g%3E%3C/svg%3E";
// The first two frames are the still logo; the motion starts as the page leaves. 100 ms: a hidden page draws no frames.
// Still here after 20 s, later than any answer can come (the worker was stopped, or something broke): the page asks again.
const BOOT_SCRIPT =
  "(function(){setTimeout(function(){location.reload()},20000);var left=0,go=function(){if(left++)return;try{sessionStorage.setItem('salapi-boot',Date.now())}catch(e){}" +
  "document.documentElement.setAttribute('data-go','');location.replace(location.pathname)};" +
  "requestAnimationFrame(function(){requestAnimationFrame(go)});setTimeout(go,100)})()";
// The head up to the styles (theme script, browser bar colour) is the offline page's.
const BOOT_HTML =
  OFFLINE_HTML.slice(0, OFFLINE_HTML.indexOf("<style>")) +
  "<style>html{color-scheme:light;background:#f7f7f7}html[data-theme=dark]{color-scheme:dark;background:#171717}" +
  "body{margin:0;overflow:hidden}main,main::before,main::after,img{position:fixed;inset:0;width:240px;height:240px;margin:auto}img{z-index:1}" +
  "main::before,main::after{border-radius:50%;background:#1d4ed8;opacity:0;content:''}" +
  "html[data-theme=dark] main::before,html[data-theme=dark] main::after{background:#4d82ff}" +
  "@media (prefers-reduced-motion:no-preference){[data-go] img{animation:rock 3600ms infinite}" +
  "[data-go] main::before,[data-go] main::after{animation:ring 3600ms cubic-bezier(.22,.61,.36,1) infinite}" +
  "[data-go] main::after{animation-delay:1800ms}}" +
  "@keyframes rock{0%{animation-timing-function:cubic-bezier(.61,1,.88,1)}25%{transform:rotate(-5deg);animation-timing-function:cubic-bezier(.37,0,.63,1)}" +
  "75%{transform:rotate(5deg);animation-timing-function:cubic-bezier(.12,0,.39,0)}}" +
  "@keyframes ring{0%{transform:scale(1);opacity:.22}70%,100%{transform:scale(1.5);opacity:0}}</style>" +
  `<main><img src="${BOOT_LOGO}" alt=Salapi></main><script>` + BOOT_SCRIPT + "</script></html>";

// The answer a boot page is waiting for: handed over once, to that boot page alone, and never kept longer than this.
const HELD_MS = 20_000;
let held = null;

// Only when it is certain. Not a link (the page would lose where the visit came from), a reload, Back, a frame, or a
// window of ours on screen, which the boot page is too: it never gets a second one. A worker can not see whether the app
// is installed, so a typed address in a phone's browser counts as well; a computer does not.
// ponytail: Android only, nobody has tried it on an iPhone. Add iPhone here once someone has.
const isColdStart = async ({ request, resultingClientId }) => {
  if (!resultingClientId || request.destination !== "document" || request.cache !== "default") return false;
  if (request.referrer && !request.referrer.startsWith("android-app:")) return false;
  if (!/Android/.test(self.navigator.userAgent)) return false;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return !held && windows.every((each) => each.visibilityState !== "visible");
};

const openApp = async (event) => {
  const { request } = event, boot = held;
  if (boot && request.referrer === request.url && Date.now() < boot.until) {
    // Newer browsers name the page a navigation replaces: it must be this boot page. Older ones: it is still open.
    const from = await self.clients.get(event.clientId || boot.id);
    if (from?.id === boot.id && held === boot) {
      held = null;
      return boot.answer;
    }
  }
  const answer = openPage(request);
  // A page that is here before this is known needs no boot page.
  if (!await Promise.race([isColdStart(event).catch(() => false), answer.then(() => false)])) return answer;
  const mine = held = { answer, id: event.resultingClientId, until: Date.now() + HELD_MS };
  setTimeout(() => { if (held === mine) held = null; }, HELD_MS);
  event.waitUntil(answer);
  // The same opener policy as the app's pages (proxy.ts), so the next page opens in the same process.
  return new Response(BOOT_HTML, { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  } });
};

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

    // Whatever goes wrong with a cold start, the page opens as every other one does.
    event.respondWith(request.url === self.location.origin + "/app"
      ? openApp(event).catch(() => openPage(request)) : openPage(request));
    return;
  }

  // Static icons: cache-first.
  if (ASSETS.some((a) => request.url.endsWith(a))) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request))
    );
  }
});

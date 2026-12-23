(() => {
  const root = document.documentElement;
  const appPage = root.dataset.lp === "app";
  const frame = document.querySelector("iframe.live-app");
  const veil = document.getElementById("lp-veil");
  const languageKey = "salapi-lp-language";
  const localeKey = "salapi_locale";
  const veilKey = "salapi-lp-veil";
  const statsRow = document.querySelector(".lp-stats");
  let stats = null;
  const languages = ["en", "id", "tl"];
  // The app's languages: Vietnamese has no landing copy, so it reads English here and stays Vietnamese in the app.
  const appLanguages = [...languages, "vi"];
  const copy = {
    en: {
      heroTitle: "Salapi · Community giving, traced on-chain", appTitle: "Salapi · Try the App", by: "by Catatu", awardBefore: "", awardAfter: "Manila 2026 Finalist",
      awardShortBefore: "", awardShortAfter: "2026 Finalist", instaBefore: "", instaAfter: "Instawards $10K Winner", instaShortAfter: "Instawards $10K",
      instaLink: "Stellar Instawards $10K Winner, opens x.com in a new tab",
      awardLink: "AIBC Manila 2026 Finalist, opens aibc.world in a new tab", poweredBy: "Powered by", docs: "Docs",
      headDim1: "Community", headRest1: "giving,", headDim2: "traced", headRest2: "on-chain.",
      lead1: "Fund local causes and see every donation on the Stellar ledger.", lead2: "Send USDC to friends with just an @username.",
      linksLabel: "Try Salapi", linkCauses: "Give with clarity", linkCausesNote: "Causes with proof on Stellar",
      linkSend: "Send by @username", linkSendNote: "USDC to a name, not an address",
      back: "Back to Salapi’s home page", language: "Language", loading: "Loading",
      statsLabel: "Salapi in numbers", live: "Live on Stellar Testnet", statSignups: "Sign-ups", statOrganizers: "Registered organizers", statCauses: "Causes", statRaised: "Total raised", statVolume: "Donation & send volume", statDonors: "Donors",
      organizersAfter: "organizers have registered on Testnet so far.", tabsLabel: "Pages", tabHome: "Home", tabApp: "Try the App", tabMobile: "Try with Mobile Version", tabWeb: "Try with Web Version",
    },
    id: {
      heroTitle: "Salapi · Donasi komunitas, terlacak on-chain", appTitle: "Salapi · Coba aplikasinya", by: "oleh Catatu", awardBefore: "Finalis", awardAfter: "Manila 2026",
      awardShortBefore: "Finalis", awardShortAfter: "2026", instaBefore: "Pemenang", instaAfter: "Instawards $10K", instaShortAfter: "Instawards $10K",
      instaLink: "Pemenang Stellar Instawards $10K, membuka x.com di tab baru",
      awardLink: "Finalis AIBC Manila 2026, membuka aibc.world di tab baru", poweredBy: "Didukung oleh", docs: "Docs",
      headDim1: "Donasi", headRest1: "komunitas,", headDim2: "terlacak", headRest2: "on-chain.",
      lead1: "Dukung galang dana lokal dan lihat setiap donasi di ledger Stellar.", lead2: "Kirim USDC ke teman cukup dengan @username.",
      linksLabel: "Coba Salapi", linkCauses: "Donasi transparan", linkCausesNote: "Galang dana dengan bukti di Stellar",
      linkSend: "Kirim ke @username", linkSendNote: "USDC ke nama, bukan alamat",
      back: "Kembali ke halaman utama Salapi", language: "Bahasa", loading: "Memuat",
      statsLabel: "Salapi dalam angka", live: "Live di Stellar Testnet", statSignups: "Pendaftar", statOrganizers: "Penggalang terdaftar", statCauses: "Galang dana", statRaised: "Total terkumpul", statVolume: "Volume donasi & kirim uang", statDonors: "Donatur",
      organizersAfter: "penggalang sudah terdaftar di Testnet sejauh ini.", tabsLabel: "Halaman", tabHome: "Beranda", tabApp: "Coba App", tabMobile: "Coba Versi Mobile", tabWeb: "Coba Versi Web",
    },
    tl: {
      heroTitle: "Salapi · Bayanihang tulong, nakatala on-chain", appTitle: "Salapi · Subukan ang App", by: "ng Catatu", awardBefore: "Finalist", awardAfter: "Manila 2026",
      awardShortBefore: "Finalist", awardShortAfter: "2026", instaBefore: "Nanalo ng $10K sa", instaAfter: "Instawards", instaShortAfter: "Instawards $10K",
      instaLink: "Nanalo ng $10K sa Stellar Instawards, bubuksan ang x.com sa bagong tab",
      awardLink: "Finalist AIBC Manila 2026, bubuksan ang aibc.world sa bagong tab", poweredBy: "Pinapagana ng", docs: "Docs",
      headDim1: "Bayanihang", headRest1: "tulong,", headDim2: "nakatala", headRest2: "on-chain.",
      lead1: "Tumulong sa mga lokal na layunin at makita ang bawat donasyon sa Stellar ledger.", lead2: "Magpadala ng USDC sa kaibigan gamit lang ang @username.",
      linksLabel: "Subukan ang Salapi", linkCauses: "Donasyong malinaw", linkCausesNote: "Mga layuning may patunay sa Stellar",
      linkSend: "Padala sa @username", linkSendNote: "USDC sa pangalan, hindi sa address",
      back: "Bumalik sa home page ng Salapi", language: "Wika", loading: "Naglo-load",
      statsLabel: "Salapi sa mga numero", live: "Live sa Stellar Testnet", statSignups: "Nag-sign up", statOrganizers: "Rehistradong organizer", statCauses: "Fundraiser", statRaised: "Nalikom", statVolume: "Volume: ambag, padala", statDonors: "Donor",
      organizersAfter: "organizer na ang nakarehistro sa Testnet sa ngayon.", tabsLabel: "Mga pahina", tabHome: "Home", tabApp: "Subukan", tabMobile: "Subukan sa Mobile", tabWeb: "Subukan sa Web",
    },
  };

  function language(value) { return languages.includes(value) ? value : null; }
  function browserLanguage(preferred) {
    const first = preferred?.[0] || "";
    if (/^(id|in)\b/i.test(first)) return "id";
    if (/^(fil|tl)\b/i.test(first)) return "tl";
    return /^vi\b/i.test(first) ? "vi" : "en";
  }
  function setLanguage(value, picked = false) {
    const lang = language(value) ?? "en";
    const words = copy[lang];
    root.lang = lang;
    document.title = appPage ? words.appTitle : words.heroTitle;
    document.querySelectorAll("[data-copy]").forEach((element) => {
      const key = element.dataset.copy;
      if (/Before$/.test(key)) element.textContent = words[key] ? `${words[key]} ` : "";
      else if (/After$/.test(key)) element.textContent = ` ${words[key]}`;
      else if (words[key] !== undefined) element.textContent = words[key];
    });
    document.querySelectorAll("[data-copy-aria]").forEach((element) => {
      const key = element.dataset.copyAria;
      if (words[key] !== undefined) element.setAttribute("aria-label", words[key]);
    });
    document.querySelectorAll("[data-language]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.language === lang));
    });
    renderStats();
    document.querySelector(".lp-back")?.setAttribute("aria-label", words.back);
    const veilText = veil?.querySelector(".lp-veil-text");
    if (veilText) veilText.textContent = words.loading;
    if (picked && language(value)) {
      try { localStorage.setItem(languageKey, lang); } catch {}
    }
    // The app is same-origin in the handset. Keep its language in step with the landing copy.
    try { localStorage.setItem(localeKey, value); } catch {}
    try { document.cookie = `${localeKey}=${value}; path=/; max-age=31536000; SameSite=Lax`; } catch {}
  }

  function setPageTab() {
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      if (tab.dataset.tab === root.dataset.lp) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });
  }

  // The landing's own address: "/" where production serves it at the root, "/landing" elsewhere. Its two pages and
  // the way back stay on that address (source site.ts `lpHref`), so a shared link never moves to a second URL.
  const home = location.pathname === "/" ? "/" : "/landing";
  // The ad and campaign parameters of the landing's address go on into the app, where its analytics credit the ad
  // that brought the visitor (the landing loads no analytics). Same list as CAMPAIGN_KEYS in lib/analytics.ts.
  const campaignKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
    "gclid", "gbraid", "wbraid", "fbclid", "twclid"];
  const campaign = new URLSearchParams([...new URLSearchParams(location.search)].filter(([key]) => campaignKeys.includes(key))).toString();
  const withCampaign = (path) => (campaign ? `${path}${path.includes("?") ? "&" : "?"}${campaign}` : path);
  // A phone or tablet (a touch screen) opens the app itself, full screen, at the screen the link names (owner,
  // 10 Dec 2026): the phone picture and this page's bar are for a computer. The app's own frame uses the same test
  // (app/globals.css, pointer: coarse).
  const handheld = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  // A computer (from 1024 px with a mouse or trackpad: the web version's own test, app/globals.css) opens the hero's
  // links as the web version (Farrel, 18 Dec 2026, farreledwin/salapi#24): /web keeps the choice and opens the
  // screen the link names (lib/web-view.ts WEB_VIEW_SCREENS). The phone page stays for a narrower window, and for
  // whoever is on it ("Phone version", /web?version=phone, or a shared link): its links stay in the phone. The bar's
  // app tab is "Try with Mobile Version" on a computer, beside "Try with Web Version", so it keeps the phone page (web
  // false; Farrel, 18 Dec 2026).
  const computer = window.matchMedia?.("(min-width: 1024px) and (pointer: fine)") ?? null;
  const appHref = (screen = "", web = true) => {
    const named = screen && screen !== "/app" ? screen : "";
    if (handheld) return withCampaign(named || "/app");
    if (web && computer?.matches && !appPage) return withCampaign(named ? `/web?screen=${named}` : "/web");
    return `${home}?view=app${campaign ? `&${campaign}` : ""}${named ? `#${named}` : ""}`;
  };
  document.querySelectorAll('[data-tab="hero"], .lp-back').forEach((link) => link.setAttribute("href", home));
  // The web version (app/web/route.ts) keeps the campaign too.
  document.querySelector(".lp-tab-web")?.setAttribute("href", withCampaign("/web"));
  // Each app link keeps the screen its HTML names, so its address can follow the window across 1024 px.
  document.querySelectorAll("[data-leave]").forEach((link) => {
    const target = new URL(link.getAttribute("href") || "", location.href);
    if (target.searchParams.get("view") === "app") link.dataset.screen = target.hash.slice(1);
  });
  function pointAppLinks() {
    document.querySelector('[data-tab="app"]')?.setAttribute("href", appHref("", false));
    document.querySelectorAll("[data-leave][data-screen]").forEach((link) => link.setAttribute("href", appHref(link.dataset.screen)));
  }
  pointAppLinks();
  computer?.addEventListener?.("change", pointAppLinks);

  // The phone page's screen lives after the "#" (source: the prototype's screen is in its hash): any app screen opens
  // from a shared link, and the address follows the screen the visitor moves to, so a reload stays there.
  const appScreen = /^\/(?!(?:api|_next|auth|admin|landing)(?:[/?#]|$))[A-Za-z0-9/_.~-]*$/;
  function appRouteFromHash() {
    if (!appPage || !location.hash) return "/app";
    try {
      const route = new URL(location.hash.slice(1), location.origin);
      if (route.origin === location.origin && appScreen.test(route.pathname)) return route.pathname + route.search;
    } catch {}
    return "/app";
  }
  function followFrame() {
    let path, search;
    try { path = frame.contentWindow.location.pathname; search = frame.contentWindow.location.search; } catch { return; }
    if (!appScreen.test(path)) return;
    // The campaign parameters stay in the landing's own query, never in the screen after the "#".
    const params = new URLSearchParams(search);
    campaignKeys.forEach((key) => params.delete(key));
    const rest = params.toString(); // not params.size: missing before iOS 17
    const screen = path + (rest ? `?${rest}` : "");
    const hash = screen === "/app" || screen === "/" ? "" : `#${screen}`;
    if (location.hash !== hash) history.replaceState(history.state, "", location.pathname + location.search + hash);
  }
  function watchFrame() {
    try {
      const view = frame.contentWindow;
      for (const method of ["pushState", "replaceState"]) {
        const original = view.history[method];
        view.history[method] = function (...args) { const result = original.apply(this, args); followFrame(); return result; };
      }
      view.addEventListener("popstate", followFrame);
    } catch {}
    followFrame();
  }
  let frameReady = Promise.resolve();
  if (frame && appPage && !handheld) {
    frame.addEventListener("load", watchFrame);
    // One load, at the screen the address names (the HTML carries no src, so nothing is loaded and then cancelled).
    // The veil lifts as soon as the app's own screen is drawn inside the frame (its styled shell: the scroll area with
    // the app's CSS applied), not at the frame's \`load\`, which waits for every script and image of the app (seconds
    // on a slow phone). From there the app shows its own loading: its sections shimmer until their data arrives.
    frameReady = new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      frame.addEventListener("load", finish, { once: true });
      const drawn = () => {
        try {
          const doc = frame.contentDocument;
          const main = doc && doc.location.href !== "about:blank" ? doc.getElementById("app-content") : null;
          return !!main && doc.defaultView.getComputedStyle(main).overflowY === "auto";
        } catch { return false; }
      };
      const watch = () => { if (done) return; if (drawn()) finish(); else setTimeout(watch, 50); };
      frame.src = withCampaign(appRouteFromHash());
      watch();
    });
    // A screen change the history hooks miss (the app may replace them after load) is still caught within a second.
    setInterval(() => { if (!document.hidden) followFrame(); }, 1000);
  }

  // The language chosen in the app wins: the landing used to write its own guess over it on every visit.
  const savedLanguage = (() => {
    try { return [localeKey, languageKey].map((key) => localStorage.getItem(key)).find((value) => appLanguages.includes(value)); } catch { return null; }
  })();
  setLanguage(savedLanguage ?? browserLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]));
  setPageTab();
  // A shared phone-page link on a phone or tablet goes on to the app itself; the veil stays up until it opens.
  if (appPage && handheld) { location.replace(withCampaign(appRouteFromHash())); return; }

  document.querySelectorAll("[data-language]").forEach((button) => {
    button.addEventListener("click", () => setLanguage(button.dataset.language, true));
  });
  window.addEventListener("storage", (event) => {
    if (event.key === localeKey && appLanguages.includes(event.newValue)) setLanguage(event.newValue, language(event.newValue) !== null);
  });
  window.addEventListener("hashchange", () => {
    if (frame && appPage) frame.src = withCampaign(appRouteFromHash());
  });

  // The figures are real Stellar Testnet counts (owner decision, 2026-12-02). Until they arrive the row keeps its
  // room, hidden; a figure that could not be counted is left out, and with none the row goes. Nothing stands in.
  function numberLocale() { return root.lang === "id" ? "id-ID" : root.lang === "tl" ? "en-PH" : "en-US"; }
  function xlmFigure(stroops) {
    const value = BigInt(stroops);
    const whole = value / 10000000n;
    const hundredths = (value % 10000000n) / 100000n;
    const format = new Intl.NumberFormat(numberLocale());
    if (whole >= 1000n || hundredths === 0n) return `${format.format(whole)} XLM`;
    const point = format.formatToParts(1.5).find((part) => part.type === "decimal")?.value ?? ".";
    return `${format.format(whole)}${point}${String(hundredths).padStart(2, "0")} XLM`;
  }
  // Once USDC is the default the route sends the raised figure in USDC units instead (owner decision, 2026-12-07: no
  // XLM figure after the flip): exact dollars, "$1,234" from a thousand, "$12.50" below it.
  function usdFigure(units) {
    const value = BigInt(units);
    const whole = value / 10000000n;
    const hundredths = (value % 10000000n) / 100000n;
    const format = new Intl.NumberFormat(numberLocale());
    if (whole >= 1000n || hundredths === 0n) return `$${format.format(whole)}`;
    const point = format.formatToParts(1.5).find((part) => part.type === "decimal")?.value ?? ".";
    return `$${format.format(whole)}${point}${String(hundredths).padStart(2, "0")}`;
  }
  const UNITS = /^(?:0|[1-9]\d{0,38})$/;
  // Owner decisions (10 Dec 2026): donations plus the USDC Sends between Salapi users (q1), plus what Salapi wallets
  // gave the Disaster Vault directly, each read in full on Testnet. Until all three are counted the figure is donations
  // alone, under "Total raised"; nothing is estimated.
  function volumeUnits(stats) {
    const parts = [stats.raisedUsdcUnits, stats.sentUsdcUnits, stats.vaultUsdcUnits];
    return parts.every((part) => typeof part === "string" && UNITS.test(part))
      ? parts.reduce((sum, part) => sum + BigInt(part), 0n).toString() : null;
  }
  // The same dollars as usdFigure, as a decimal string number-flow rolls: cents below $1,000, truncated, never rounded.
  function usdFlow(units) {
    const value = BigInt(units);
    const whole = value / 10000000n;
    const hundredths = (value % 10000000n) / 100000n;
    const cents = whole < 1000n && hundredths !== 0n;
    const digits = cents ? 2 : 0;
    return { text: usdFigure(units), value: cents ? `${whole}.${String(hundredths).padStart(2, "0")}` : String(whole),
      format: { minimumFractionDigits: digits, maximumFractionDigits: digits }, prefix: "$" };
  }
  function countFlow(count, format) {
    return Number.isSafeInteger(count) ? { text: format.format(count), value: String(count), format: {}, prefix: "" } : null;
  }
  // number-flow (github.com/barvian/number-flow), copied into /landing/number-flow/ by
  // scripts/vendor-landing-number-flow.mjs: the static page has no bundler. Until it loads (or if it cannot), the
  // figure is plain text.
  let flowLoaded = false;
  if (statsRow && !appPage) import("/landing/number-flow/index.js").then(() => { flowLoaded = true; renderStats(); }, () => {});
  // Only a real change rolls (owner, 10 Dec 2026): the first figure, the switch from text, and a language switch are
  // drawn in place, with no count from zero.
  function showFigure(place, figure) {
    if (!flowLoaded || figure.value === undefined) { place.textContent = figure.text; return; }
    let flow = place.querySelector("number-flow");
    const fresh = !flow;
    if (fresh) place.replaceChildren(flow = document.createElement("number-flow"));
    flow.animated = !fresh && flow.value !== figure.value;
    flow.locales = numberLocale();
    flow.format = figure.format;
    flow.numberPrefix = figure.prefix;
    flow.update(figure.value);
  }
  function renderStats() {
    if (!statsRow || !stats) return;
    const format = new Intl.NumberFormat(numberLocale());
    const volume = volumeUnits(stats);
    const figures = {
      signups: countFlow(stats.signups, format),
      organizers: countFlow(stats.organizers, format),
      causes: countFlow(stats.causes, format),
      raised: volume !== null ? usdFlow(volume)
        : typeof stats.raisedUsdcUnits === "string" && UNITS.test(stats.raisedUsdcUnits) ? usdFlow(stats.raisedUsdcUnits)
        : typeof stats.raisedStroops === "string" && /^(?:0|[1-9]\d{0,38})$/.test(stats.raisedStroops) ? { text: xlmFigure(stats.raisedStroops) } : null,
      donors: countFlow(stats.donors, format),
    };
    let shown = 0;
    statsRow.querySelectorAll("[data-stat]").forEach((figure) => {
      const value = figures[figure.dataset.stat];
      figure.hidden = value === null;
      if (value !== null) { showFigure(figure.querySelector(".lp-n"), value); shown += 1; }
    });
    // The USDC tag stands beside a USDC figure only; an XLM figure (a local preview) says "XLM" itself.
    const unit = statsRow.querySelector(".lp-unit");
    if (unit) unit.hidden = !(typeof stats.raisedUsdcUnits === "string" && UNITS.test(stats.raisedUsdcUnits));
    const label = statsRow.querySelector("[data-stat='raised'] dt");
    if (label) {
      label.dataset.copy = volume !== null ? "statVolume" : "statRaised";
      label.textContent = copy[language(root.lang) ?? "en"][label.dataset.copy];
    }
    statsRow.dataset.state = shown ? "ready" : "off";
    // The comic's last panel says how many organizers there are, and says nothing while that is not known.
    const organizers = document.querySelector("[data-organizers]");
    if (organizers) {
      organizers.hidden = figures.organizers === null;
      organizers.firstElementChild.textContent = figures.organizers?.text ?? "";
    }
  }
  // The figures follow Testnet while the page is open (owner, 10 Dec 2026): they are read again every 30 s while the
  // page is in view, when it comes back into view, and when Back restores it from the back/forward cache, where a read
  // cut short by leaving would otherwise keep the row hidden. A failed read keeps the figures already shown.
  // They are also followed live (owner, 11 Dec 2026: "bikin jadi instan aja angkanya"): after a gift, a Vault
  // contribution, a USDC Send, a new cause or a new account that the app confirmed, the server counts again and writes
  // the one-row `landing_stats_snapshot`, which this page follows over Supabase Realtime, so the changed figures roll
  // within seconds. Each count carries the time it was made, and the page never steps back to an older one (an edge
  // copy of the 30 s read can be older than a live change).
  const STATS_EVERY_MS = 30000;
  let statsRead = 0;
  let statsAt = 0;
  let statsMisses = 0;
  let live = null;
  // A read that fails before any figure is shown is tried again in 2, 4 and 8 s, the row keeping its place meanwhile,
  // so a slow first read never moves the hero (owner, 11 Dec 2026: the row sometimes never showed). Only then does the
  // row give its place up; the 30 s read still brings it back.
  function missedStats() {
    if (stats) return;
    if (statsMisses < 3) { setTimeout(loadStats, 2000 * 2 ** statsMisses++); return; }
    stats = {};
  }
  function loadStats() {
    if (!statsRow || appPage) return;
    const read = ++statsRead;
    fetch("/api/public/landing-stats", {
      headers: { Accept: "application/json" }, credentials: "omit", signal: AbortSignal.timeout?.(8000),
    }).then((response) => (response.ok ? response.json() : null)).then((body) => {
      if (read !== statsRead) return;
      const at = Number(body?.asOf) || 0;
      if (body?.ok === true && body.stats && typeof body.stats === "object" && at >= statsAt) { stats = body.stats; statsAt = at; }
      else missedStats();
      if (body?.live && !live) followLive(body.live);
      renderStats();
    }).catch(() => {
      if (read !== statsRead) return;
      missedStats();
      renderStats();
    });
  }
  // A minimal Supabase Realtime client (Phoenix protocol over one WebSocket): the page has no bundler, and it only needs
  // one table's updates. The socket is open only while the page is in view, so a hidden tab holds no connection and
  // the back/forward cache keeps the page; coming back reads the figures again and reopens it.
  function followLive({ url, key }) {
    if (typeof url !== "string" || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || typeof key !== "string" || !key) return;
    const topic = "realtime:landing-stats";
    let socket = null;
    let ref = 0;
    let tries = 0;
    const send = (ws, event, payload, to = topic) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ topic: to, event, payload, ref: String(++ref), join_ref: "1" }));
    };
    const open = () => {
      if (socket || document.visibilityState !== "visible") return;
      const current = socket = new WebSocket(`${url.replace("https://", "wss://")}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`);
      let beat = 0;
      current.onopen = () => {
        send(current, "phx_join", { config: { broadcast: { self: false }, presence: { key: "" }, private: false,
          postgres_changes: [{ event: "UPDATE", schema: "public", table: "landing_stats_snapshot" }] },
          // A legacy anon key is a JWT and goes as the token too; a publishable key is read from the address alone.
          ...(key.split(".").length === 3 ? { access_token: key } : {}) });
        beat = setInterval(() => send(current, "heartbeat", {}, "phoenix"), 25000);
      };
      current.onmessage = (message) => {
        let data = null;
        try { data = JSON.parse(message.data); } catch { return; }
        // A refused join, a channel error or a table Realtime cannot follow closes the socket, which retries later; an accepted one resets the wait.
        if (data?.topic === topic && (data.event === "phx_error" || (["phx_reply", "system"].includes(data.event) && data.payload?.status === "error"))) { current.close(); return; }
        if (data?.topic === topic && data.event === "phx_reply" && data.payload?.status === "ok") tries = 0;
        const row = data?.event === "postgres_changes" ? data.payload?.data?.record : null;
        const at = Date.parse(row?.as_of);
        if (!row?.stats || typeof row.stats !== "object" || !(at > statsAt)) return;
        // The row keeps a figure's last value when one count could not read it, so it only ever adds to what is shown.
        stats = { ...stats, ...row.stats };
        statsAt = at;
        renderStats();
      };
      current.onclose = () => {
        clearInterval(beat);
        if (socket !== current) return;
        socket = null;
        setTimeout(open, Math.min(30000, 1000 * 2 ** tries++));
      };
    };
    const close = () => {
      const current = socket;
      socket = null;
      current?.close();
    };
    live = { open, close };
    open();
  }
  loadStats();
  if (statsRow && !appPage) {
    setInterval(() => { if (document.visibilityState === "visible") loadStats(); }, STATS_EVERY_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") { loadStats(); live?.open(); } else live?.close();
    });
    window.addEventListener("pagehide", () => live?.close());
  }

  const isReduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const LEAVE_MS = 200, FLOOR_MS = 1300, REDUCED_FLOOR_MS = 500;
  const MAX_WAIT_MS = 3000;
  function revealAt(readyAt, since, floor) {
    // A cold visit lifts the veil as soon as the hero is drawn: no floor of its own (owner, 10 Dec 2026).
    return since !== null ? Math.max(readyAt, since + floor) : readyAt;
  }
  // /web only keeps the choice of the web version and goes on to the link's screen (app/web/route.ts). A browser that has
  // kept it already goes there itself, one answer of the server less.
  function direct(href) {
    const next = new URL(href, location.href);
    return next.pathname === "/web" && /(?:^|; )salapi_view=web(?:;|$)/.test(document.cookie)
      ? withCampaign(next.searchParams.get("screen") || "/app") : href;
  }
  function leaveTo(link, pressed) {
    const href = direct(link);
    if (!veil) return location.assign(href);
    const next = new URL(href, location.href);
    // The app itself (the web version, or from a tablet) opens at once under the veil and never comes back through this page's.
    const away = next.pathname !== location.pathname;
    // Only the page with a phone in it (Try with Mobile Version) is waited for with a drawing of one, and that drawing is
    // given its time; every other way passes under the plain veil, for as long as its page takes.
    const phone = !away && next.searchParams.get("view") === "app";
    const floor = isReduced() ? REDUCED_FLOOR_MS : FLOOR_MS;
    if (phone) try { sessionStorage.setItem(veilKey, `${Date.now()} ${floor}`); } catch {}
    pressed?.setAttribute("data-pressed", "");
    root.setAttribute("data-lp-leaving", "");
    veil.style.setProperty("--t", "0ms");
    veil.style.setProperty("--floor", `${floor}ms`);
    delete veil.dataset.play;
    void veil.offsetWidth;
    veil.dataset.play = "in";
    // The veil takes the colour of the page it opens: the phone page's light stage, or the hero's night blue.
    veil.dataset.tone = phone ? "light" : "dark";
    veil.dataset.state = "on";
    setTimeout(() => location.assign(href), isReduced() || away ? 0 : LEAVE_MS);
  }
  function plainClick(event) {
    return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  }
  document.querySelectorAll("[data-leave], [data-tab], .lp-back").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.defaultPrevented || !plainClick(event) || (link.target && link.target !== "_self")) return;
      if (link.dataset.tab === root.dataset.lp) return event.preventDefault();
      event.preventDefault();
      // On the phone page, the Docs tab only changes the screen inside the phone (hashchange), not the page.
      const next = new URL(link.href);
      if (appPage && next.pathname === location.pathname && next.search === location.search) {
        location.hash = next.hash;
        return;
      }
      leaveTo(link.href, link);
    });
  });
  async function revealWhen(ready) {
    if (!veil || veil.dataset.state !== "on") return;
    await Promise.race([ready.catch(() => undefined), delay(MAX_WAIT_MS)]);
    await nextFrame();
    await nextFrame();
    const since = Number(veil.dataset.since) || null;
    const floor = isReduced() ? REDUCED_FLOOR_MS : Number(veil.dataset.floor) || FLOOR_MS;
    const target = revealAt(Date.now(), since, floor);
    await delay(target - Date.now());
    veil.dataset.state = "off";
    const rest = () => veil.dataset.state === "off" && delete veil.dataset.play;
    if (isReduced()) return rest();
    veil.addEventListener("transitionend", function faded(event) {
      if (event.target !== veil || event.propertyName !== "opacity") return;
      veil.removeEventListener("transitionend", faded);
      rest();
    });
  }
  // The veil waits for what the hero draws (fonts, artwork), not for the Testnet figures: those fill their own row,
  // shimmering in place until /api/public/landing-stats answers, so a slow count never holds the whole page.
  const heroReady = Promise.all([
    document.fonts?.ready ?? Promise.resolve(),
    ...[...document.querySelectorAll(".hero-scene img")].map((image) => image.decode().catch(() => undefined)),
  ]);
  void revealWhen(appPage ? Promise.all([document.fonts?.ready ?? Promise.resolve(), frameReady]) : heroReady);

  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    if (veil) { veil.dataset.state = "off"; delete veil.dataset.play; }
    root.removeAttribute("data-lp-leaving");
    document.querySelectorAll("[data-pressed]").forEach((pressed) => pressed.removeAttribute("data-pressed"));
    try { sessionStorage.removeItem(veilKey); } catch {}
    loadStats();
    live?.open();
  });

  // Silk Drift, matching the landing's WebGL2 shader; the CSS gradient remains the fallback.
  const bg = document.querySelector(".lp-bg");
  const canvas = bg?.querySelector("canvas");
  const hexToRgb = (hex) => {
    const n = parseInt(hex.replace(/^#/, ""), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };
  if (bg && canvas && !appPage) {
    const VERT_SRC = `#version 300 es
      in vec2 a_pos;
      void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;
    const FRAG_SRC = `#version 300 es
      precision highp float;
      uniform vec2 u_resolution; uniform float u_time; uniform vec3 u_deep; uniform vec3 u_mid; uniform vec3 u_sheen;
      out vec4 fragColor;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float folds(vec2 p, float t) {
        p.x += 0.42 * sin(p.y * 1.4 + t * 0.32); p.y += 0.34 * cos(p.x * 1.7 - t * 0.26);
        float a = sin(p.x * 2.1 + p.y * 2.9 + t * 0.55);
        float b = sin(p.x * 4.9 - p.y * 2.2 + a * 1.5 - t * 0.42);
        float c = sin((p.x + p.y) * 3.6 + b * 1.7 + t * 0.23);
        return a * 0.45 + b * 0.35 + c * 0.2;
      }
      void main() {
        vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;
        float ang = -0.35; float cs = cos(ang), sn = sin(ang);
        vec2 p = mat2(cs, -sn, sn, cs) * uv * 2.4; float f = folds(p, u_time);
        float lift = smoothstep(-1.1, 0.9, f); float crest = pow(clamp(f * 0.5 + 0.5, 0.0, 1.0), 3.0);
        vec3 col = mix(u_deep, u_mid, lift); col = mix(col, u_sheen, crest * 0.45); col = mix(col, u_sheen, pow(crest, 4.0) * 0.35);
        col *= 1.0 - 0.3 * dot(uv, uv); float g = hash(gl_FragCoord.xy + fract(u_time * 0.37) * 61.7);
        col += (g - 0.5) * 0.045; fragColor = vec4(col, 1.0);
      }`;
    const compile = (gl, type, source) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
      gl.deleteShader(shader); return null;
    };
    let gl;
    try { gl = canvas.getContext("webgl2", { antialias: false, alpha: false }); } catch {}
    if (!gl) bg.classList.add("is-fallback");
    else {
      const vert = compile(gl, gl.VERTEX_SHADER, VERT_SRC), frag = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC), program = gl.createProgram();
      if (!vert || !frag || !program) bg.classList.add("is-fallback");
      else {
        gl.attachShader(program, vert); gl.attachShader(program, frag); gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) bg.classList.add("is-fallback");
        else {
          gl.useProgram(program);
          const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
          const position = gl.getAttribLocation(program, "a_pos"); gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
          const uniform = (name) => gl.getUniformLocation(program, name);
          const resolution = uniform("u_resolution"), time = uniform("u_time");
          const fg = hexToRgb("#eef2ff"), accent = hexToRgb("#5b8cff");
          gl.uniform3fv(uniform("u_deep"), hexToRgb("#08102e")); gl.uniform3fv(uniform("u_mid"), hexToRgb("#2448d6"));
          gl.uniform3fv(uniform("u_sheen"), fg.map((c, i) => c + (accent[i] - c) * 0.65));
          const resize = () => {
            const width = Math.max(1, Math.round(canvas.clientWidth)), height = Math.max(1, Math.round(canvas.clientHeight));
            if (canvas.width === width && canvas.height === height) return;
            canvas.width = width; canvas.height = height; gl.viewport(0, 0, width, height); gl.uniform2f(resolution, width, height);
          };
          let raf = 0; const start = performance.now();
          const draw = (now) => { resize(); gl.uniform1f(time, (now - start) * 0.001); gl.drawArrays(gl.TRIANGLES, 0, 6); raf = requestAnimationFrame(draw); };
          const still = () => { resize(); gl.uniform1f(time, 5); gl.drawArrays(gl.TRIANGLES, 0, 6); };
          const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          if (reduced) { still(); window.addEventListener("resize", still); }
          else {
            const run = (on) => { cancelAnimationFrame(raf); if (on) raf = requestAnimationFrame(draw); };
            run(true);
            // The paper of the comic hides the folds between the first screen and the foot: nothing is drawn there.
            const shows = new Set();
            const watch = new IntersectionObserver((entries) => {
              for (const entry of entries) shows[entry.isIntersecting ? "add" : "delete"](entry.target);
              run(shows.size > 0);
            });
            for (const place of document.querySelectorAll(".stage-lp, .foot")) watch.observe(place);
            // A phone that takes the graphics back leaves the plain gradient, not a white page.
            canvas.addEventListener("webglcontextlost", () => { watch.disconnect(); run(false); bg.classList.add("is-fallback"); });
          }
        }
      }
    }
  }
})();

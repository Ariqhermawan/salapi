/* Welcome page mockups: the motion and the taps. Design file only (no app code). One external script, no inline
   script, as the app's CSP asks. Query: ?view=web for the 1536 × 709 web view, ?reduced=1 to preview reduced motion. */
(() => {
  const html = document.documentElement;
  const params = new URLSearchParams(location.search);
  if (params.get('view') === 'web') html.classList.add('web');
  if (params.get('reduced') === '1') html.classList.add('reduce');
  if (params.get('shot') === '1') html.classList.add('shot'); // screenshots: no mockup toolbar
  const reduced = () => html.classList.contains('reduce') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const view = () => (html.classList.contains('web') ? document.querySelector('.webview') : document.querySelector('.device'));

  /* Figures: production, 17 Dec 2026 15:31 WIB (guest Home on salapi.app). The +$5.00 gift is simulated to show motion. */
  const RAISED = 46746, GOAL = 145000, GIFT = 500;

  /* ── Rolling figure: only changed digits roll, up for more; the first value is drawn still. ── */
  const DIGITS = Array.from({ length: 20 }, (_, n) => `<span>${n % 10}</span>`).join('');
  const fmt = (cents) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const at = (d) => `translateY(${-d * 1.25}em)`;
  function drawRoll(el, cents) {
    const s = fmt(cents);
    el.dataset.value = String(cents);
    el.setAttribute('aria-label', s);
    el.innerHTML = '<span aria-hidden="true" style="display:inline-flex">' + [...s].map((ch) => (/\d/.test(ch)
      ? `<span class="rd"><span class="rc snap" data-d="${ch}" style="transform:${at(+ch)}">${DIGITS}</span></span>`
      : `<span>${ch}</span>`)).join('') + '</span>';
  }
  function setRoll(el, cents) {
    const before = Number(el.dataset.value);
    if (reduced() || fmt(before).length !== fmt(cents).length) return drawRoll(el, cents);
    const up = cents > before;
    el.dataset.value = String(cents);
    el.setAttribute('aria-label', fmt(cents));
    const next = [...fmt(cents)].filter((ch) => /\d/.test(ch)).map(Number);
    el.querySelectorAll('.rc').forEach((col, k) => {
      const from = Number(col.dataset.d), to = next[k];
      if (from === to) return;
      col.dataset.d = String(to);
      const target = up && to < from ? to + 10 : to;
      col.classList.remove('snap');
      col.style.transform = at(target);
      if (target !== to) col.addEventListener('transitionend', () => { col.classList.add('snap'); col.style.transform = at(to); }, { once: true });
    });
  }

  /* ── The guest Home the welcome page opens onto (and that option C sits over). ── */
  const G = '<svg class="g" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.06364 7.50914C4.70909 4.24092 8.09084 2 12 2C14.6954 2 16.959 2.99095 18.6909 4.60455L15.8227 7.47274C14.7864 6.48185 13.4681 5.97727 12 5.97727C9.39542 5.97727 7.19084 7.73637 6.40455 10.1C6.2045 10.7 6.09086 11.3409 6.09086 12C6.09086 12.6591 6.2045 13.3 6.40455 13.9C7.19084 16.2636 9.39542 18.0227 12 18.0227C13.3454 18.0227 14.4909 17.6682 15.3864 17.0682C16.4454 16.3591 17.15 15.3 17.3818 14.05H12V10.1818H21.4181C21.5364 10.8363 21.6 11.5182 21.6 12.2273C21.6 15.2727 20.5091 17.8363 18.6181 19.5773C16.9636 21.1046 14.7 22 12 22C8.09084 22 4.70909 19.7591 3.06364 16.4909C2.38638 15.1409 2 13.6136 2 12C2 10.3864 2.38638 8.85911 3.06364 7.50914Z"/></svg>';
  document.querySelectorAll('[data-g]').forEach((el) => { el.outerHTML = G; });
  const ico = (d, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    bell: ico('<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>', 22),
    user: ico('<circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/>', 18),
    down: ico('<path d="M12 5v14M6 13l6 6 6-6"/>', 18), up: ico('<path d="M12 19V5M6 11l6-6 6 6"/>', 18),
    send: ico('<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>', 18), qr: ico('<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><path d="M14 14h2v2h-2zM18 18h2v2h-2z"/>', 18),
    home: ico('<path d="M4 10 12 4l8 6v10H4z"/>', 22), give: ico('<path d="M3 15h4l5 3 8-4-1-2-6 2-3-1"/><path d="M12 10s-3-2-3-4a2 2 0 0 1 3-1 2 2 0 0 1 3 1c0 2-3 4-3 4z"/>', 22),
    plus: ico('<path d="M12 5v14M5 12h14"/>', 26), pulse: ico('<path d="M3 12h4l3-7 4 14 3-7h4"/>', 22),
  };
  const dock = `<nav class="dock" aria-label="Tabs"><span class="on">${I.home}Home</span><span>${I.give}Donate</span><span class="plus">${I.plus}</span><span>${I.pulse}Activity</span><span>${I.user}Profile</span></nav>`;
  const wallet = `<div class="wallet"><div class="wallet-row"><span>Wallet<span class="pill-glass">Testnet</span></span><span>Stellar</span></div><h3>Guest account</h3><button class="btn btn-white" type="button" data-act="google">${G}<span class="label">Sign in to get 100 Testnet USDC</span></button></div>`;
  const actions = `<div class="actions"><span><i>${I.down}</i>Top up</span><span><i>${I.up}</i>Withdraw</span><span><i>${I.send}</i>Send</span><span><i>${I.qr}</i>Receive</span></div>`;
  const top = (big) => `<div class="home-top"><div class="brand"><img src="assets/salapi-mark.svg" alt=""><span class="wordmark">Salapi</span></div><div class="icons">${I.bell}<span class="ring">${I.user}</span></div></div>`;
  const PHONE_HOME = `${top()}${wallet}${actions}<div class="ticker"><b>● LIVE</b>Someone gave $7.00 to Twice-weekly meals for 30 elderly neighbours</div><div class="sec"><h3>Causes</h3><a>See all</a></div><div class="hcard photo shade"><img src="assets/lombok-3.jpg" alt=""><span class="chip chip-glass">Trending</span><div class="cap"><p>Solar lamps for a dark village lane in Central Lombok</p><div class="row"><div class="bar on-photo"><i style="--p:.3224"></i></div>32.23%</div></div></div>${dock}`;
  const WEB_HOME = `<div class="wrap">${top(true)}<div class="grid"><div class="hero photo shade"><img src="assets/lombok-3.jpg" alt=""><div class="cap"><span class="chip chip-glass">Trending</span> <span class="chip chip-green">Community</span><h2>Solar lamps for a dark village lane in Central Lombok</h2><p class="meta">@adityapratama · Central Lombok, West Nusa Tenggara, Indonesia</p><div class="bar on-photo"><i style="--p:.3224"></i></div><p class="meta">$467.46 raised · Goal $1,450.00 · 20 days left</p><div class="btns"><span class="btn" style="background:rgb(255 255 255 / .2);color:#fff">Read story</span><span class="btn btn-primary">Donate</span></div></div></div><div>${wallet}${actions}<div class="vaultcard"><span>Disaster Vault<b>$869.55</b></span><span>›</span></div></div></div></div>${dock}`;
  document.querySelectorAll('[data-home]').forEach((el) => {
    const web = el.dataset.home === 'web';
    el.classList.add('home');
    if (web) el.classList.add('web');
    el.innerHTML = web ? WEB_HOME : PHONE_HOME;
  });

  /* ── Slider (option B): story bars, Next, swipe, arrow keys. ── */
  function slider(scene) {
    const root = scene.querySelector('[data-slider]');
    if (!root) return null;
    // The photo and the words are two stacks of slides that move together.
    const groups = [...scene.querySelectorAll('.slides, .text')].map((g) => [...g.children].filter((c) => c.classList.contains('slide')));
    const count = groups[0].length;
    const bars = [...scene.querySelectorAll('.story-bars i')];
    let i = 0;
    const paint = () => {
      bars.forEach((b, k) => b.style.setProperty('--p', k <= i ? 1 : 0));
      scene.querySelectorAll('[data-on-step]').forEach((el) => { el.hidden = !el.dataset.onStep.split(',').includes(String(i)); });
    };
    const go = (n) => {
      if (n < 0 || n >= count || n === i) return;
      const dir = n > i ? 'fwd' : 'back';
      groups.forEach((slides) => {
        slides[i].classList.remove('on'); slides[i].dataset.dir = dir;
        slides[n].classList.add('on'); slides[n].dataset.dir = dir;
        slides.forEach((s, k) => s.setAttribute('aria-hidden', String(k !== n)));
      });
      i = n; paint();
    };
    let x0 = null;
    root.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
    root.addEventListener('pointerup', (e) => { if (x0 === null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 40) go(i + (dx < 0 ? 1 : -1)); });
    addEventListener('keydown', (e) => {
      if (!view()?.contains(scene)) return;
      if (e.key === 'ArrowRight') go(i + 1);
      if (e.key === 'ArrowLeft') go(i - 1);
    });
    const reset = () => {
      groups.forEach((slides) => slides.forEach((s, k) => { s.classList.toggle('on', k === 0); delete s.dataset.dir; s.setAttribute('aria-hidden', String(k !== 0)); }));
      i = 0; paint();
    };
    reset();
    return { next: () => go(i + 1), reset, at: () => i };
  }

  /* ── One scene per view (phone, web): the welcome layer and the Home under or after it. ── */
  const scenes = [...document.querySelectorAll('[data-scene]')].map((scene) => {
    const welcome = scene.querySelector('[data-welcome]');
    const home = scene.querySelector('[data-home]');
    const homeUnder = scene.dataset.scene === 'over-home';
    const s = { scene, welcome, home, homeUnder, slider: slider(scene), timers: [] };
    return s;
  });
  const sceneOf = (el) => scenes.find((s) => s.scene.contains(el));

  function toast(s, text) {
    let t = s.scene.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); s.scene.appendChild(t); }
    t.textContent = text; t.classList.add('show');
    s.timers.push(setTimeout(() => t.classList.remove('show'), 2400));
  }

  function play(s) {
    s.timers.forEach(clearTimeout); s.timers = [];
    const { scene, welcome, home } = s;
    scene.querySelector('.toast')?.classList.remove('show');
    welcome.hidden = false;
    welcome.classList.remove('leaving');
    home.hidden = !s.homeUnder;
    home.classList.remove('arriving');
    scene.querySelectorAll('[aria-busy]').forEach((b) => b.removeAttribute('aria-busy'));
    scene.querySelectorAll('[data-roll]').forEach((el) => drawRoll(el, RAISED));
    scene.querySelectorAll('[data-progress]').forEach((el) => { el.style.transition = 'none'; el.style.setProperty('--p', RAISED / GOAL); });
    scene.querySelectorAll('.gift').forEach((g) => g.classList.remove('show'));
    s.slider?.reset();
    scene.classList.remove('play');
    void scene.offsetWidth; // restart the entrance
    scene.querySelectorAll('[data-progress]').forEach((el) => { el.style.transition = ''; });
    scene.classList.add('play');
    // A gift arrives while the page is open: the raised figure rolls and the bar grows. Not on first paint.
    s.timers.push(setTimeout(() => {
      scene.querySelectorAll('[data-roll]').forEach((el) => setRoll(el, RAISED + GIFT));
      scene.querySelectorAll('[data-progress]').forEach((el) => el.style.setProperty('--p', (RAISED + GIFT) / GOAL));
      scene.querySelectorAll('.gift').forEach((g) => g.classList.add('show'));
    }, Number(scene.dataset.giftAt || 2400)));
  }

  function asGuest(s) {
    s.timers.forEach(clearTimeout); s.timers = [];
    const done = () => {
      s.welcome.hidden = true;
      s.home.hidden = false;
      if (!s.homeUnder && !reduced()) s.home.classList.add('arriving');
    };
    if (reduced()) return done();
    s.welcome.classList.add('leaving');
    s.timers.push(setTimeout(done, s.homeUnder ? 320 : 230));
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const s = sceneOf(b);
    if (!s) return;
    const act = b.dataset.act;
    if (act === 'guest') asGuest(s);
    else if (act === 'next') s.slider?.next();
    else if (act === 'google') {
      b.setAttribute('aria-busy', 'true');
      s.timers.push(setTimeout(() => { b.removeAttribute('aria-busy'); toast(s, 'Mockup: Google sign-in opens here (Sign in 01 flow).'); }, 900));
    }
  });
  // Option C: tap the dimmed Home, or drag the sheet down, to continue as a guest.
  document.querySelectorAll('[data-sheet]').forEach((sheet) => {
    let y0 = null, dy = 0;
    const grip = sheet.querySelector('[data-grip]') || sheet;
    grip.addEventListener('pointerdown', (e) => { y0 = e.clientY; dy = 0; sheet.style.transition = 'none'; grip.setPointerCapture?.(e.pointerId); });
    grip.addEventListener('pointermove', (e) => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); sheet.style.transform = `translateY(${dy}px)`; });
    const end = () => { if (y0 === null) return; y0 = null; sheet.style.transition = ''; sheet.style.transform = ''; if (dy > 110) asGuest(sceneOf(sheet)); };
    grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  });

  /* ── Mockup chrome ── */
  const box = document.querySelector('.device-box'), device = document.querySelector('.device');
  function fit() {
    if (!device) return;
    if (innerWidth <= 480 || html.classList.contains('web')) { device.style.transform = ''; box.style.height = ''; return; }
    const k = Math.min(1, (innerHeight - 64 - 28) / 844);
    device.style.transform = `scale(${k})`; box.style.height = `${844 * k}px`;
  }
  const playVisible = () => scenes.filter((s) => view()?.contains(s.scene)).forEach(play);
  function syncTools() {
    document.querySelectorAll('[data-tool="phone"]').forEach((b) => b.setAttribute('aria-pressed', String(!html.classList.contains('web'))));
    document.querySelectorAll('[data-tool="web"]').forEach((b) => b.setAttribute('aria-pressed', String(html.classList.contains('web'))));
    document.querySelectorAll('[data-tool="reduce"]').forEach((b) => b.setAttribute('aria-pressed', String(html.classList.contains('reduce'))));
  }
  document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.tool;
    if (t === 'phone') html.classList.remove('web');
    if (t === 'web') html.classList.add('web');
    if (t === 'reduce') html.classList.toggle('reduce');
    const q = new URLSearchParams();
    if (html.classList.contains('web')) q.set('view', 'web');
    if (html.classList.contains('reduce')) q.set('reduced', '1');
    history.replaceState(null, '', q.size ? `?${q}` : location.pathname);
    syncTools(); fit(); playVisible();
  }));
  addEventListener('resize', fit);
  syncTools(); fit();
  // Start once the font is in, so the entrance is not cut by a font swap.
  (document.fonts?.ready ?? Promise.resolve()).then(playVisible);
})();

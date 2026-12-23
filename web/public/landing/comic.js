// The landing's story (Ariq's pick, 23 Dec 2026): the two moving panels on the first screen, the comic of Romeo and Juliet
// under it with one USDC coin that runs along the page, and the questions. Drawings are in ./comic, words in
// comic-words.js, styles in comic.css. landing.js runs first and owns the language, the figures and the links.
(() => {
  const root = document.documentElement;
  if (root.dataset.lp === "app") return;
  const $ = (selector, within = document) => within.querySelector(selector);
  const $$ = (selector, within = document) => [...within.querySelectorAll(selector)];
  const NS = "http://www.w3.org/2000/svg";
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = matchMedia("(max-width: 819px)"), phone = matchMedia("(max-width: 639px)");
  const hs = $("#hs"), comic = $("#comic"), below = $(".below");
  // Nothing waits hidden for this script: only from here on do the panels draw themselves in as you arrive.
  root.classList.add("js");

  // ---- Three languages -----------------------------------------------------------------------------------------------
  const picks = $$(".pick button");
  let city = 0;
  const nameCity = () => { $(".from b").textContent = picks[city].textContent; };
  // The words are our own file, never anything a visitor wrote, so they may carry a <b>.
  const words = new Map(window.COMIC_WORDS.map(([en, id, tl]) => [en, { id, tl }]));
  const spoken = [
    ...$$("[data-t]").map((element) => ({ en: element.innerHTML, say: (text) => { element.innerHTML = text; } })),
    ...["alt", "aria-label"].flatMap((name) => $$(`.hs [${name}]:not([data-copy-aria]), .below [${name}]`)
      .filter((element) => element.getAttribute(name))
      .map((element) => ({ en: element.getAttribute(name), say: (text) => element.setAttribute(name, text) }))),
  ];
  let language = "en";
  function speak() {
    if (root.lang === language) return;
    language = root.lang;
    for (const { en, say } of spoken) say(words.get(en)?.[language] ?? en);
    nameCity();
  }
  speak();
  new MutationObserver(speak).observe(root, { attributeFilter: ["lang"] });

  // ---- The comic page: inked frames, the trail and its coin -----------------------------------------------------------
  // The coin's way on the page map, in hundredths of the page's width: [computer, phone].
  const WAY = [
    "M82 .5 C88 5 78 9 68 12 C56 16 38 14.4 33.4 17.6 C30 22 31.4 34 33 42 C36 53 48 55 54.5 47 C58.5 42 57 55 55.4 61.2 C52 62.6 44.6 60 43 72 C41 94 33 105 24.6 114 C30 123 41 109 47 97 C45.5 90 50 88.8 55 88.6 L82 87.6 C93 87 99 90 97.6 99 C96 116 92 125 70 128.4 C40 132 20 128 16 140 L18 158 C22 171 40 168 46 169.6 C52 172 30 184 25.4 199 C34 178 56 184 66 189 C74 192 82 192 86.4 199 C92 210 74 217 56 218.4 C34 220 3 219 2.6 232 C2.2 250 2.4 262 2.2 274 L2 302 C2 311 20 307.4 38 307.6 C52 307.8 49.2 318 48.8 330 L46.6 348 C45.6 363 12 357 3.4 361 C1.6 368 2 384 5 397 C22 404 70 400 90 403 C98 406 80 407 66 409 C70 420 58 432 44 434 C34 438 36 450 44 454 L93 456",
    "M84 1 C94 6 96 14 90 32 C84 44 50 44 50 62 C50 78 52 90 54 96 C60 128 97 128 98 142 L98.2 213 L98 256 C98 278 97 284 90 290 C76 298 62 298 58 312 C50 332 44 336 46 339 C70 366 99 370 97 386 C98 416 72 427 40 429 C4 432 1 444 2 464 C4 500 1 540 2 565 C3 582 20 576 22 594 L24 636 C30 654 98 646 98 670 C98 688 70 688 42 710 C22 722 10 724 9 736 C16 762 60 746 70 778 C76 792 88 810 92 819 C99 846 98 862 80 866 C60 870 97 872 97 900 C98 940 97 990 96 1052 C92 1062 3 1056 2 1081 C1 1111 3 1141 2 1161 C3 1183 60 1177 88 1182 C99 1186 98 1200 98 1220 L98 1270 C98 1293 92 1289 80 1290 C50 1293 4 1282 2.4 1298 L2 1410 C2 1419 20 1416.5 88 1414.3 C100 1414 98 1508 97 1536 C96 1575 70 1573 88 1585 C101 1592 99 1622 94 1632 C84 1640 52 1630 50 1648 C50 1690 70 1696 90 1699 C99 1706 96 1726 84 1732 C70 1738 54 1738 52 1748",
  ];
  const lines = $(".lines"), trail = $(".trail"), dots = $(".dots"), coin = $("#coin");
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  // Frames inked by hand: each side bends a little and the corners overshoot.
  function ink(points, k) {
    return points.map(([x0, y0], i) => {
      const [x1, y1] = points[(i + 1) % points.length], dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy);
      const n = Math.max(2, Math.round(length / (9 * k))), over = 0.35 * k / length;
      let d = `M${(x0 - dx * over).toFixed(2)} ${(y0 - dy * over).toFixed(2)}`;
      for (let j = 1; j <= n; j++) {
        const end = j < n ? 0.22 * k : 0, x = x0 + dx * j / n, y = y0 + dy * j / n;
        d += `Q${(x - dx / n / 2 + chance() * 0.3 * k).toFixed(2)} ${(y - dy / n / 2 + chance() * 0.3 * k).toFixed(2)} ${(x + chance() * end).toFixed(2)} ${(y + chance() * end).toFixed(2)}`;
      }
      return d;
    }).join("");
  }
  const corners = (panel) => panel.dataset[small.matches ? "m" : "d"].split(" ").map((point) => point.split(",").map(Number));
  // A way as a table, [length so far, x, y] each 1/64 of a curve, worked out here with plain arithmetic: the browser's own
  // reading (SVGGeometryElement) measures the whole path again on every call, and the 2,500 calls one drawing of the page
  // needs froze the landing for 1.5 s (24 Dec 2026). WAY keeps to M, C and L.
  function measure(path) {
    const table = [];
    let x = 0, y = 0, length = 0;
    const to = (nx, ny) => { length += Math.hypot(nx - x, ny - y); table.push([length, x = nx, y = ny]); };
    for (const [, command, numbers] of path.matchAll(/([MCL])([^MCL]*)/g)) {
      const [a, b, c, d, e, f] = numbers.trim().split(/\s+/).map(Number);
      if (command === "M") { x = a; y = b; to(a, b); }
      else if (command === "L") to(a, b);
      else for (let i = 1, x0 = x, y0 = y; i <= 64; i++) {
        const t = i / 64, u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
        to(k0 * x0 + k1 * a + k2 * c + k3 * e, k0 * y0 + k1 * b + k2 * d + k3 * f);
      }
    }
    return table;
  }
  function pointAt(table, length) {
    let low = 1, high = table.length - 1;
    while (low < high) { const middle = (low + high) >> 1; if (table[middle][0] < length) low = middle + 1; else high = middle; }
    const [start, x0, y0] = table[low - 1], [end, x1, y1] = table[low], part = Math.min(1, Math.max(0, (length - start) / (end - start)));
    return { x: x0 + (x1 - x0) * part, y: y0 + (y1 - y0) * part };
  }
  let table = [], samples = [], total = 0, unit = 1, at = 0, past = 0, fall = 0, from = null, drawn = 0;

  function drawPage() {
    const narrow = small.matches, height = narrow ? 1812 : 471;
    seed = 7;
    drawn = comic.clientWidth;
    lines.replaceChildren();
    for (const svg of [lines, trail]) svg.setAttribute("viewBox", `0 0 100 ${height}`);
    for (const panel of $$(".p", comic)) {
      const points = corners(panel), xs = points.map((point) => point[0]), ys = points.map((point) => point[1]);
      const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
      const percent = (value, start, size) => `${((value - start) / size * 100).toFixed(2)}%`;
      panel.classList.add("fill", ...(panel.dataset.fill ? [panel.dataset.fill] : []));
      panel.style.setProperty("--px", x);
      panel.style.setProperty("--py", y);
      Object.assign(panel.style, { left: `${x}cqw`, top: `${y}cqw`, width: `${w}cqw`, height: `${h}cqw`,
        clipPath: `polygon(${points.map((point) => `${percent(point[0], x, w)} ${percent(point[1], y, h)}`).join(",")})` });
      const frame = document.createElementNS(NS, "path");
      frame.setAttribute("d", ink(points, narrow ? 2.4 : 1));
      frame.setAttribute("pathLength", "1");
      frame.classList.toggle("on", panel.classList.contains("on"));
      panel.frame = frame;
      lines.append(frame);
    }
    // A drawing that stands on its panel's lower edge is cut along that edge.
    for (const art of $$("[data-cut]", comic)) {
      let panel = art.previousElementSibling;
      while (!panel.dataset.d) panel = panel.previousElementSibling;
      const [, , right, left] = corners(panel), one = comic.clientWidth / 100;
      const x = art.offsetLeft / one, y = art.offsetTop / one, w = art.offsetWidth / one, h = art.offsetHeight / one;
      const edge = (px) => ((left[1] + (right[1] - left[1]) * (px - left[0]) / (right[0] - left[0]) - y) / h * 100).toFixed(2);
      art.style.clipPath = `polygon(-40% -40%, 140% -40%, 140% ${edge(x + w * 1.4)}%, -40% ${edge(x - w * 0.4)}%)`;
    }
    table = measure(WAY[Number(narrow)]);
    total = table.at(-1)[0];
    samples = [];
    let lowest = -Infinity;
    for (let i = 0; i <= 900; i++) samples.push(lowest = Math.max(lowest, pointAt(table, total * i / 900).y));
    // Every dash is its own little line: when the coin passes, only that dash is painted again, not the whole trail.
    const dash = narrow ? 2.7 : 1, step = narrow ? 5.4 : 1.95;
    const place = (length) => { const point = pointAt(table, length); return `${point.x.toFixed(2)} ${point.y.toFixed(2)}`; };
    dots.replaceChildren(...Array.from({ length: Math.floor(total / step) }, (_, i) => {
      const path = document.createElementNS(NS, "path"), start = i * step;
      path.setAttribute("d", `M${place(start)}L${place(start + dash / 2)}L${place(start + dash)}`);
      return path;
    }));
    past = 0;
    findHand();
  }
  // Where Romeo holds the coin on the first screen, seen from the paper under it. It moves with the words above it.
  function findHand() {
    unit = comic.clientWidth / 100;
    const paper = below.getBoundingClientRect(), page = comic.getBoundingClientRect(), panels = hs.getBoundingClientRect();
    const [x, y, size] = (phone.matches ? hs.dataset.coinHp : hs.dataset.coin).split(" ").map(Number), k = panels.width / 600;
    from = { x: panels.left - paper.left + x * k, y: panels.top - paper.top + y * k, scale: size * k / coin.offsetWidth,
      left: page.left - paper.left, top: page.top - paper.top, page: paper.top + scrollY };
    from.end = from.top + table[0][2] * unit;
    follow(true);
  }
  const eyeLine = () => innerHeight * (small.matches ? 0.5 : 0.54);
  // The coin keeps to the middle of the window; it runs along the trail to catch up.
  function target() {
    const y = (eyeLine() - comic.getBoundingClientRect().top) / unit, i = samples.findIndex((value) => value >= y);
    return Math.max(0.004, (i < 0 ? 900 : i) / 900);
  }
  // Before the trail the coin leaves Romeo's hand and drops to where the paper starts: 0 in the hand, 1 on the trail.
  function dropped() {
    if (calm) return 1;
    const start = Math.max(0, from.page + from.y - (small.matches ? innerHeight * 0.16 : eyeLine()));
    const end = Math.max(start + (small.matches ? 160 : 1), from.page + from.end - eyeLine());
    return Math.min(1, Math.max(0, (scrollY - start - 2) / Math.max(1, end - start)));
  }
  function placeCoin() {
    const point = pointAt(table, total * at), ease = fall * fall * (3 - 2 * fall), out = fall > 0.012;
    const x = from.left + point.x * unit, y = from.top + point.y * unit;
    coin.style.transform = `translate(${from.x + (x - from.x) * ease}px, ${from.y + (y - from.y) * (0.35 * fall + 0.65 * fall * fall)}px) rotate(${at * total * 9 + (fall - 1) * 360}deg) scale(${from.scale + (1 - from.scale) * Math.min(1, fall * 1.25)})`;
    coin.style.visibility = out ? "visible" : "hidden";
    hs.classList.toggle("away", out && !calm);
    const count = calm ? dots.children.length : Math.round(at * dots.children.length);
    while (past < count) dots.children[past++].classList.add("past");
    while (past > count) dots.children[--past].classList.remove("past");
  }
  let chase = 0;
  function follow(jump) {
    cancelAnimationFrame(chase);
    if (jump || calm) { at = target(); fall = dropped(); placeCoin(); return; }
    const step = () => {
      const goal = target(), far = goal - at, drop = dropped(), left = drop - fall;
      at += Math.abs(far) < 1e-4 ? far : far * 0.09;
      fall += Math.abs(left) < 0.004 ? left : left * 0.16;
      placeCoin();
      if (Math.abs(goal - at) > 1e-4 || fall !== drop) chase = requestAnimationFrame(step);
    };
    chase = requestAnimationFrame(step);
  }

  // ---- What a panel holds, put in before the page is drawn ------------------------------------------------------------
  // The $10, coin by coin.
  for (const row of $$(".dimes")) {
    const count = Number(row.dataset.n);
    row.append(...Array.from({ length: count }, (_, i) => {
      const dime = document.createElement("i");
      dime.style.setProperty("--i", i + (count < 90 ? 100 : 0));
      return dime;
    }));
  }
  // The jar: each coin's place in the drawing (1395 x 1055), its picture and its turn.
  for (const heap of $$(".heap")) {
    heap.prepend(...heap.dataset.c.split(",").map((one, i) => {
      const [x, y, picture, turn] = one.split(" "), piece = document.createElement("i");
      piece.style.cssText = `--x:${(x / 13.95).toFixed(2)};--y:${(y / 10.55).toFixed(2)};--r:${turn}deg;--i:${i};background-image:url(/landing/comic/u-${picture}.webp)`;
      return piece;
    }));
  }
  for (const [i, [x, y]] of [[0.2, 0.1], [2.3, 0], [1.3, 0.9], [0.3, 1.7], [1.9, 2.2]].entries()) {
    const piece = document.createElement("i");
    piece.style.cssText = `--x:${x};--y:${y};animation-delay:${i * 0.09}s`;
    $(".pile").append(piece);
  }
  // The hills and the row of cities are drawn once in the page and copied here, so their loop has no seam.
  for (const strip of $$(".hills, #row")) strip.append(strip.firstElementChild.cloneNode(true));

  drawPage();
  addEventListener("scroll", () => follow(false), { passive: true });
  // An observer also answers once as it starts; the page has just been drawn at that width.
  new ResizeObserver(() => { if (comic.clientWidth !== drawn) drawPage(); }).observe(comic);
  const heroMoved = new ResizeObserver(findHand);
  for (const part of [$(".stage-lp"), $(".lp-copy")]) heroMoved.observe(part);
  const seen = new IntersectionObserver((entries) => entries.forEach(({ target: element, isIntersecting, boundingClientRect }) => {
    if (!isIntersecting && boundingClientRect.top >= 0) return;
    element.classList.add("on");
    element.frame?.classList.add("on");
    seen.unobserve(element);
  }), { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });
  for (const element of $$(".p, .art, .pop, .stamp", comic)) seen.observe(element);
  // Everything that moves on its own stops when it is out of sight.
  const eye = new IntersectionObserver((entries) => entries.forEach((entry) => entry.target.classList.toggle("live", entry.isIntersecting)), { rootMargin: "80px" });
  for (const element of $$(".mo")) eye.observe(element);

  // ---- The planet turns to the city you pick, the short way round -----------------------------------------------------
  const ring = $(".ring"), world = $("#world");
  let turn = 0, picked = false;
  function goTo(i) {
    turn += ((i - (turn % 6) + 15) % 6) - 3;
    city = i;
    ring.style.setProperty("--turn", turn);
    world.style.setProperty("--h", picks[i].dataset.h);
    picks.forEach((button, j) => button.setAttribute("aria-pressed", String(j === i)));
    nameCity();
  }
  comic.addEventListener("click", (event) => {
    const place = event.target.closest(".pick button, .ring .spot img");
    if (place) { picked = true; goTo(Number(place.dataset.i)); }
  });
  if (!calm) setInterval(() => { if (!picked && !document.hidden && world.closest(".mo").classList.contains("live")) goTo((city + 1) % 6); }, 4200);

  // ---- The pump ---------------------------------------------------------------------------------------------------
  // A 9 s round on a map of 860 x 420: Romeo drives in, the nozzle goes in, XLM runs through the hose, he drives on.
  {
    const box = $("#fuel"), car = $("#f-car"), body = $("#f-body"), pump = $("#f-pump"), nozzle = $("#f-noz"), say = $("#f-say"), wind = $("#f-wind");
    const hoses = $$(".hose", box), wheels = $$(".f-w", box), ROUND = 9000, OUTLET = [186, 187];
    const drops = Array.from({ length: 7 }, () => {
      const drop = document.createElementNS(NS, "g");
      drop.innerHTML = '<circle r="26" fill="#0c1020"/><circle r="22.5" fill="#fff"/><image href="/home-money/xlm.svg" x="-18.5" y="-18.5" width="37" height="37"/>';
      return $("#f-xlm").appendChild(drop);
    });
    const clamp = (value) => Math.min(1, Math.max(0, value));
    const ease = (t, a, b) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
    const move = (element, value) => element.setAttribute("transform", value);
    const draw = (t) => {
      const arrive = clamp(t / 0.17), leave = clamp((t - 0.8) / 0.17), x = -560 * (1 - arrive) ** 2.6 + 640 * leave ** 2.3;
      const plug = ease(t, 0.19, 0.27) - ease(t, 0.7, 0.77), hum = Math.sin(t * 560) * (ease(t, 0.28, 0.31) - ease(t, 0.66, 0.69));
      move(car, `translate(${392 + x} 162)`);
      move(body, `translate(0 ${(leave ? Math.sin(t * 400) * 1.5 : 0) - hum * 1.2}) rotate(${arrive < 1 ? (1 - arrive) * 2 : -leave * 3} 220 190)`);
      wind.setAttribute("opacity", leave > 0.1 ? 1 : 0);
      wheels.forEach((wheel, i) => move(wheel, `rotate(${x * 1.44} ${i ? 362.9 : 99} 189.3)`));
      move(pump, `translate(${hum * 0.9} 0)`);
      // The nozzle goes from its hook to the car's tank, over a small bow, and the hose hangs between the two.
      const nx = 194 + 138 * plug, ny = 205 + 89 * plug - 40 * Math.sin(plug * Math.PI);
      move(nozzle, `translate(${nx} ${ny})`);
      const hang = [OUTLET, [OUTLET[0] + 46 + 40 * plug, OUTLET[1] - 8], [OUTLET[0] - 4 + 52 * plug, ny + 176 - 40 * plug], [nx + 8, ny + 77]];
      const along = (s) => [0, 1].map((i) => (1 - s) ** 3 * hang[0][i] + 3 * s * (1 - s) ** 2 * hang[1][i] + 3 * s * s * (1 - s) * hang[2][i] + s ** 3 * hang[3][i]);
      hoses.forEach((hose) => hose.setAttribute("d", `M${hang[0]}C${hang[1]} ${hang[2]} ${hang[3]}`));
      drops.forEach((drop, i) => {
        const s = (t - 0.29 - i * 0.042) / 0.13;
        drop.setAttribute("opacity", s > 0 && s < 1 ? 1 : 0);
        move(drop, `translate(${along(clamp(s))})`);
      });
      const pop = ease(t, 0.3, 0.33) * 1.08 - ease(t, 0.33, 0.35) * 0.08 - ease(t, 0.72, 0.75);
      move(say, `translate(640 163) scale(${Math.max(0, pop)}) translate(-640 -163)`);
    };
    draw(0.47);
    let raf = 0, start = 0;
    const step = (now) => { draw(((now - start) % ROUND) / ROUND); raf = requestAnimationFrame(step); };
    if (!calm) new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (entry.isIntersecting) { start = performance.now(); raf = requestAnimationFrame(step); }
    }, { threshold: 0.15 }).observe(box);
  }

  // ---- The first screen, on a map 600 units wide ----------------------------------------------------------------------
  // Give: the coin drops into the jar, and a village grows. Send: a plane passes six cities and drops the coin to @juliet.
  const u = (n) => `${(n / 6).toFixed(3)}cqw`, JULIET = Number(hs.dataset.juliet), LEN = Number(hs.dataset.len), row = $("#row");
  row.style.setProperty("--len", u(LEN));
  if (calm) { row.style.transform = `translateX(-${u(JULIET - 470)})`; return; }
  const GIVE = 8000, SEND = 15000, UP = "cubic-bezier(.2,.7,.5,1)", DOWN = "cubic-bezier(.5,0,.85,.5)", SOFT = "ease-in-out";
  const give = [], send = [], hit = (JULIET - 437) / LEN, cities = $(".set");
  const play = (list, element, frames) => list.push(element.animate(frames, { duration: list === give ? GIVE : SEND, iterations: Infinity }));
  const spot = (x, y, offset, scale = 1, turned = 0, easing = "linear", opacity = 1) =>
    ({ transform: `translate(${u(x)}, ${u(y)}) rotate(${turned}deg) scale(${scale})`, offset, easing, opacity });
  const spin = (list, element, turns) => play(list, element, turns.map(([offset, turned]) => ({ transform: `rotate(${turned}deg)`, offset })));
  const hearts = (list, group, start, width) => [...group.children].forEach((heart, i) => {
    const offset = start + i * width * 0.16, hidden = { opacity: 0, transform: "translateY(44px) scale(.2)" };
    play(list, heart, [hidden, { ...hidden, offset, easing: UP }, { opacity: 1, transform: "translateY(0) scale(1.15)", offset: offset + width * 0.3 },
      { opacity: 1, transform: "translateY(-12px) scale(1)", offset: offset + width * 0.6 }, { opacity: 0, transform: "translateY(-40px) scale(.9)", offset: offset + width }, { opacity: 0 }]);
  });

  // Give, an 8 s round: the coin jumps from place to place in the jar; each landing puts a house up.
  play(give, $("#heroCoin"), [spot(0, 0, 0), spot(12, -22, 0.045, 1, 0, DOWN), spot(28, 80, 0.105, 0.56), spot(28, 84, 0.106, 0.5, 0, "linear", 0),
    spot(0, 30, 0.6, 0.1, 0, "linear", 0), spot(0, -16, 0.66, 1.12, 0, DOWN), spot(0, 5, 0.72, 1, 0, UP), spot(0, -4, 0.76, 1, 0, SOFT), spot(0, 5, 0.88, 1, 0, SOFT), spot(0, 0, 1)]);
  spin(give, $("#heroCoin img"), [[0, 0], [0.02, 0], [0.105, 180], [0.6, 180], [0.7, 360], [1, 360]]);
  play(give, $("#drop"), [[446, 112, 0, 0, "linear", 1, 0], [446, 112, 0.104, 0, "linear", 1, 0], [446, 112, 0.105, 0, DOWN], [491, 226, 0.15, 90, UP], [456, 194, 0.18, 150, DOWN],
    [417, 248, 0.21, 220, UP], [400, 226, 0.24, 270, DOWN], [386, 296, 0.27, 330, UP], [456, 236, 0.31, 420, DOWN], [530, 286, 0.35, 520, UP], [494, 256, 0.385, 600, DOWN],
    [455, 316, 0.42, 700, "linear", 0.8], [455, 322, 0.435, 720, "linear", 0.2, 0], [446, 112, 1, 0, "linear", 1, 0],
  ].map(([x, y, offset, turned, easing, scale, opacity]) => spot(x - 24, y - 24, offset, scale, turned, easing, opacity)));
  for (const [name, offset] of [["school", 0.15], ["palm4", 0.165], ["palm3", 0.18], ["house2", 0.21], ["palm2", 0.225], ["house1", 0.27], ["palm1", 0.285], ["house3", 0.35], ["goat", 0.37], ["family", 0.42]])
    play(give, $(`#v-${name}`), [{ transform: "none" }, { transform: "none", offset: 0.02 }, { transform: "scale(0)", offset: 0.05 }, { transform: "scale(0)", offset, easing: UP },
      { transform: "scale(1.16, 1.26)", offset: offset + 0.018 }, { transform: "scale(1.06, .88)", offset: offset + 0.036 }, { transform: "none", offset: offset + 0.055 }, { transform: "none" }]);
  play(give, $("#jar"), [{ transform: "none" }, ...[[0.15, 1], [0.21, -1], [0.27, -1], [0.35, 1], [0.42, 0]].flatMap(([offset, side]) => [
    { transform: "none", offset: offset - 0.002 }, { transform: `translateY(.5cqw) rotate(${side * 1.1}deg)`, offset: offset + 0.012 },
    { transform: `rotate(${side * -0.5}deg)`, offset: offset + 0.03 }, { transform: "none", offset: offset + 0.045 }]), { transform: "none" }]);
  play(give, $("#romeo"), [{ transform: "none" }, { transform: "none", offset: 0.59 }, { transform: "rotate(-2.4deg)", offset: 0.62, easing: UP },
    { transform: "rotate(1.6deg)", offset: 0.66 }, { transform: "none", offset: 0.72 }, { transform: "none" }]);
  hearts(give, $("#h1"), 0.43, 0.17);

  // Send, a 15 s round: six cities pass under the plane; when @juliet is under it, the coin drops into her hands.
  play(send, row, [{ transform: "translateX(0)" }, { transform: `translateX(-${u(LEN)})` }]);
  play(send, $("#sendCoin"), [spot(0, 0, 0), spot(0, 0, hit - 0.06, 1, 0, UP), spot(6, -14, hit - 0.042, 1, 0, DOWN), spot(0, 112, hit, 0.82), spot(0, 112, hit + 0.0005, 0.82, 0, "linear", 0),
    spot(0, 0, hit + 0.12, 0.1, 0, "linear", 0), spot(0, 0, hit + 0.14, 1.15), spot(0, 0, hit + 0.155), spot(0, 0, 1)]);
  spin(send, $("#sendCoin img"), [[0, 0], [hit - 0.055, 0], [hit, 360], [1, 360]]);
  play(send, $(".got", cities), [{ opacity: 0 }, { opacity: 0, offset: hit }, { opacity: 1, offset: hit + 0.0005 }, { opacity: 1 }]);
  for (const element of $$(".juliet, .shirt, .got", cities))
    play(send, element, [{ translate: "0 0" }, { translate: "0 0", offset: hit - 0.02, easing: UP }, { translate: `0 -${u(14)}`, offset: hit, easing: DOWN }, { translate: "0 0", offset: hit + 0.018, easing: UP },
      { translate: `0 -${u(18)}`, offset: hit + 0.036, easing: DOWN }, { translate: "0 0", offset: hit + 0.054 }, { translate: "0 0" }]);
  hearts(send, $("#h2"), hit, 0.09);
  play(send, $("#flyer"), Array.from({ length: 11 }, (_, i) => ({ transform: i % 2 ? "translateY(-1.3cqw) rotate(-1.6deg)" : "translateY(.7cqw) rotate(1.2deg)", offset: i / 10, easing: SOFT })));
  for (const animation of send) animation.currentTime = Math.max(0, hit * SEND - 4200);
  new IntersectionObserver(([entry]) => {
    hs.classList.toggle("still", !entry.isIntersecting);
    for (const animation of [...give, ...send]) { if (entry.isIntersecting) animation.play(); else animation.pause(); }
  }).observe(hs);

  // ---- A drawing is a link: it answers first, then landing.js opens its page as it does for every link ------------------
  function doodle(kind, start) {
    const link = $(`.doo[data-doo="${kind}"]`);
    let until = 0, leaving = 0;
    // Hover, focus or tap plays the answer; `start` says how long it takes, in ms.
    const answer = () => { const now = performance.now(); if (now >= until) until = now + start(); return until - now; };
    link.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") answer(); });
    link.addEventListener("focus", () => { if (link.matches(":focus-visible")) answer(); });
    // On the way down, before landing.js hears it on the link. A second tap does not wait.
    link.parentElement.addEventListener("click", (event) => {
      if (!link.contains(event.target) || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (leaving) { clearTimeout(leaving); leaving = 0; return; }
      event.preventDefault();
      event.stopPropagation();
      leaving = setTimeout(() => link.click(), Math.min(750, answer()));
    }, true);
  }
  // The coin drops now; the plane hurries to her.
  doodle("give", () => { for (const animation of give) animation.currentTime = GIVE * 0.03; return 1500; });
  let slowDown = 0;
  doodle("send", () => {
    const left = (hit + 1.02 - (send[0].currentTime % SEND) / SEND) % 1, rate = Math.max(2, left * SEND / 1500);
    const speed = (value) => { for (const animation of send) animation.updatePlaybackRate(value); };
    speed(rate);
    clearTimeout(slowDown);
    slowDown = setTimeout(() => speed(1), left * SEND / rate);
    return 700;
  });
})();

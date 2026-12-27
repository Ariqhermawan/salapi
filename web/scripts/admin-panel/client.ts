// The admin panel's one script, on top of pages that work without it. Built into public/admin-panel.js by ./build.mjs.
// Figures roll with number-flow (https://github.com/barvian/number-flow, MIT). The burst on a button and the light that
// follows the pointer over a card are React Bits' ClickSpark and SpotlightCard (https://github.com/DavidHDev/react-bits,
// MIT + Commons Clause, components/ui/react-bits/LICENSE.md) without React.
import NumberFlow from "number-flow";
import { sparkAt } from "../../components/ui/react-bits/spark.ts";

/** A page as the server wrote it. Never on screen itself: what is there is a copy. */
type Page = { title: string; main: HTMLElement; side: Element | null; ok: boolean };
const root = document.documentElement, calm = matchMedia("(prefers-reduced-motion: reduce)");
const main = () => document.querySelector<HTMLElement>("main#isi")!;
const pageOf = (doc: Document, ok = true): Page => ({ title: doc.title, main: doc.querySelector<HTMLElement>("main#isi")!, side: doc.querySelector(".side"), ok });
/** The address of a page: without its hash, and without the `fresh` that only asks the server to read again. */
function address(url: string): string { const at = new URL(url, location.href); at.hash = ""; at.searchParams.delete("fresh"); return at.href; }
const asked = (url: string, name: string) => new URL(url).searchParams.get(name);
/** Two addresses with the same place are one page with another filter. */
const placeOf = (url: string, { side }: Page) => [side?.querySelector("nav a[aria-current]")?.getAttribute("href"), ...["section", "user", "move", "receipt", "report"].map(name => asked(url, name))].join();
const jump = (top: number) => scrollTo({ top, behavior: "instant" });

// ── what the script itself has to say ──
const note = document.createElement("p"), bar = document.createElement("div");
note.id = "said"; note.className = "sr"; note.setAttribute("role", "status"); bar.id = "loading";
/** For a screen reader, and `seen` by everyone when something went wrong. It stays until the next page. */
function say(text: string, seen = false) { note.className = seen ? "on" : "sr"; note.textContent = text; }

// ── figures ──
const figures = new Map<string, number>();
/** Rolls each figure in view from what it last said under the same name. For the eye only: the server's own text is back when it is done. */
function roll() {
  if (calm.matches || document.hidden) return;
  const due = [...main().querySelectorAll<HTMLElement>(".nf[data-n]")].flatMap(spot => {
    const text = spot.textContent!.trim(), [, before, digits, after] = text.match(/^([^\d−-]{0,3})([−-]?[\d.]+(?:,\d+)?)(%?)$/) ?? [], key = spot.dataset.n!;
    if (!digits || spot.firstElementChild) return [];
    const plain = digits.replace("−", "-"), value = Number(plain.replaceAll(".", "").replace(",", ".")), from = figures.get(key) ?? 0, places = plain.split(",")[1]?.length ?? 0, { top, bottom } = spot.getBoundingClientRect();
    const format = { minimumFractionDigits: places, maximumFractionDigits: places };
    figures.set(key, value);
    // A number too long to be drawn to the last digit stays as it is written.
    return from === value || bottom < 0 || top > innerHeight || new Intl.NumberFormat("id-ID", format).format(value) !== plain ? [] : [{ spot, text, before, after, value, from, format }];
  });
  for (const { spot, text, before, after, value, from, format } of due) {
    const flow = new NumberFlow(), done = () => { if (flow.parentNode === spot) spot.textContent = text; };
    Object.assign(flow, { locales: "id-ID", format, numberPrefix: before, numberSuffix: after, transformTiming: { duration: 700, easing: "cubic-bezier(.22,1,.36,1)" } });
    flow.addEventListener("animationsfinish", done);
    spot.replaceChildren(flow); flow.update(from);
    requestAnimationFrame(() => { flow.update(value); if (!flow.computedAnimated) done(); });
  }
}

// ── one page into another ──
const copyOf = (node: Node) => document.importNode(node, true);
/** With an input's name and type, so the box somebody types in never becomes the hidden field beside it. */
const kindOf = (node: Node) => node instanceof Element ? `${node.nodeName}#${node.id}.${node.classList[0]} ${node.getAttribute("name")} ${node.getAttribute("type")}` : node.nodeName;
/** Brings `live` from what the server wrote before (`was`) to what it writes `now`. Only what differs is touched: whatever is
 *  typed, open, scrolled to, focused or still moving in the rest stays as it is. `fresh` collects what is new. */
function patch(was: Element, now: Element, live: Element, fresh: Element[]) {
  if (was.isEqualNode(now)) return;
  // A card that stays minimised is the reader's own: an answer asked for before their click never opens or closes it.
  const theirs = (name: string) => name === "open" && live.matches("[data-fold]");
  for (const { name } of was.attributes) if (!now.hasAttribute(name) && !theirs(name)) live.removeAttribute(name);
  for (const { name, value } of now.attributes) if (was.getAttribute(name) !== value && !theirs(name)) live.setAttribute(name, value);
  const old = [...was.childNodes], here = [...live.childNodes], next = [...now.childNodes];
  // A figure, or something a browser add-on (a translator) took apart: as a whole.
  if (live.matches(".nf") || old.length !== here.length) return live.replaceChildren(...next.map(copyOf));
  // The longest row of parts both have, so a part that came in or went away leaves the others where they are.
  const a = old.map(kindOf), b = next.map(kindOf), rest = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length; i--;) for (let j = b.length; j--;) rest[i][j] = a[i] === b[j] ? rest[i + 1][j + 1] + 1 : Math.max(rest[i + 1][j], rest[i][j + 1]);
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    const part = next[j];
    if (i < a.length && a[i] === b[j]) {
      if (part instanceof Element) patch(old[i] as Element, part, here[i] as Element, fresh); else if (old[i].nodeValue !== part.nodeValue) here[i].nodeValue = part.nodeValue;
      i++; j++;
    } else if (i < a.length && (j === b.length || rest[i + 1][j] >= rest[i][j + 1])) here[i++].remove();
    else { const added = copyOf(part); live.insertBefore(added, here[i] ?? null); if (added instanceof Element) fresh.push(added); j++; }
  }
}
const charts = () => [...main().querySelectorAll<HTMLElement>(".bars[id]")].map(chart => [chart.id, [...chart.querySelectorAll<HTMLElement>(".stack")]] as const);
const tallness = (stack: HTMLElement) => stack.getBoundingClientRect().height;

/** What is on screen: its address, and the page as the server wrote it. */
let shown = address(location.href), page: Page;
/** Puts `next` in place. `same`: the same page with another filter, or (`quiet`) with newer figures. `back`: a page that was here before. */
function put(next: Page, same: boolean, quiet: boolean, back: boolean) {
  const held = document.activeElement as HTMLElement | null, top = held?.getBoundingClientRect().top ?? 0, menu = held?.closest("nav")?.getAttribute("aria-label"), more = !!held?.closest(".mr");
  if (next.side && page.side) patch(page.side, next.side, document.querySelector(".side")!, []);
  document.title = next.title;
  if (!same) {
    main().replaceWith(copyOf(next.main)); page = next;
    // The menu of a phone lies over the page it opened.
    document.querySelector(".phone-nav[open]")?.removeAttribute("open");
    dress(); return main().focus({ preventScroll: true });
  }
  const before = new Map(charts().map(([id, all]) => [id, all.map(tallness)])), fresh: Element[] = [];
  patch(page.main, next.main, main(), fresh); page = next;
  // A field says what the page was filtered by. Not the one that is being typed in, unless this is the way back, and never a form that sends something.
  if (!quiet) for (const form of main().querySelectorAll("form")) if (asks(form) && (back || !(held?.matches("input,select,textarea") && form.contains(held)))) form.reset();
  // Newer figures for the page that is here come in without a show.
  if (quiet) for (const part of fresh) for (const move of part.getAnimations({ subtree: true })) if (move.timeline === document.timeline) move.finish();
  if (!calm.matches) for (const [id, all] of charts()) {
    const was = before.get(id);
    if (was) all.forEach((stack, i) => {
      for (const move of stack.getAnimations()) move.finish();
      const height = tallness(stack), from = was.length === all.length ? was[i] : 0;
      if (height && Math.abs(from - height) > .5) stack.animate([{ transform: `scaleY(${from / height})` }, { transform: "none" }], { duration: 480, delay: Math.min(i * 18, 300), easing: "cubic-bezier(.34,1.3,.64,1)", fill: "backwards" });
    });
  }
  // More of a list ("Tampilkan 20 lagi") is read on from its first new part, which stands where the link was.
  const first = more ? fresh.find(part => part.matches("li"))?.querySelector<HTMLElement>("a[href]") : null;
  if (first) first.focus({ preventScroll: true });
  // What was pressed stays under the pointer when the text above it grew or shrank. The browser's own anchor would add its move to this one.
  else if (held?.isConnected) {
    if (main().contains(held) && top >= 0 && top <= innerHeight) {
      // A list that scrolls by itself moves first, then the page for what is left.
      const moved = () => held.getBoundingClientRect().top - top, list = held.closest<HTMLElement>(".scroll,.tall"), boxes = list ? [list, root] : [root];
      for (const box of boxes) box.style.overflowAnchor = "none";
      if (list) list.scrollTop += moved();
      scrollBy({ top: moved(), behavior: "instant" });
      requestAnimationFrame(() => requestAnimationFrame(() => { for (const box of boxes) box.style.overflowAnchor = ""; }));
    }
  }
  // The place the keyboard was in, else the page itself, so a screen reader goes on from there.
  else if (held) ((held.id ? document.getElementById(held.id) : null) ?? (menu ? main().querySelector<HTMLElement>(`nav[aria-label="${CSS.escape(menu)}"] a[aria-current]`) : null) ?? main()).focus({ preventScroll: true });
  dress(quiet);
}

// ── asking ──
const recent = new Map<string, { at: number; page: Promise<Page> }>();
/** The page at `url`, asked for at most once in 6 seconds unless it must be read `again`. */
function ask(url: string, again = false): Promise<Page> {
  for (const [key, { at }] of recent) if (Date.now() - at > 6_000) recent.delete(key);
  const key = address(url), hit = recent.get(key), to = new URL(key);
  if (hit && !again) return hit.page;
  if (again) to.searchParams.set("fresh", "1");
  const answered = fetch(to, { credentials: "same-origin", headers: { Accept: "text/html" } }).then(async answer => {
    const read = answer.headers.get("content-type")?.startsWith("text/html") && pageOf(new DOMParser().parseFromString(await answer.text(), "text/html"), answer.ok);
    // Signed out, a file, or no page of the panel at all: the browser itself goes there and says so.
    if (!read || !read.main) throw new Error("not a page of the panel");
    return read;
  });
  recent.set(key, { at: Date.now(), page: answered });
  answered.catch(() => { if (recent.get(key)?.page === answered) recent.delete(key); });
  return answered;
}

/** The part a # names, opened when its card is minimised. That is for now: only a click on the card itself is remembered. */
function unfold(hash: string): HTMLElement | null {
  const target = hash ? document.getElementById(hash.slice(1)) : null, card = target?.closest("details");
  if (card && !card.open) { card.dataset.now = "true"; card.open = true; }
  return target;
}
addEventListener("hashchange", () => unfold(location.hash));
let turn = 0, landed = 0, pause = 0, read = Date.now();
const STALE = "Angka terbaru belum bisa dibaca. Yang tampil adalah catatan terakhir.";
/** Everything on it was read, from the table and from Stellar (`data-partial`: lib/admin-money-view.ts). */
const whole = ({ ok, main }: Page) => ok && !main.dataset.live && !main.querySelector("[data-partial]");
/** Opens `url` without a reload. `again`: the server reads it once more. `quiet`: newer figures for the page that is already here. */
async function go(url: string, { push = true, y, again = false, quiet = false }: { push?: boolean; y?: number; again?: boolean; quiet?: boolean } = {}) {
  const mine = ++turn, wait = quiet ? 0 : window.setTimeout(() => root.classList.add("busy"), 140), to = address(url), { hash } = new URL(url, location.href);
  if (!quiet) clearTimeout(pause);
  try {
    const next = await ask(url, again);
    if (mine !== turn) return;
    // A whole page is not swapped for one with holes in it because Stellar did not answer this once.
    if (quiet && (!next.ok || whole(page) && !whole(next))) throw new Error("could not be read");
    const same = quiet || placeOf(to, next) === placeOf(shown, page), turned = ["page", "offset"].some(name => asked(to, name) !== asked(shown, name));
    if (push && to !== shown) { keep(); history.pushState({ y: 0 }, "", to + hash); }
    const show = () => {
      if (mine !== turn) return;
      put(next, same, quiet, y !== undefined); shown = to; read = Date.now();
      // Newer figures take back only what they made wrong. Any other warning stays until the next page.
      if (quiet) { if (note.textContent === STALE) say(""); return; }
      say(same ? next.main.querySelector("h1")?.textContent ?? "" : "");
      const target = unfold(hash), box = target?.getBoundingClientRect();
      if (y !== undefined) jump(y);
      // Another page of a list starts at its top. A filter leaves the page where it is, unless what it changed is out of sight.
      else if (target && box && (!same || turned || box.top > innerHeight || box.bottom < 0)) target.scrollIntoView({ block: "start", behavior: "instant" });
      else if (!same || turned) jump(0);
    };
    if (same || calm.matches || document.hidden || !document.startViewTransition) show();
    else { const change = document.startViewTransition(show); change.ready.catch(() => {}); await change.updateCallbackDone; }
  } catch {
    if (mine !== turn) return;
    if (!quiet) return location.assign(url);
    for (const spot of main().querySelectorAll<HTMLElement>("[data-failed]")) spot.textContent = spot.dataset.failed!;
    if (note.textContent !== STALE) say(STALE, true);
  } finally { clearTimeout(wait); if (mine === turn) { landed = mine; root.classList.remove("busy"); } }
}
/** Somebody typed or chose something in a form that sends it, or it came back refused with what they had typed. */
const filling = () => [...main().querySelectorAll("form")].some(form => !asks(form) && [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=hidden]),textarea")]
  .some(field => field.type === "radio" || field.type === "checkbox" ? (field as HTMLInputElement).checked !== (field as HTMLInputElement).defaultChecked : field.value !== ""));
/** A page of money left open is read again every minute it is in view, and at once when somebody comes back to it. Never over
 *  something that is still being asked (the last click wins), nor under somebody who is filling in a form. */
const MINUTE = 60_000;
function refresh() {
  if (document.hidden || landed !== turn || Date.now() - read < MINUTE - 1_000 || !main()?.querySelector(".stamp") || filling()) return;
  read = Date.now(); void go(shown, { push: false, again: true, quiet: true });
}
setInterval(refresh, MINUTE / 4); document.addEventListener("visibilitychange", refresh);

// ── the way back ──
/** Remembers how far the page in place is scrolled. While another address is still being read, its entry is left alone. */
function keep() { if (address(location.href) === shown) history.replaceState({ y: scrollY }, ""); }
const yOf = (state: unknown) => (state as { y?: number } | null)?.y;
let resting = 0;
addEventListener("scroll", () => { clearTimeout(resting); resting = window.setTimeout(keep, 150); }, { passive: true });
addEventListener("popstate", ({ state }) => {
  const y = yOf(state);
  // Only the part behind the # changed: the browser went there itself.
  if (address(location.href) !== shown) void go(location.href, { push: false, y: y ?? 0 }); else if (y !== undefined) jump(y);
});

// ── links ──
/** The address of a link this script may open itself: a page of the panel, in this tab. A download is never one. */
function linkAt(target: EventTarget | null): string | null {
  const link = target instanceof Element ? target.closest("a[href]") : null;
  if (!link || link.hasAttribute("target") || link.hasAttribute("download")) return null;
  const to = new URL(link.getAttribute("href")!, location.href);
  return to.origin !== location.origin || to.pathname !== "/" || to.searchParams.has("format") || to.hash && to.search === location.search ? null : to.href;
}
document.addEventListener("click", event => {
  const target = event.target as Element, copy = target.closest<HTMLElement>("[data-copy]");
  if (copy) return void (async () => navigator.clipboard.writeText(copy.dataset.copy!))().then(() => { sparkAt(copy, { color: "#7aa2ff" }); return "Tersalin"; }, () => "Gagal").then(told => {
    copy.textContent = told; say(told); setTimeout(() => { copy.textContent = "Salin"; }, 1_600);
  });
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = linkAt(target), pressed = target.closest(".button,.pick a");
  if (pressed) sparkAt(pressed, { color: "#9db8ff", radius: 12, size: 7 });
  // A link to the page that is already here ("Baca ulang") reads it again.
  if (url) { event.preventDefault(); void go(url, { again: address(url) === shown || asked(url, "fresh") !== null }); }
});
let near = 0;
/** A link of the menu, a period or a filter that the pointer or the keyboard rests on is asked for before it is pressed. Never a
 *  bar or a name: a hover is how their words are read, and each page costs the server a handful of reads. A finger is already
 *  pressing, or only scrolls. */
for (const kind of ["pointerover", "focusin"] as const) document.addEventListener(kind, event => {
  clearTimeout(near);
  const url = (event as PointerEvent).pointerType !== "touch" && (event.target as Element).closest?.(".side,.pick,.active-filters") ? linkAt(event.target) : null;
  if (url && address(url) !== shown && asked(url, "fresh") === null) near = window.setTimeout(() => { ask(url).catch(() => {}); }, 65);
}, { passive: true });

// ── forms that only ask ──
const actionOf = (form: HTMLFormElement) => new URL(form.getAttribute("action") ?? "", location.href);
/** By its attributes: a field named "method" or "action" hides the form's own. */
const asks = (form: HTMLFormElement) => form.getAttribute("method")?.toLowerCase() !== "post" && actionOf(form).pathname === "/";
/** What was typed into a form that sends it (`data-keep`) is held for the one page that comes next. */
const TYPED = "admin-typed";
document.addEventListener("submit", event => {
  const form = event.target as HTMLFormElement, typed = form.querySelector<HTMLInputElement>("[data-keep]")?.value;
  if (typed && !event.defaultPrevented) try { sessionStorage.setItem(TYPED, typed); } catch { /* A browser that keeps nothing: it is typed again. */ }
  if (event.defaultPrevented || !asks(form)) return;
  const url = actionOf(form);
  url.search = new URLSearchParams([...new FormData(form, event.submitter)].flatMap(([name, value]) => typeof value === "string" && value.trim() ? [[name, value.trim()]] : [])).toString();
  if (url.searchParams.has("format")) return;
  event.preventDefault(); void go(url.href);
});
/** Filters apply by themselves. A month and a range of days are alternatives: choosing one clears the other. Chromium says
 *  "change" on every arrow key in a closed list and on every typed part of a date, so those wait a moment, and a date that is
 *  not finished ("0002") is never sent. */
document.addEventListener("change", event => {
  const field = event.target as HTMLInputElement, { form, type, name, value } = field;
  if (!form?.matches("form.filters,form[data-now]") || !asks(form)) return;
  clearTimeout(pause);
  if (field.validity.badInput || type === "date" && value && !/^20\d\d-/.test(value)) return;
  for (const other of type === "date" ? ["month"] : name === "month" ? ["from", "to"] : []) { const at = form.elements.namedItem(other); if (at) (at as HTMLInputElement).value = ""; }
  if (type === "search") form.requestSubmit(); else pause = window.setTimeout(() => form.requestSubmit(), 700);
});
/** The cross in a search field. */
document.addEventListener("search", event => { const { value, form } = event.target as HTMLInputElement; if (!value) form?.requestSubmit(); }, true);

// ── cards that stay minimised ──
let saving: Promise<unknown> = Promise.resolve();
document.addEventListener("toggle", event => {
  const card = event.target as HTMLDetailsElement, { fold: id, now } = card.dataset, open = String(card.open);
  if (!id || now === open) return;
  card.dataset.now = open; recent.clear();
  // One after another: the server adds each to what it has.
  saving = saving.then(async () => {
    const { ok } = await fetch("/?section=folds", { method: "POST", credentials: "same-origin", keepalive: true, body: new URLSearchParams({ id, open: open === "true" ? "1" : "0" }) });
    if (!ok) throw new Error("not saved");
  }).catch(() => say("Pilihan ini belum tersimpan. Saat dibuka lagi, kartunya kembali seperti semula.", true));
}, true);

document.addEventListener("pointermove", event => {
  const card = event.target instanceof Element ? event.target.closest<HTMLElement>(".spot") : null, box = card?.getBoundingClientRect();
  if (card && box) { card.style.setProperty("--mx", `${event.clientX - box.left}px`); card.style.setProperty("--my", `${event.clientY - box.top}px`); }
}, { passive: true });

/** What the page in place needs from the script. `data-live`: the server answered from what it had stored, so it is read again behind it. */
function dress(quiet = false) {
  const here = main();
  for (const card of here.querySelectorAll<HTMLDetailsElement>("[data-fold]")) card.dataset.now = String(card.open);
  for (const button of here.querySelectorAll<HTMLElement>("[data-copy]")) button.hidden = false;
  for (const form of here.querySelectorAll<HTMLFormElement>("form.filters")) if (asks(form)) { const act = form.querySelector<HTMLElement>(".filter-actions"), button = act?.querySelector("button"); if (act && button) { button.hidden = true; act.hidden = !act.querySelector("a"); } }
  roll();
  // On a phone the menu and the filters are lines that scroll: what is chosen is in view. Newer figures leave them where they are.
  if (!quiet) for (const line of [document.querySelector(".main-nav"), ...here.querySelectorAll(".pick,.sorts")]) {
    const box = line?.getBoundingClientRect(), now = line?.querySelector("[aria-current]")?.getBoundingClientRect();
    if (box && now) line!.scrollLeft += now.right > box.right ? now.right - box.right + 24 : now.left < box.left ? now.left - box.left - 24 : 0;
  }
  if (here.dataset.live) void go(here.dataset.live, { push: false, again: true, quiet: true });
}
if (main()) {
  // As the server wrote it, before anything here touches it.
  const { title, main: whole, side } = pageOf(document), y = yOf(history.state);
  page = { title, main: whole.cloneNode(true) as HTMLElement, side: side ? side.cloneNode(true) as Element : null, ok: true };
  document.body.append(bar, note);
  history.scrollRestoration = "manual"; history.replaceState({ y: y ?? scrollY }, "", shown + location.hash);
  if (y) jump(y);
  // Its form came back open: it was not saved, so the words are still needed.
  try {
    const typed = sessionStorage.getItem(TYPED), field = main().querySelector<HTMLInputElement>("details[open] [data-keep]");
    sessionStorage.removeItem(TYPED);
    if (typed && field && !field.value) field.value = typed;
  } catch { /* A browser that keeps nothing. */ }
  dress();
}

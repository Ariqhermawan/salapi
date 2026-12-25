// The admin panel's one script, on top of pages that work without it. Built into public/admin-panel.js by ./build.mjs.
// Figures roll with number-flow (https://github.com/barvian/number-flow, MIT). The burst on a button and the light that
// follows the pointer over a card are React Bits' ClickSpark and SpotlightCard (https://github.com/DavidHDev/react-bits,
// MIT + Commons Clause, components/ui/react-bits/LICENSE.md) without React.
import NumberFlow from "number-flow";
import { sparkAt } from "../../components/ui/react-bits/spark.ts";

type Page = { title: string; main: HTMLElement; menu: (string | null)[]; url: string };
const root = document.documentElement, calm = matchMedia("(prefers-reduced-motion: reduce)");
const main = () => document.querySelector<HTMLElement>("main#isi");
const sectionOf = (url: string) => { const params = new URL(url, location.href).searchParams; return params.get("section") ?? (params.has("user") ? "user" : ""); };

// ── figures ──
const figures = new Map<string, number>();
const valueOf = (text: string) => /^[−-]?[\d.]+(,\d+)?$/.test(text) ? Number(text.replace("−", "-").replaceAll(".", "").replace(",", ".")) : NaN;
/** Draws every figure with number-flow, from what it last said under the same name. For the eye only: the text came from the server. */
function roll(scope: ParentNode) {
  for (const spot of scope.querySelectorAll<HTMLElement>(".nf[data-n]")) {
    const text = spot.textContent!.trim(), value = valueOf(text), key = spot.dataset.n!;
    if (!Number.isFinite(value) || spot.firstElementChild) continue;
    const places = text.split(",")[1]?.length ?? 0, flow = document.createElement("number-flow") as NumberFlow;
    flow.locales = "id-ID"; flow.format = { minimumFractionDigits: places, maximumFractionDigits: places };
    flow.transformTiming = { duration: 700, easing: "cubic-bezier(.22,1,.36,1)" };
    const from = figures.get(key) ?? 0; figures.set(key, value);
    spot.replaceChildren(flow); flow.update(calm.matches ? value : from);
    if (!calm.matches) requestAnimationFrame(() => flow.update(value));
  }
}

// ── pages without a reload ──
const kept = new Map<string, { at: number; page: Promise<Page> }>();
function ask(url: string): Promise<Page> {
  const hit = kept.get(url);
  if (hit && Date.now() - hit.at < 6_000) return hit.page;
  const page = fetch(url, { credentials: "same-origin", headers: { Accept: "text/html" } }).then(async answer => {
    const doc = new DOMParser().parseFromString(await answer.text(), "text/html"), next = doc.querySelector<HTMLElement>("main#isi");
    // Signed out, or no panel page at all: the browser itself goes there and says so.
    if (!next) throw new Error("not a page of the panel");
    return { title: doc.title, main: next, menu: [...doc.querySelectorAll(".side nav a")].map(link => link.getAttribute("aria-current")), url };
  });
  kept.set(url, { at: Date.now(), page });
  page.catch(() => kept.delete(url));
  if (kept.size > 30) kept.delete(kept.keys().next().value!);
  return page;
}
const heights = (scope: ParentNode) => new Map([...scope.querySelectorAll<HTMLElement>(".bars[id]")].map(chart => [chart.id, [...chart.querySelectorAll<HTMLElement>(".stack")].map(bar => bar.getBoundingClientRect().height)]));

/** Puts the page in place. `same`: it is the same section with another filter, so what stays the same does not move. */
function put(page: Page, same: boolean) {
  const old = main()!, next = document.importNode(page.main, true);
  const before = same ? heights(old) : null, open = new Map([...old.querySelectorAll<HTMLDetailsElement>("details[id]")].map(item => [item.id, item.open]));
  const held = document.activeElement, spot = held && old.contains(held) ? { nav: held.closest("nav")?.getAttribute("aria-label"), id: held.id, name: held.getAttribute("name") } : null;
  if (same) next.classList.add("still");
  old.replaceWith(next); document.title = page.title;
  document.querySelectorAll(".side nav a").forEach((link, i) => { const now = page.menu[i]; if (now) link.setAttribute("aria-current", now); else link.removeAttribute("aria-current"); });
  if (same) for (const item of next.querySelectorAll<HTMLDetailsElement>("details[id]:not([data-fold])")) if (open.has(item.id) && !item.hasAttribute("data-as")) item.open = open.get(item.id)!;
  if (before && !calm.matches) for (const chart of next.querySelectorAll<HTMLElement>(".bars[id]")) {
    const was = before.get(chart.id), now = [...chart.querySelectorAll<HTMLElement>(".stack")];
    if (was) now.forEach((bar, i) => { const height = bar.getBoundingClientRect().height, at = was[was.length === now.length ? i : -1] ?? 0; if (height && at !== height) bar.animate([{ transform: `scaleY(${at / height})` }, { transform: "none" }], { duration: 480, delay: Math.min(i * 18, 300), easing: "cubic-bezier(.34,1.3,.64,1)", fill: "backwards" }); });
  }
  dress(next);
  // The place the keyboard was in, else the page itself, so a screen reader starts reading there.
  const back = spot && (spot.id && next.querySelector<HTMLElement>(`#${CSS.escape(spot.id)}`) || spot.nav && next.querySelector<HTMLElement>(`nav[aria-label="${CSS.escape(spot.nav)}"] a[aria-current]`) || spot.name && next.querySelector<HTMLElement>(`[name="${CSS.escape(spot.name)}"]`));
  if (!same || spot) (back || next).focus({ preventScroll: true });
}

let turn = 0;
/** `quiet`: fresh figures for the page that is already here. */
async function go(url: string, { push = true, y, quiet = false }: { push?: boolean; y?: number; quiet?: boolean } = {}) {
  const mine = ++turn, wait = quiet ? 0 : window.setTimeout(() => root.classList.add("busy"), 140), at = location.href;
  try {
    const page = await ask(url);
    if (mine !== turn) return;
    const same = quiet || sectionOf(url) === sectionOf(at), hash = new URL(url, at).hash;
    if (push) { history.replaceState({ y: scrollY }, ""); history.pushState({ y: 0 }, "", url); }
    const show = () => { put(page, same); if (y !== undefined) scrollTo(0, y); else if (hash && !quiet) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }); else if (!same) scrollTo(0, 0); };
    if (!same && !calm.matches && document.startViewTransition) document.startViewTransition(show); else show();
  } catch {
    if (mine === turn && !quiet) location.assign(url);
  } finally { clearTimeout(wait); if (mine === turn) root.classList.remove("busy"); }
}
/** A link this script may open itself: a page of the panel, in this tab. */
function mine(link: HTMLAnchorElement | null): string | null {
  if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin || link.pathname !== "/") return null;
  return link.hash && link.search === location.search ? null : link.href;
}
document.addEventListener("click", event => {
  const target = event.target as Element, link = target.closest?.("a") ?? null, copy = target.closest?.<HTMLElement>("[data-copy]");
  if (copy) return void navigator.clipboard.writeText(copy.dataset.copy!).then(() => { sparkAt(copy, { color: "#7aa2ff" }); copy.textContent = "Tersalin"; setTimeout(() => copy.textContent = "Salin", 1_600); }, () => { copy.textContent = "Gagal"; });
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = mine(link), pressed = target.closest?.(".button,.pick a");
  if (pressed) sparkAt(pressed, { color: "#9db8ff", radius: 12, size: 7 });
  if (url) { event.preventDefault(); void go(url); }
});
for (const kind of ["pointerover", "focusin"] as const) document.addEventListener(kind, event => { const url = mine((event.target as Element).closest?.("a") ?? null); if (url) ask(url).catch(() => {}); }, { passive: true });
addEventListener("popstate", event => void go(location.href, { push: false, y: event.state?.y ?? 0 }));
history.scrollRestoration = "manual";

// ── forms that only ask ──
document.addEventListener("submit", event => {
  const form = event.target as HTMLFormElement;
  if (form.method !== "get" || event.defaultPrevented || new URL(form.action).pathname !== "/") return;
  event.preventDefault(); clearTimeout(pause);
  const url = new URL(form.action);
  url.search = new URLSearchParams([...new FormData(form)].flatMap(([name, value]) => typeof value === "string" && value.trim() ? [[name, value.trim()]] : [])).toString();
  void go(url.href);
});
let pause = 0;
/** Filters apply by themselves. A month and a range of days are alternatives: choosing one clears the other. Chromium says
 *  "change" on every arrow key in a closed list and on every typed part of a date, so those wait a moment, and a date that is
 *  not finished ("0002") is never sent. */
document.addEventListener("change", event => {
  const field = event.target as HTMLInputElement, form = field.form;
  if (!form?.matches("form.filters,form[data-now]")) return;
  const at = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null, later = () => { clearTimeout(pause); pause = window.setTimeout(() => form.requestSubmit(), 700); };
  if (field.type === "date") {
    if (field.validity.badInput || field.value && !/^20\d\d-\d\d-\d\d$/.test(field.value)) return clearTimeout(pause);
    if (at("month")) at("month")!.value = "";
  } else if (field.name === "month") for (const name of ["from", "to"]) if (at(name)) at(name)!.value = "";
  if (field.type === "search") form.requestSubmit(); else later();
});
document.addEventListener("search", event => { const field = event.target as HTMLInputElement; if (!field.value) field.form?.requestSubmit(); }, true);

// ── cards that stay minimised ──
document.addEventListener("toggle", event => {
  const card = event.target as HTMLDetailsElement, id = card.dataset?.fold;
  if (!id || card.dataset.now === String(card.open)) return;
  card.dataset.now = String(card.open); kept.clear();
  void fetch("/?section=folds", { method: "POST", credentials: "same-origin", keepalive: true, body: new URLSearchParams({ id, open: card.open ? "1" : "0" }) }).catch(() => {});
}, true);

document.addEventListener("pointermove", event => {
  const card = (event.target as Element).closest?.<HTMLElement>(".spot");
  if (!card) return;
  const box = card.getBoundingClientRect();
  card.style.setProperty("--mx", `${event.clientX - box.left}px`); card.style.setProperty("--my", `${event.clientY - box.top}px`);
}, { passive: true });

/** What a new page needs from the script. `data-live`: the server answered from what it had stored; this address has it fresh. */
function dress(scope: HTMLElement) {
  for (const card of scope.querySelectorAll<HTMLDetailsElement>("[data-fold]")) card.dataset.now = String(card.open);
  for (const button of scope.querySelectorAll<HTMLElement>("[data-copy]")) button.hidden = false;
  for (const form of scope.querySelectorAll("form.filters")) { const act = form.querySelector<HTMLElement>(".filter-actions"), button = act?.querySelector("button"); if (button) { button.hidden = true; if (!act!.querySelector("a")) act!.hidden = true; } }
  roll(scope);
  if (scope.dataset.live) void go(scope.dataset.live, { push: false, quiet: true });
}
const here = main();
if (here) {
  const bar = document.createElement("div"); bar.id = "loading"; document.body.append(bar);
  dress(here);
}

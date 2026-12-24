// The admin panel's money pages (admin.salapi.app): Ringkasan, Fee masuk (?section=fee-wallets) and Gas fee (?section=gas-fee).
// Pure: the stored ledger, the accounts and the query in, HTML out, script-free like the rest of the panel. The ledger is read
// in lib/server/feeLedger.ts, who is behind a wallet in lib/server/accountSegments.ts. Every amount is a BigInt of base units.
import { renderFeeMoves, FEE_WALLETS, type FeeMoveForm, type FeeMoveProblem, type FeeWalletsData } from "./admin-fee-wallets.ts";
import { runwayDays, type SponsorLimits } from "./admin-gas-fee.ts";
import { html, SafeHtml } from "./admin-html.ts";
import type { Accounts, FeeLedger, Person, Segment } from "./admin-money.ts";
import { accountSegment, activationFunnel, onlyReal as realOf, wibDay, type AdminAuthUser, type Real, type SnapshotState } from "./admin-users.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

export type MoneyData = {
  /** null, either of them: it could not be read, so no figure is shown and the answer is a 503. */
  ledger: FeeLedger | null;
  accounts: Accounts | null;
  /** The ledger is null because its table is not in this database yet: a step to take, not a failure to wait out. */
  noTable?: boolean;
  /** Cause titles by `contractId:campaignId`. One that is missing reads "Cause #N". */
  causes: ReadonlyMap<string, string>;
  now: Date;
  /** Ringkasan: the daily snapshot behind the funnel. null: none yet, undefined: not read. */
  snapshot?: SnapshotState | null;
  /** Gas fee: null when it could not be read. Without it there is no days-left estimate. */
  limits?: SponsorLimits | null;
  /** Fee masuk: moving a wallet's USDC, and what stopped the last Prepare. */
  moves?: FeeWalletsData;
  asked?: { problem?: FeeMoveProblem; form?: FeeMoveForm };
};

// ---------- real accounts only ----------
/** Every headline, flow, chart and list of people takes Real rows, and only onlyReal() makes them. */
export const onlyReal = <T extends { segment: Segment }>(rows: readonly T[]): Real<T>[] => realOf(rows, row => row.segment);

// ---------- words ----------
type FlowKey = "fees" | "gas";
/** The colour class. It follows the kind on every screen and is never handed out by rank. */
type Hue = "tip" | "gift" | "cause" | "donate" | "user" | "etc";
type Kind = { label: string; brief?: string; hue: Hue; phrase: string };
/** `owner`: the team member whose own wallet it is. */
type End = { label: string; address: string; about: string; owner: string | null };
type Flow = { section: "fee-wallets" | "gas-fee"; unit: "USDC" | "XLM"; name: string; heads: readonly [string, string, string]; kinds: Record<string, Kind>; legend: readonly (readonly [Hue, string])[] };
const FLOWS: Record<FlowKey, Flow> = {
  fees: {
    section: "fee-wallets", unit: "USDC", name: "Fee masuk", heads: ["Dari siapa", "Lewat apa", "Ke wallet"],
    kinds: {
      tip: { label: "Tip", hue: "tip", phrase: "lewat tip" },
      gift_tip: { label: "Tip saat donasi", hue: "gift", phrase: "lewat tip saat donasi" },
      cause_withdrawal: { label: "Penarikan cause", hue: "cause", phrase: "lewat penarikan cause" },
      cause_refund: { label: "Refund cause", hue: "cause", phrase: "lewat refund cause" },
      withdrawal_fee: { label: "Biaya tarik", hue: "etc", phrase: "lewat biaya tarik" },
    },
    legend: [["tip", "Tip"], ["gift", "Tip saat donasi"], ["cause", "Penarikan cause"], ["etc", "Biaya tarik"]],
  },
  gas: {
    section: "gas-fee", unit: "XLM", name: "Gas fee", heads: ["Untuk siapa", "Saat apa", "Dibayar dari"],
    kinds: {
      donate: { label: "Donasi", hue: "donate", phrase: "saat berdonasi" },
      claim_username: { label: "Username", hue: "user", phrase: "saat klaim username" },
      vault_gift: { label: "Disaster Vault", hue: "etc", phrase: "saat memberi ke Disaster Vault" },
      send: { label: "Kirim uang", hue: "etc", phrase: "saat mengirim uang" },
      open_account: { label: "Buat akun", hue: "etc", phrase: "saat membuat akun" },
      tip: { label: "Tip", hue: "etc", phrase: "saat memberi tip" },
      trustline: { label: "Aktifkan USDC", brief: "Aktif USDC", hue: "etc", phrase: "saat mengaktifkan USDC" },
      create_cause: { label: "Buat cause", hue: "etc", phrase: "saat membuat cause" },
      post_proof: { label: "Unggah bukti", hue: "etc", phrase: "saat mengunggah bukti" },
      cause_setting: { label: "Atur cause", hue: "etc", phrase: "saat mengatur cause" },
      withdraw: { label: "Cairkan dana", hue: "etc", phrase: "saat mencairkan dana" },
      refund: { label: "Refund cause", hue: "etc", phrase: "saat mengembalikan donasi" },
      claim: { label: "Ambil bagian", hue: "etc", phrase: "saat mengambil bagiannya" },
      other: { label: "Lainnya", hue: "etc", phrase: "saat melakukan hal lain" },
    },
    legend: [["donate", "Donasi"], ["user", "Username"], ["etc", "Lainnya"]],
  },
};
const FEE_ENDS: Record<string, End> = Object.fromEntries(FEE_WALLETS.map(({ id, label, address, about, owner }) => [id, { label, address, about, owner }]));
/** How a row that is not counted is named. Real accounts carry no label. */
const SEGMENT: Record<Segment, string> = { real: "orang asli", team: "akun tim", qa: "akun tes", simulation: "akun simulasi", load_test: "akun load test", salapi: "Salapi", unknown: "tanpa akun" };
const SEGMENT_HEAD: Record<Segment, string> = { real: "Orang asli", team: "Tim", qa: "Akun tes", simulation: "Simulasi", load_test: "Load test", salapi: "Salapi", unknown: "Tanpa akun" };
/** Acts that move no money: the others without an amount say it was not recorded. */
const NO_VALUE = new Set(["claim_username", "open_account", "trustline", "create_cause", "post_proof", "cause_setting", "other"]);
const EXPLORER = "https://stellar.expert/explorer/testnet";
const PAGE = 40, DAY_ROWS = 8;

/** What a page says where it found nothing while the ledger is not complete: that is not a zero. */
const UNREAD = "belum terbaca";

// ---------- amounts and days ----------
const sum = (rows: readonly { u: bigint }[]) => rows.reduce((total, row) => total + row.u, 0n);
const int = (value: number | bigint) => value.toLocaleString("id-ID");
/** [readable, rest]: two decimals, or up to the second digit that counts when the amount is smaller. Nothing is rounded: the rest is printed dimmed. */
function split(units: bigint): [string, string] {
  const abs = units < 0n ? -units : units, whole = abs / 10_000_000n, frac = String(abs % 10_000_000n).padStart(7, "0").replace(/0+$/, "");
  const sign = units < 0n ? "−" : "";
  if (!frac) return [sign + int(whole), ""];
  const cut = whole > 0n ? 2 : Math.max(2, frac.search(/[1-9]/) + 2);
  return [`${sign}${int(whole)},${frac.slice(0, cut).padEnd(2, "0")}`, frac.slice(cut)];
}
const text = (units: bigint) => split(units).join("");
function money(units: bigint, unit?: string): SafeHtml {
  const [head, rest] = split(units);
  return html`<span class="amt">${head}${rest && html`<i>${rest}</i>`}${unit && html` <small>${unit}</small>`}</span>`;
}
/** Rounded to the digits `split` would show first, for the places that have no room for the rest. */
function rounded(units: bigint): string {
  const [head, rest] = split(units);
  if (!rest) return head;
  const step = 10n ** BigInt(7 - head.split(",")[1].length);
  return split((units + step / 2n) / step * step)[0];
}
/** The headline figure: the readable digits only, the exact ones in the sum beside it. */
const about = (units: bigint, unit: string) => html`<span class="amt" title="${text(units)} ${unit}">${rounded(units)} <small>${unit}</small></span>`;
/** All seven decimals, so a column of them adds up by eye. */
function exact(units: bigint): SafeHtml {
  const all = `${int(units / 10_000_000n)},${String(units % 10_000_000n).padStart(7, "0")}`, cut = Math.max(all.indexOf(",") + 3, all.replace(/0+$/, "").length);
  return html`<span class="amt">${all.slice(0, cut)}${cut < all.length && html`<i>${all.slice(cut)}</i>`}</span>`;
}
/** The drawing has no room for the rest from 10,000 up. The titles and the tables have it. */
const drawnMoney = (units: bigint, unit?: string) => units < 100_000_000_000n ? money(units, unit) : html`<span class="amt">${rounded(units)}${unit && html` <small>${unit}</small>`}</span>`;
const nodeMoney = (units: bigint) => html`<span class="roomy">${drawnMoney(units)}</span><span class="tight amt">${rounded(units)}</span>`;
const listed = (names: readonly string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} dan ${names.at(-1)}`;
const DAY = 86_400_000;
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`), msDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayFormat = (options: Intl.DateTimeFormatOptions) => { const format = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", ...options }); return (day: string) => format.format(new Date(dayMs(day))); };
const short = dayFormat({ day: "numeric", month: "short" }), long = dayFormat({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const month = dayFormat({ month: "short", year: "numeric" }), weekday = dayFormat({ weekday: "long" }), dated = dayFormat({ day: "numeric", month: "short", year: "numeric" });
const CLOCK = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const moment = (iso: string) => `${dated(wibDay(iso))}, ${CLOCK.format(new Date(iso))} WIB`;
const span = (a: string, b: string) => a === b ? short(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} sampai ${short(b)}` : `${short(a)} sampai ${short(b)}`;
const brief = (value: string) => `${value.slice(0, 4)}…${value.slice(-4)}`;

// ---------- query ----------
type By = "hari" | "minggu" | "bulan";
type Query = { key: FlowKey | ""; from: string; to: string; by: By; src: string; wallet: string; who: string; page: number };
/** Whatever does not fit is dropped, never an error page. */
function readQuery(params: URLSearchParams): Query {
  const get = (name: string) => (params.get(name) ?? "").trim();
  const key = (["fees", "gas"] as const).find(flow => FLOWS[flow].section === get("section")) ?? "", kinds = key ? FLOWS[key].kinds : {}, by = get("by");
  const date = (name: string) => /^20\d\d-\d\d-\d\d$/.test(get(name)) && Number.isFinite(dayMs(get(name))) ? get(name) : "";
  let from = date("from"), to = date("to");
  if (from && to && from > to) [from, to] = [to, from];
  return {
    key, from, to, by: by === "minggu" || by === "bulan" ? by : "hari",
    src: Object.hasOwn(kinds, get("src")) ? get("src") : "", wallet: key === "fees" && Object.hasOwn(FEE_ENDS, get("wallet")) ? get("wallet") : "",
    who: get("who").replace(/^@/, "").slice(0, 60), page: /^\d{1,4}$/.test(get("page")) ? Math.max(1, Number(get("page"))) : 1,
  };
}
/** Any change but the page itself starts the history at page 1. */
function href(q: Query, patch: Partial<Query> = {}, anchor = ""): string {
  const next = { ...q, page: 1, ...patch }, params = new URLSearchParams();
  if (next.key) params.set("section", FLOWS[next.key].section);
  for (const name of ["src", "who", "wallet", "from", "to"] as const) if (next[name]) params.set(name, next[name]);
  if (next.by !== "hari") params.set("by", next.by);
  if (next.page > 1) params.set("page", String(next.page));
  return `/${params.size ? `?${params}` : ""}${anchor && `#${anchor}`}`;
}
const CLEAR = { src: "", who: "", wallet: "", from: "", to: "" };
const isFiltered = (q: Query) => Boolean(q.who || q.src || q.wallet || q.from || q.to);

// ---------- rows ----------
/** One amount that moved, with who is behind it: a cause withdrawal that pays two wallets is two rows with one hash. */
export type MoneyRow = {
  hash: string; at: number; day: string; pid: string; person: Person; segment: Segment; kind: string; end: string; u: bigint;
  /** What the act was worth, null when it was not recorded. `gift`: the donation a tip came with. */
  value: bigint | null; gift: bigint | null; tip: bigint | null; cause: string | null; to: string | null;
  /** The other half of this fee went to the Disaster Vault. */
  vault: boolean;
};
export type RealRow = Real<MoneyRow>;
/** `gap`: null when the live balance could not be read. `other`: what is in the wallet and is no fee. */
type Held = { held: bigint | null; gap: bigint | null; other: bigint; moved: boolean };
type Desk = {
  data: MoneyData; accounts: Accounts; now: Date; today: string; readAt: string; people: ReadonlyMap<string, Person>;
  rows: Record<FlowKey, readonly MoneyRow[]>; ends: Record<FlowKey, Record<string, End>>; held: Record<string, Held>;
  /** Not proven complete: new rows could not be read, or a wallet does not match Stellar. */
  partial: Record<FlowKey, boolean>;
  /** The last stored day, when a wallet moved after it and that could not be read: the days since are not known to be zero. */
  seen: Record<FlowKey, string | null>;
};

const nameOf = (person: Person) => person.username ? `@${person.username}` : FEE_WALLETS.find(wallet => wallet.address === person.wallet)?.name ?? (person.wallet ? brief(person.wallet) : "Tidak diketahui");
const whoValue = (person: Person) => person.username ?? person.wallet;

function deskOf(data: MoneyData, ledger: FeeLedger, accounts: Accounts): Desk {
  const feeEnd = new Map(FEE_WALLETS.map(wallet => [wallet.address, wallet.id])), sponsor = ledger.accounts.find(account => !feeEnd.has(account.address))?.address ?? "";
  const ends: Desk["ends"] = { fees: FEE_ENDS, gas: { sponsor: { label: "Wallet gas", address: sponsor, about: "Wallet XLM Salapi, khusus membayar gas fee pengguna.", owner: null } } };
  const sorted = ledger.rows.map(row => ({ row, at: Date.parse(row.at) })).sort((a, b) => a.at - b.at || Number(BigInt(a.row.eventId) - BigInt(b.row.eventId)));
  const persons = new Map<string, Person>(), people = new Map<string, Person>();
  const personOf = (wallet: string) => { const known = persons.get(wallet) ?? accounts.person(wallet); persons.set(wallet, known); return known; };
  const halves = new Map<string, number>();
  for (const { row } of sorted) if (row.kind !== "other") halves.set(row.hash, (halves.get(row.hash) ?? 0) + (feeEnd.has(row.account) ? 1 : 0));
  const rowOf = ({ row, at }: (typeof sorted)[number]): MoneyRow => {
    const gas = row.kind === "network_fee", kind = !gas ? row.kind : row.action && Object.hasOwn(FLOWS.gas.kinds, row.action) ? row.action : "other";
    // A row whose payer is not known is nobody's: never real.
    const person: Person = row.payerWallet ? personOf(row.payerWallet) : { wallet: "", userId: null, username: null, segment: "unknown" }, pid = person.userId ?? person.wallet;
    people.set(pid, people.get(pid) ?? person);
    const gift = kind === "gift_tip";
    return {
      hash: row.hash, at, day: wibDay(row.at), pid, person, segment: person.segment, kind, end: feeEnd.get(row.account) ?? "sponsor", u: gas ? -row.units : row.units,
      value: gift ? row.tipUnits : row.amountUnits, gift: gift ? row.amountUnits : null, tip: gas ? row.tipUnits : null,
      cause: row.campaignId === null ? null : data.causes.get(`${row.contractId}:${row.campaignId}`) ?? `Cause #${row.campaignId}`,
      to: row.toWallet && nameOf(personOf(row.toWallet)),
      // Every contract pays its fee in two equal parts. When one wallet here got one, the other went to the Disaster Vault.
      vault: !gas && kind !== "withdrawal_fee" && ledger.caughtUp && halves.get(row.hash) === 1,
    };
  };
  const rows = {
    fees: sorted.filter(({ row }) => feeEnd.has(row.account) && row.kind !== "other").map(rowOf),
    gas: sorted.filter(({ row }) => row.kind === "network_fee").map(rowOf),
  };
  const held = Object.fromEntries([...Object.entries(FEE_ENDS), ["sponsor", ends.gas.sponsor] as const].map(([id, end]): [string, Held] => {
    const account = ledger.accounts.find(item => item.address === end.address), mine = ledger.rows.filter(row => row.account === end.address);
    return [id, { held: account?.held ?? null, gap: account?.gap ?? null, moved: mine.length > 0, other: mine.reduce((total, row) => row.kind === "other" ? total + row.units : total, 0n) }];
  }));
  const gapped = (flow: FlowKey) => Object.keys(ends[flow]).some(id => held[id].gap !== 0n), partial = (flow: FlowKey) => !ledger.caughtUp || gapped(flow);
  const today = wibDay(data.now.toISOString()), seen = (flow: FlowKey) => {
    const last = !ledger.caughtUp && gapped(flow) && sorted.findLast(({ row }) => feeEnd.has(row.account) === (flow === "fees")), day = last ? wibDay(last.row.at) : today;
    return day < today ? day : null;
  };
  return { data, accounts, now: data.now, today, readAt: ledger.readAt, people, rows, ends, held,
    partial: { fees: partial("fees"), gas: partial("gas") }, seen: { fees: seen("fees"), gas: seen("gas") } };
}

/** Who the search means, over every row: a whole username or address first, else a part of one. */
function whoSet(D: Desk, flow: FlowKey, who: string): ReadonlySet<string> | null {
  if (!who) return null;
  const asked = who.toLowerCase(), found = (match: (name: string) => boolean) =>
    new Set(D.rows[flow].filter(({ person }) => match(person.username?.toLowerCase() ?? "") || match(person.wallet.toLowerCase())).map(row => row.pid));
  const whole = found(name => name === asked);
  return whole.size ? whole : found(name => name.includes(asked));
}
const inCut = (q: Query) => (row: { day: string }) => (!q.from || row.day >= q.from) && (!q.to || row.day <= q.to);
const picker = (q: Query, set: ReadonlySet<string> | null) => (row: MoneyRow) => (!set || set.has(row.pid)) && (!q.src || row.kind === q.src) && (!q.wallet || row.end === q.wallet);
type Tally = { u: bigint; hashes: Set<string>; last: string };
/** Biggest first. */
function tally<K>(rows: readonly MoneyRow[], keyOf: (row: MoneyRow) => K): [K, Tally][] {
  const map = new Map<K, Tally>();
  for (const row of rows) {
    const at = map.get(keyOf(row)) ?? { u: 0n, hashes: new Set(), last: row.day };
    at.u += row.u; at.hashes.add(row.hash); at.last = row.day > at.last ? row.day : at.last; map.set(keyOf(row), at);
  }
  return [...map].sort(([, a], [, b]) => a.u < b.u ? 1 : a.u > b.u ? -1 : 0);
}
const count = (rows: readonly MoneyRow[]) => new Set(rows.map(row => row.hash)).size;
const people = (rows: readonly RealRow[]) => new Set(rows.map(row => row.pid)).size;

// ---------- the flow ----------
const LABEL = 21, INSIDE = 40;
type Ribbon = { a: string; b: string; kind: string; on: boolean; rows: RealRow[]; u: bigint; t: number; y0: number; y1: number };
type Node = { id: string; u: bigint; ribbons: Ribbon[]; t: number; h: number; band: number; y: number; at: number };
const px = (value: number) => Math.round(value * 100) / 100;
/** Puts nodes under each other over `height`, with the air shared out between them. */
function place(nodes: Node[], height: number): void {
  const used = nodes.reduce((total, node) => total + node.h, 0), gap = nodes.length > 1 ? Math.min(46, (height - used) / (nodes.length - 1)) : 0;
  let y = (height - used - gap * (nodes.length - 1)) / 2;
  for (const node of nodes) { node.y = y; node.at = y + node.band; y += node.h + gap; }
}
const ribbonPath = (y0: number, y1: number, t: number) => `M0 ${px(y0)}C50 ${px(y0)} 50 ${px(y1)} 100 ${px(y1)}V${px(y1 + t)}C50 ${px(y1 + t)} 50 ${px(y0 + t)} 0 ${px(y0 + t)}Z`;
/** A wallet is the cradle under the S in Salapi's logo, turned to catch what comes in. */
function bowl(node: Node, id: string, hue: (kind: string) => Hue): SafeHtml {
  const h = px(node.h), sag = px(Math.min(17, node.h * .16)), arc = `M4 4Q${4 + 2 * sag} ${h / 2} 4 ${h - 4}`;
  return html`<svg class="bowl" width="26" height="${h}" viewBox="0 0 26 ${h}" preserveAspectRatio="none" aria-hidden="true"><clipPath id="b-${id}"><path d="M0 4H4Q${4 + 2 * sag} ${h / 2} 4 ${h - 4}H0Z"/></clipPath><g clip-path="url(#b-${id})">${node.ribbons.map(g => html`<rect class="k-${hue(g.kind)}${g.on ? "" : " off"}" width="26" y="${px(g.y1 - node.y)}" height="${px(Math.max(g.t, .8))}"/>`)}</g><path class="arc" d="${arc}"/></svg>`;
}
/**
 * People on the left, the kind in the middle, Salapi's wallet on the right, whichever way the money goes. Thickness is the
 * amount, on one scale per drawing. `rows` are already cut to the period; `fold`: the kinds drawn by name, the others as one.
 */
export function flow(D: Desk, key: FlowKey, rows: readonly RealRow[], q: Query, { budget, top, fold }: { budget: number; top: number; fold?: readonly string[] }): SafeHtml {
  const F = FLOWS[key], gas = key === "gas", ends = D.ends[key], total = sum(rows), set = whoSet(D, key, q.who), hit = picker(q, set), some = isFiltered({ ...q, from: "", to: "" });
  // A ratio for the drawing only, never an amount.
  const thick = (units: bigint) => total ? Number(units * 1_000_000n / total) / 1_000_000 * budget : 0;
  const kindKey = (row: MoneyRow) => fold && !fold.includes(row.kind) ? "other" : row.kind, ranked = tally(rows, row => row.pid);
  const lead = ranked.filter(([pid], i) => i < top || ranked.length === top + 1 || set && set.size <= 3 && set.has(pid)).map(([pid]) => pid);
  const rest = ranked.length - lead.length, whoKey = (row: MoneyRow) => lead.includes(row.pid) ? row.pid : "rest";
  const ribbons = (a: (row: MoneyRow) => string, b: (row: MoneyRow) => string): Ribbon[] => {
    const map = new Map<string, Ribbon>();
    for (const row of rows) {
      const on = hit(row), id = `${a(row)}|${b(row)}|${on}`, ribbon = map.get(id) ?? { a: a(row), b: b(row), kind: kindKey(row), on, rows: [], u: 0n, t: 0, y0: 0, y1: 0 };
      ribbon.rows.push(row); ribbon.u += row.u; ribbon.t = thick(ribbon.u); map.set(id, ribbon);
    }
    return [...map.values()];
  };
  const left = ribbons(whoKey, kindKey), right = ribbons(kindKey, row => row.end);
  const byKind = new Map(tally(rows, kindKey)), byEnd = new Map(tally(rows, row => row.end)), byWho = new Map(tally(rows, whoKey));
  const ever = new Set(onlyReal(D.rows[key]).map(kindKey));
  // Every way a fee can come in stays on the page, also before its first one; a refund and the acts behind gas once they happened.
  const kindOrder = Object.keys(F.kinds).filter(kind => ever.has(kind) || !gas && kind !== "cause_refund"), at = (kind: string) => kindOrder.indexOf(kind);
  const node = (id: string, u: bigint, list: Ribbon[], t: number, tall = 0): Node => {
    const h = tall ? Math.max(tall, t + 16) : t >= INSIDE ? t : LABEL + Math.max(t, u ? 1 : 9);
    return { id, u, ribbons: list, t, h, band: tall ? (h - t) / 2 : t >= INSIDE ? 0 : LABEL, y: 0, at: 0 };
  };
  const stacked = (list: Ribbon[]) => list.reduce((height, ribbon) => height + ribbon.t, 0) + 2 * Math.max(0, list.length - 1);
  const kinds = kindOrder.map(kind => node(kind, byKind.get(kind)?.u ?? 0n, [], thick(byKind.get(kind)?.u ?? 0n)));
  const who = [...lead, ...(rest ? ["rest"] : [])].map(pid => { const mine = left.filter(g => g.a === pid).sort((x, y) => at(x.b) - at(y.b)); return node(pid, byWho.get(pid)!.u, mine, stacked(mine)); });
  const wallets = Object.keys(ends).map(end => { const mine = right.filter(g => g.b === end).sort((x, y) => at(x.a) - at(y.a)); return node(end, byEnd.get(end)?.u ?? 0n, mine, stacked(mine), 64); });
  const need = (list: Node[], air: number) => list.reduce((height, item) => height + item.h, 0) + air * Math.max(0, list.length - 1);
  const H = Math.ceil(Math.max(need(who, 10), need(kinds, 12), need(wallets, 14), 120));
  for (const list of [who, kinds, wallets]) place(list, H);
  // Where each ribbon meets its two nodes: stacked in the order of the other side, so ribbons cross as little as they can.
  for (const item of who) { let y = item.at; for (const g of item.ribbons) { g.y0 = y; y += g.t + 2; } }
  for (const item of wallets) { let y = item.at; for (const g of item.ribbons) { g.y1 = y; y += g.t + 2; } }
  for (const item of kinds) {
    let y = item.at; for (const person of who) for (const g of person.ribbons) if (g.b === item.id) { g.y1 = y; y += g.t; }
    y = item.at; for (const end of wallets) for (const g of end.ribbons) if (g.a === item.id) { g.y0 = y; y += g.t; }
  }
  const hue = (kind: string) => F.kinds[kind].hue, kindName = (kind: string) => F.kinds[kind].label;
  const go = (patch: Partial<Query>) => href({ ...q, key }, patch), srcOf = (kind: string) => fold && kind === "other" ? "" : kind;
  const whoName = (pid: string) => pid === "rest" ? `${int(rest)} orang lain` : nameOf(D.people.get(pid)!);
  const layer = (name: string, body: unknown) => html`<svg class="lay ${name}" viewBox="0 0 100 ${H}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${body}</svg>`;
  const path = (g: Ribbon, title: string, link: string) => html`<a href="${link}" tabindex="-1"><path class="k-${hue(g.kind)}${g.on ? "" : " off"}${g.t < 1 ? " hair" : ""}" d="${ribbonPath(g.y0, g.y1, g.t)}"><title>${title}: ${text(g.u)} ${F.unit}, ${int(count(g.rows))} transaksi</title></path></a>`;
  const bar = (g: Ribbon, y: number) => html`<rect class="k-${hue(g.kind)}${g.on ? "" : " off"}" x="0" width="100" y="${px(y)}" height="${px(g.t)}"/>`;
  const box = (item: Node, dim: boolean) => html`class="nd${item.t >= INSIDE ? " in" : ""}${item.u ? "" : " dry"}${dim ? " dim" : ""}" style="top:${px(item.y)}px;height:${px(Math.max(item.h, 24))}px"`;
  const lit = (list: readonly Ribbon[]) => !some || list.some(g => g.on), none = D.partial[key] ? UNREAD : q.from || q.to ? "tidak ada" : "belum ada";
  return html`<div class="flow ${key}" style="--h:${H}px">
    <div class="fhead"><span>${F.heads[0]}</span><b aria-hidden="true"></b><span>${F.heads[1]}</span><b aria-hidden="true"></b><span>${F.heads[2]}</span></div>
    <div class="fbody">
      <div class="col c-who">${layer("l1", who.flatMap(item => item.ribbons.map(g => bar(g, g.y0))))}
        <ul aria-label="${F.heads[0]}">${who.map(item => { const picked = set?.has(item.id);
          return html`<li><a ${box(item, !lit(item.ribbons))} href="${item.id === "rest" ? href({ ...q, key }, {}, `${key}-orang`) : go({ who: picked ? "" : whoValue(D.people.get(item.id)!) })}"${picked && html` aria-current="true"`} title="${whoName(item.id)}: ${text(item.u)} ${F.unit}"><span>${whoName(item.id)}</span>${nodeMoney(item.u)}</a></li>`; })}</ul></div>
      <div class="gap">${layer("l2", left.map(g => path(g, `${whoName(g.a)}, ${kindName(g.b)}`, go({ ...(g.a !== "rest" && srcOf(g.b) ? { who: whoValue(D.people.get(g.a)!) } : {}), src: srcOf(g.b) }))))}</div>
      <div class="col c-kind">${layer("l3", kinds.flatMap(item => [true, false].flatMap(on => right.filter(g => g.a === item.id && g.on === on).map(g => bar(g, g.y0)))))}
        <ul aria-label="${F.heads[1]}">${kinds.map(item => { const { brief: small } = F.kinds[item.id], src = srcOf(item.id);
          return html`<li><a ${box(item, !lit(right.filter(g => g.a === item.id)))} href="${go({ src: q.src === src ? "" : src })}"${q.src && q.src === src && html` aria-current="true"`} title="${kindName(item.id)}: ${item.u ? `${text(item.u)} ${F.unit}, ${int(byKind.get(item.id)!.hashes.size)} transaksi` : `${none}${D.partial[key] ? "" : " dari orang asli"}`}"><span>${small ? html`<span class="roomy">${kindName(item.id)}</span><span class="tight">${small}</span>` : kindName(item.id)}</span>${item.u ? nodeMoney(item.u) : html`<small>${none}</small>`}</a></li>`; })}</ul></div>
      <div class="gap">${layer("l4", right.map(g => path(g, `${kindName(g.a)}, ${gas ? "" : "wallet "}${ends[g.b].label}`, go({ src: srcOf(g.a), wallet: gas ? "" : g.b }))))}</div>
      <div class="col c-end"><ul aria-label="${F.heads[2]}">${wallets.map(item => { const end = ends[item.id], { held } = D.held[item.id];
        const body = html`${bowl(item, `${key}-${item.id}`, hue)}<span class="el"><b>${end.label}</b>${end.owner && html`<em>milik anggota tim</em>`}${item.u ? html`<span>${gas ? "keluar" : "masuk"} ${nodeMoney(item.u)}</span>` : html`<span>${gas && !D.partial.gas ? "tidak ada yang keluar" : none}</span>`}${!end.owner && html`<small>${held === null ? `isi ${UNREAD}` : html`isi ${drawnMoney(held, F.unit)}`}</small>`}</span>`;
        const cls = `nd end${item.u ? "" : " dry"}${lit(item.ribbons) ? "" : " dim"}`, style = `top:${px(item.y)}px;height:${px(item.h)}px`;
        return html`<li>${gas ? html`<div class="${cls}" style="${style}">${body}</div>` : html`<a class="${cls}" style="${style}" href="${go({ wallet: q.wallet === item.id ? "" : item.id })}"${q.wallet === item.id && html` aria-current="true"`}>${body}</a>`}</li>`; })}</ul></div>
    </div></div>`;
}

// ---------- the time strip ----------
const PLOT = 112;
type Bucket = { a: string; b: string; before: boolean };
/** The first record's day to today, in days, weeks (from Monday) or months. At least `min` columns; the ones before the first record say so. */
function buckets(by: By, first: string, today: string): Bucket[] {
  const start = (day: string) => by === "bulan" ? `${day.slice(0, 7)}-01` : by === "minggu" ? msDay(dayMs(day) - (new Date(dayMs(day)).getUTCDay() + 6) % 7 * DAY) : day;
  const before = (day: string) => by === "bulan" ? start(msDay(dayMs(day) - DAY)) : msDay(dayMs(day) - (by === "minggu" ? 7 : 1) * DAY);
  const out: Bucket[] = [], cap = by === "hari" ? 31 : 12, min = by === "hari" ? 14 : 6;
  let a = start(today), end = today;
  while (out.length < cap && (a >= start(first) || out.length < min)) { out.unshift({ a, b: end, before: end < first }); end = msDay(dayMs(a) - DAY); a = before(a); }
  return out;
}
/** A click cuts to one column; a second click on another column stretches the cut to it; the same column again lets go. */
function cutTo(q: Query, { a, b }: Bucket, list: readonly Bucket[]): { from: string; to: string } {
  if (!q.from && !q.to) return { from: a, to: b };
  if (q.from === a && q.to === b) return { from: "", to: "" };
  return list.some(item => item.a === q.from && item.b === q.to) ? { from: q.from < a ? q.from : a, to: q.to > b ? q.to : b } : { from: a, to: b };
}
function ticks(max: bigint): bigint[] {
  for (let base = 1n; ; base *= 10n) for (const m of [1n, 2n, 5n]) if (base * m * 4n >= max) return Array.from({ length: Number(max / (base * m)) }, (_, i) => base * m * BigInt(i + 1));
}
type Dated = { day: string; u: bigint };
/** [colour class, name, belongs(row)], in stacking order. */
type Group<T> = readonly [Hue, string, (row: T) => boolean];
/** `all` sets the scale, `rows` are drawn on it. `say`: how an amount reads. `unread`: a day that is not known to be zero. */
export function strip<T extends Dated>({ rows, all, groups, q, by, today, first, say, tick, link, unread = () => false }: {
  rows: readonly Real<T>[]; all: readonly Real<T>[]; groups: readonly Group<T>[]; q: Query; by: By; today: string; first: string;
  say: (units: bigint) => string; tick: (units: bigint, full?: boolean) => string; link?: (cut: { from: string; to: string }) => string; unread?: (day: string) => boolean;
}): SafeHtml {
  const list = buckets(by, first, today), of = (set: readonly Real<T>[], { a, b }: Bucket) => set.filter(row => row.day >= a && row.day <= b);
  const totals = list.map(bucket => sum(of(all, bucket))), max = totals.reduce((most, units) => units > most ? units : most, 0n), peak = totals.indexOf(max);
  // Heights only: a ratio for the drawing, never an amount.
  const high = (units: bigint) => max ? Math.max(units ? 2 : 0, Number(units * 10_000n / max) / 10_000 * PLOT) : 0;
  const label = (bucket: Bucket) => by === "bulan" ? month(bucket.a) : span(bucket.a, bucket.b), monthOf = (day: string) => short(day).split(" ")[1], narrow = list.length > 20;
  const cut = Boolean(link && (q.from || q.to)), marks = list.map(bucket => (!q.to || bucket.a <= q.to) && (!q.from || bucket.b >= q.from)), i0 = marks.indexOf(true), i1 = marks.lastIndexOf(true);
  return html`<div class="strip" style="--n:${list.length};--plot:${PLOT}px">
    <div class="ticks" aria-hidden="true">${max > 0n && ticks(max).map(units => html`<span style="bottom:${px(high(units))}px">${tick(units)}</span>`)}</div>
    <ol>${list.map((bucket, i) => {
      const mine = of(rows, bucket), parts = groups.map(([hue, name, has]) => ({ hue, name, u: sum(mine.filter(has)) })).filter(item => item.u > 0n), u = sum(parts), dark = !bucket.before && unread(bucket.b);
      const tip = `${label(bucket)}: ${bucket.before ? "sebelum catatan pertama" : dark ? "belum terbaca, bukan nol" : !u ? "tidak ada" : `${say(u)}${parts.length > 1 ? ` (${parts.map(item => `${item.name} ${say(item.u)}`).join(", ")})` : ""}`}`;
      const tallest = parts.reduce<(typeof parts)[number] | null>((most, item) => item.u > (most?.u ?? -1n) ? item : most, null), size = (item: (typeof parts)[number]) => high(item.u) - (item === tallest ? 2 * (parts.length - 1) : 0);
      const body = html`<span class="plot">${totals[i] > u && !dark && html`<s style="height:${px(high(totals[i]))}px"></s>`}${!dark && parts.map(item => html`<i class="k-${item.hue}" style="height:${px(Math.max(2, size(item)))}px"></i>`)}${i === peak && max > 0n && !dark && u === max && html`<em style="bottom:${px(high(max))}px">${tick(max, true)}</em>`}</span>
        <b>${by === "hari" ? html`${Number(bucket.a.slice(8))}${(i === 0 || bucket.a.endsWith("-01")) && html`<small>${monthOf(bucket.a)}</small>`}` : by === "bulan" ? monthOf(bucket.a) : html`${Number(bucket.a.slice(8))}-${Number(bucket.b.slice(8))}<small>${[...new Set([bucket.a, bucket.b].map(monthOf))].join("-")}</small>`}</b>`;
      const cls = [bucket.before && "before", dark && "dark", !u && !dark && !bucket.before && "nil", cut && !marks[i] && "out", narrow && i % 5 && "sparse"].filter(Boolean).join(" ");
      return html`<li class="${cls}">${link && !bucket.before ? html`<a href="${link(cutTo(q, bucket, list))}" data-tip="${tip}" aria-label="${tip}">${body}</a>` : html`<span data-tip="${tip}" title="${tip}">${body}</span>`}</li>`; })}</ol>
    ${cut && i0 >= 0 && html`<div class="cut" style="--a:${i0};--w:${i1 - i0 + 1}" aria-hidden="true"></div>`}</div>`;
}
/** The legend's parts, in stacking order. A refund shares the colour of a withdrawal, so it is named with it once there is one. */
const groupsOf = (key: FlowKey, rows: readonly RealRow[]): Group<MoneyRow>[] => FLOWS[key].legend.map(([hue, name]) =>
  [hue, hue === "cause" && rows.some(row => row.kind === "cause_refund") ? "Penarikan dan refund cause" : name, row => FLOWS[key].kinds[row.kind].hue === hue]);
const legend = (groups: readonly Group<MoneyRow>[], note: string) => html`<ul class="legend">${groups.map(([hue, name]) => html`<li><i class="k-${hue}"></i>${name}</li>`)}<li class="muted">${note}</li></ul>`;

// ---------- history ----------
type Line = MoneyRow & { parts: MoneyRow[] };
/** Newest first. Rows that share a hash become one line with one total. */
function lines(rows: readonly MoneyRow[]): Line[] {
  const map = new Map<string, Line>();
  for (const row of rows) { const line = map.get(row.hash); if (line) { line.u += row.u; line.parts.push(row); } else map.set(row.hash, { ...row, parts: [row] }); }
  return [...map.values()].reverse();
}
function did(row: MoneyRow): SafeHtml {
  const to = row.to && html` ke <b>${row.to}</b>`, cause = row.cause ? html`<cite>${row.cause}</cite>` : "cause", value = row.value ? html` ${text(row.value)} USDC` : "";
  switch (row.kind) {
    case "tip": return html`Memberi tip${to}`;
    case "gift_tip": return html`Tip untuk penggalang saat donasi${row.gift && html` ${text(row.gift)} USDC`} ke ${cause}`;
    case "cause_withdrawal": return html`Mencairkan dana ${cause}`;
    case "cause_refund": return html`Mengembalikan dana donatur ${cause}`;
    case "withdrawal_fee": return html`Menarik${value || " USDC"} keluar dari Salapi`;
    case "donate": return html`Donasi ke ${cause}${row.tip && html`, termasuk tip ${text(row.tip)} USDC`}`;
    case "claim_username": return html`Mengklaim username`;
    case "vault_gift": return html`Memberi ke Disaster Vault`;
    case "send": return html`${row.segment === "salapi" ? "Memindahkan isi wallet fee" : "Mengirim uang"}${to}`;
    case "open_account": return html`Membuat akun`;
    case "trustline": return html`Mengaktifkan USDC`;
    case "create_cause": return html`Membuat ${cause}`;
    case "post_proof": return html`Mengunggah bukti ${cause}`;
    case "cause_setting": return html`Mengatur ${cause}`;
    case "withdraw": return row.cause || !row.to ? html`Mencairkan dana ${cause}` : html`Memindahkan${value || " USDC"}${to}, di luar Salapi`;
    case "refund": return html`Mengembalikan donasi ${cause}`;
    case "claim": return html`Mengambil bagiannya dari ${cause}`;
    default: return html`Transaksi lain`;
  }
}
const personLink = (row: MoneyRow, q: Query, key: FlowKey) => html`<a class="who" href="${href({ ...q, key }, { who: whoValue(row.person) })}" title="Saring ke ${nameOf(row.person)}">${nameOf(row.person)}</a>${row.segment !== "real" && html` <span class="seg">${SEGMENT[row.segment]}</span>`}`;
const proof = (hash: string) => html`<a class="proof" href="${EXPLORER}/tx/${hash}" target="_blank" rel="noopener noreferrer" aria-label="Buka transaksi ${hash.slice(0, 8)} di Stellar Expert">${brief(hash)} ↗</a>`;
const isOut = (row: MoneyRow) => row.segment !== "real";
/** "79 transaksi (69 akun tim, 8 tanpa akun, 2 akun simulasi)": who is behind the rows no chart counts. */
function outWords(rows: readonly MoneyRow[]): string {
  const parts = tally(rows, row => row.segment).sort(([, a], [, b]) => b.hashes.size - a.hashes.size);
  return parts.length === 1 ? `${int(parts[0][1].hashes.size)} transaksi ${SEGMENT[parts[0][0]]}` : `${int(count(rows))} transaksi (${parts.map(([segment, { hashes }]) => `${int(hashes.size)} ${SEGMENT[segment]}`).join(", ")})`;
}
/** Every row is in the history. Real people in full ink; the others are dimmed, labelled and never added to a total. */
function history(D: Desk, key: FlowKey, q: Query, set: ReadonlySet<string> | null): SafeHtml {
  const F = FLOWS[key], rows = D.rows[key].filter(inCut(q)).filter(picker(q, set)), all = lines(rows), flat = Boolean(q.from) && q.from === q.to || all.length <= PAGE;
  const pages = flat ? Math.max(1, Math.ceil(all.length / PAGE)) : 1, page = Math.min(q.page, pages), shown = flat ? all.slice((page - 1) * PAGE, page * PAGE) : all;
  const byDay = Map.groupBy(shown, line => line.day), dayRows = new Map([...Map.groupBy(rows, row => row.day)].map(([day, list]) => [day, { real: onlyReal(list), out: list.filter(isOut) }]));
  const row = (line: Line) => html`<tr${isOut(line) && html` class="out"`}><td class="t">${CLOCK.format(line.at)}</td><td class="p">${personLink(line, q, key)}</td><td class="w"><i class="k-${F.kinds[line.kind].hue}" title="${F.kinds[line.kind].label}"></i><span>${did(line)}</span></td>
          <td class="n g">${line.value ? money(line.value, "USDC") : html`<span class="muted">${NO_VALUE.has(line.kind) ? "tanpa nilai" : "tidak tercatat"}</span>`}</td>
          <td class="n f">${money(line.u, F.unit)}${key === "fees" && html`<small>${line.parts.map((item, i) => html`${i ? " + " : "ke "}${FEE_ENDS[item.end].label}${line.parts.length > 1 ? ` ${text(item.u)}` : ""}`)}${line.vault && ", sama besar ke Disaster Vault"}</small>`}</td><td class="b">${proof(line.hash)}</td></tr>`;
  const head = html`<thead><tr><th class="t">Jam</th><th class="p">Siapa</th><th>Melakukan apa</th><th class="n g">Nilainya</th><th class="n f">${key === "gas" ? "Dibayar Salapi" : "Fee untuk Salapi"}</th><th class="n b">Bukti</th></tr></thead>`;
  type DayRows = { real: RealRow[]; out: MoneyRow[] };
  const total = ({ real, out }: DayRows) => html`${real.length > 0 && `${int(count(real))} transaksi, ${text(sum(real))} ${F.unit}`}${out.length > 0 && `${real.length ? ". " : ""}Tidak dihitung: ${outWords(out)}, ${text(sum(out))} ${F.unit}`}`;
  const names = (real: RealRow[]) => { const top = tally(real, item => item.pid).map(([pid]) => nameOf(D.people.get(pid)!)); return top.length > 3 ? `${top.slice(0, 2).join(", ")} dan ${int(top.length - 2)} orang lain` : listed(top); };
  const most = (real: RealRow[], n: number) => { const kinds = tally(real, item => item.kind); return `${n > 1 ? kinds.length > 1 ? "paling banyak " : "semuanya " : ""}${F.kinds[kinds[0][0]].phrase.replace(/^(saat|lewat) /, "")}`; };
  const openDay = [...byDay].find(([, list]) => list.some(line => !isOut(line)))?.[0];
  const fold = ([day, list]: [string, Line[]]) => {
    const { real, out } = dayRows.get(day)!, mine = list.filter(line => !isOut(line)), some = (mine.length ? mine : list).slice(0, DAY_ROWS);
    return html`<details class="d"${day === openDay && html` open`}><summary><span class="dd"><b>${Number(day.slice(8))}</b> ${short(day).split(" ")[1]}<small>${weekday(day)}</small></span>
        <span class="dw">${mine.length ? html`<b>${names(real)}</b><small>${int(mine.length)} transaksi, ${most(real, mine.length)}</small>` : html`<span class="muted">Tidak ada orang asli</span><small>${outWords(out)}</small>`}</span>
        <span class="da">${mine.length ? money(sum(real), F.unit) : html`<span class="muted">0</span>`}</span></summary>
      <table class="hist">${head}<tbody>${some.map(row)}</tbody></table>
      ${some.length < list.length && html`<p class="rest"><a href="${href(q, { from: day, to: day }, `${key}-riwayat`)}">Buka semua ${int(list.length)} transaksi ${short(day)} →</a>${out.length > 0 && html` <span>termasuk ${outWords(out)}, ${text(sum(out))} ${F.unit}, yang tidak dihitung</span>`}</p>`}</details>`;
  };
  return html`<section class="ledger" id="${key}-riwayat" aria-labelledby="${key}-riwayat-h">
    <div class="bar"><h2 id="${key}-riwayat-h">Riwayat</h2><p class="quiet">${all.length > 0 && `${int(all.length)} transaksi, terbaru di atas. Yang redup tidak dihitung.`}</p></div>
    ${!all.length ? html`<p class="none">${D.partial[key] ? `Transaksi yang cocok ${UNREAD}` : "Tidak ada transaksi yang cocok"}. <a href="${href(q, CLEAR)}">Hapus semua saringan</a></p>`
      : flat ? html`<table class="hist open">${head}${[...byDay].map(([day, list]) => html`<tbody><tr class="hday"><th colspan="6" scope="rowgroup"><span>${long(day)}</span><span>${total(dayRows.get(day)!)}</span></th></tr>${list.map(row)}</tbody>`)}</table>
        ${pages > 1 && html`<nav class="pager" aria-label="Halaman riwayat"><span>${int((page - 1) * PAGE + 1)} sampai ${int(Math.min(page * PAGE, all.length))} dari ${int(all.length)} transaksi</span><span>${page > 1 && html`<a href="${href(q, { page: page - 1 }, `${key}-riwayat`)}">← Lebih baru</a>`}${page < pages && html`<a href="${href(q, { page: page + 1 }, `${key}-riwayat`)}">Lebih lama →</a>`}</span></nav>`}`
      : html`<div class="days">${[...byDay].map(fold)}</div>`}
  </section>`;
}

// ---------- where it sits now ----------
const wallet = (end: End) => html`<b>${end.label}</b>${end.address && html` <a class="proof" href="${EXPLORER}/account/${end.address}" target="_blank" rel="noopener noreferrer" aria-label="Buka wallet ${end.label} di Stellar Expert">${brief(end.address)} ↗</a>`}`;
const ok = html`<span class="ok"><span aria-hidden="true">✓</span> cocok dengan Stellar</span>`;
const abs = (units: bigint) => units < 0n ? -units : units;
/** What was read against the live balance, to the last unit. 0 is the proof that nothing is missing. */
const check = (gap: bigint | null) => gap === 0n ? ok : html`<span class="miss"><span aria-hidden="true">!</span> ${gap === null ? "belum bisa dicocokkan" : `${text(abs(gap))} belum terbaca`}</span>`;
const heldMoney = (held: bigint | null, unit: string) => held === null ? html`<span class="muted">${UNREAD}</span>` : money(held, unit);
/** Counted over everyone the sponsor paid for, deposits of new wallets included. Nothing when a figure behind it is not known. */
function daysLeft(D: Desk): string {
  const { limits } = D.data, account = limits?.account;
  if (!limits || !account || account === "missing" || D.partial.gas) return "";
  const week = D.rows.gas.filter(row => row.at >= D.now.getTime() - 7 * DAY), deposits = week.reduce((n, row) => n + (row.kind === "open_account" ? 2n : row.kind === "trustline" ? 1n : 0n), 0n);
  const days = runwayDays(account.availableStroops - limits.floorStroops, sum(week) + deposits * account.baseReserveStroops);
  return days === null ? "" : ` Cukup untuk ${days > 365n ? "lebih dari setahun" : `sekitar ${int(days)} hari`} dengan pemakaian 7 hari terakhir.`;
}
/** What the drawing leaves out is said here: real accounts plus the rest is what the wallet holds. */
function contents(D: Desk, key: FlowKey): SafeHtml {
  const rows = D.rows[key], cell = (label: string, u: bigint, gap: bigint | null) => html`<td class="n" data-l="${label}">${u ? money(u) : html`<span class="muted">${gap === 0n ? 0 : UNREAD}</span>`}</td>`;
  if (key === "gas") {
    const { sponsor } = D.held, end = D.ends.gas.sponsor, by = new Map(tally(rows, row => row.segment)), account = D.data.limits?.account;
    const segments = (Object.keys(SEGMENT_HEAD) as Segment[]).filter(segment => segment === "real" || by.has(segment)), locked = account && account !== "missing" ? BigInt(account.sponsoring) * account.baseReserveStroops : 0n;
    return html`<table class="recon${segments.length > 4 && " many"}"><caption>Isi wallet gas sekarang</caption><thead><tr><th>Wallet</th><th class="n">Diisi</th>${segments.map(segment => html`<th class="n">${SEGMENT_HEAD[segment]}</th>`)}<th class="n">Isi sekarang</th></tr></thead>
      <tbody><tr><td class="w0">${wallet(end)}<small>${end.about}${daysLeft(D)}${locked > 0n && ` ${text(locked)} XLM di antaranya terkunci sebagai deposit wallet pengguna.`}</small></td>
        ${cell("Diisi", sponsor.other, sponsor.gap)}${segments.map(segment => cell(SEGMENT_HEAD[segment], -(by.get(segment)?.u ?? 0n), sponsor.gap))}<td class="n is" data-l="Isi sekarang">${heldMoney(sponsor.held, "XLM")}${check(sponsor.gap)}</td></tr></tbody></table>`;
  }
  const outs = rows.filter(isOut), out = outs.every(row => row.segment === "team") ? "Fee dari tim" : "Fee tidak dihitung";
  return html`<table class="recon"><caption>Isi wallet sekarang</caption><thead><tr><th>Wallet</th><th class="n">Fee orang asli</th><th class="n">${out}</th><th class="n">Uang lain</th><th class="n">Isi sekarang</th></tr></thead>
    <tbody>${Object.entries(FEE_ENDS).map(([id, end]) => { const { held, gap, other } = D.held[id], mine = rows.filter(row => row.end === id);
      return html`<tr><td class="w0">${wallet(end)}<small>${end.about}</small></td>${cell("Fee orang asli", sum(onlyReal(mine)), gap)}${cell(out, sum(mine.filter(isOut)), gap)}${cell("Uang lain", other, gap)}
        <td class="n is" data-l="Isi sekarang">${heldMoney(held, "USDC")}${check(gap)}${D.data.moves && !end.owner && held !== 0n && html`<a href="#pindah">Pindahkan ↓</a>`}</td></tr>`; })}</tbody></table>`;
}
function everyone(key: FlowKey, rows: readonly RealRow[], q: Query): SafeHtml | "" {
  const F = FLOWS[key], total = sum(rows), list = tally(rows, row => row.pid), first = new Map(rows.map(row => [row.pid, row]));
  if (!list.length) return "";
  return html`<details class="all" id="${key}-orang"><summary>Semua ${int(list.length)} orang, dari yang ${key === "gas" ? "paling banyak dibayari" : "paling banyak membayar"}</summary>
    <table class="rank"><thead><tr><th>Siapa</th><th class="n">${F.unit}</th><th class="n">Bagian</th><th class="n">Transaksi</th><th class="n">Terakhir</th></tr></thead><tbody>${list.map(([pid, item]) => html`<tr><td>${personLink(first.get(pid)!, q, key)}</td><td class="n">${money(item.u)}</td><td class="n">${total ? `${(Number(item.u * 1000n / total) / 10).toLocaleString("id-ID")}%` : ""}</td><td class="n">${int(item.hashes.size)}</td><td class="n">${short(item.last)}</td></tr>`)}</tbody></table></details>`;
}
function numbers(rows: readonly RealRow[], key: FlowKey, by: By, first: string, today: string, unread: (day: string) => boolean): SafeHtml {
  const groups = groupsOf(key, rows), list = buckets(by, first, today).filter(bucket => !bucket.before).reverse();
  return html`<details class="all"><summary>Angkanya per ${by}</summary><table class="rank"><thead><tr><th>${by === "hari" ? "Hari" : by === "minggu" ? "Minggu" : "Bulan"}</th>${groups.map(([, name]) => html`<th class="n">${name}</th>`)}<th class="n">Jumlah ${FLOWS[key].unit}</th></tr></thead>
    <tbody>${list.map(({ a, b }) => { const mine = rows.filter(row => row.day >= a && row.day <= b), show = (list: readonly RealRow[]) => html`<td class="n">${unread(b) ? html`<span class="muted">belum terbaca</span>` : money(sum(list))}</td>`;
      return html`<tr><td>${by === "bulan" ? month(a) : span(a, b)}</td>${groups.map(([, , has]) => show(mine.filter(has)))}${show(mine)}</tr>`; })}</tbody></table></details>`;
}

// ---------- the sentence: the answer, and the filters you can take off ----------
const token = (label: string, link: string, what: string) => html`<a class="tok" href="${link}" aria-label="Lepas ${what} ${label}">${label}<span aria-hidden="true">×</span></a>`;
const when = (q: Query) => q.from && q.to ? span(q.from, q.to) : q.from ? `sejak ${short(q.from)}` : `sampai ${short(q.to)}`;
function sentence(D: Desk, key: FlowKey, rows: readonly RealRow[], out: readonly MoneyRow[], q: Query, one: Person | null): SafeHtml {
  const F = FLOWS[key], gas = key === "gas", u = sum(rows), n = people(rows), least = D.partial[key] ? "sedikitnya " : "", [verb, ...what] = q.src ? F.kinds[q.src].phrase.split(" ") : [];
  const who = q.who ? token(one ? nameOf(one) : `“${q.who}”`, href(q, { who: "" }), "saringan") : html`${n ? int(n) : ""} orang${n ? "" : " asli"}`;
  const tail = html`${q.src && html` ${verb} ${token(what.join(" "), href(q, { src: "" }), "saringan")}`}${q.wallet && html` ke wallet ${token(FEE_ENDS[q.wallet].label, href(q, { wallet: "" }), "saringan")}`}${(q.from || q.to) && html`${q.from && q.from === q.to ? " pada" : ","} ${token(when(q), href(q, { from: "", to: "" }), "potongan waktu")}`}`;
  // One person who is not real: the amount is said, underlined in grey, and named for what the account is.
  if (!u && one && out.length) return html`<h1>${gas ? "Salapi membayar gas fee" : "Salapi menerima"} ${least}<mark class="dim">${about(sum(out), F.unit)}</mark> ${gas ? "untuk" : "dari"} ${SEGMENT[one.segment].replace(/^tanpa/, "wallet tanpa")} ${who}${tail}.</h1>`;
  if (!u) return html`<h1>${D.partial[key] ? gas ? "Gas fee untuk" : "Fee dari" : gas ? "Tidak ada gas fee untuk" : "Tidak ada fee dari"} ${who}${tail}${D.partial[key] && ` ${UNREAD}`}.</h1>`;
  return html`<h1>${gas ? html`Salapi membayar gas fee ${least}<mark class="x">${about(u, "XLM")}</mark> untuk ` : html`Salapi menerima ${least}<mark>${about(u, "USDC")}</mark> dari `}${who}${tail}.</h1>`;
}
function filterForm(D: Desk, key: FlowKey, q: Query): SafeHtml {
  const F = FLOWS[key], keep = [["section", F.section], ["by", q.by === "hari" ? "" : q.by], ["wallet", q.wallet]].filter(([, value]) => value), used = [q.who, q.src, q.wallet, q.from || q.to].filter(Boolean).length;
  const names = [...new Set(D.rows[key].flatMap(row => row.person.username ?? []))].sort();
  return html`<details class="sift"><summary>Saring${used > 0 && html` <span>${used} aktif</span>`}</summary><form method="get" action="/">${keep.map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`)}
    <label class="grow"><span>Siapa</span><input name="who" list="${key}-names" value="${q.who}" placeholder="@username atau alamat wallet" autocapitalize="off" spellcheck="false" maxlength="60"></label><datalist id="${key}-names">${names.map(name => html`<option value="${name}">`)}</datalist>
    <label><span>${key === "gas" ? "Saat apa" : "Lewat apa"}</span><select name="src"><option value="">Semua</option>${Object.entries(F.kinds).map(([kind, { label }]) => html`<option value="${kind}"${q.src === kind && html` selected`}>${label}</option>`)}</select></label>
    <label><span>Dari tanggal</span><input type="date" name="from" value="${q.from}" max="${D.today}"></label><label><span>Sampai</span><input type="date" name="to" value="${q.to}" max="${D.today}"></label>
    <button class="button" type="submit">Terapkan</button>${used > 0 && html`<a class="reset" href="${href(q, CLEAR)}">Hapus semua</a>`}</form></details>`;
}
function presets(D: Desk, q: Query): SafeHtml {
  const ago = (days: number) => msDay(dayMs(D.today) - days * DAY), cuts = [["Semua", "", ""], ["7 hari", ago(6), D.today], ["30 hari", ago(29), D.today], ["Bulan ini", `${D.today.slice(0, 7)}-01`, D.today]];
  return html`<nav class="seg-nav" aria-label="Periode">${cuts.map(([label, from, to]) => html`<a href="${href(q, { from, to })}"${q.from === from && q.to === to && html` aria-current="true"`}>${label}</a>`)}</nav>`;
}
const grain = (q: Query) => html`<nav class="seg-nav" aria-label="Lebar kolom">${(["hari", "minggu", "bulan"] as const).map(by => html`<a href="${href(q, { by })}"${q.by === by && html` aria-current="true"`}>Per ${by}</a>`)}</nav>`;

// ---------- pages ----------
/** The sum that closes: real people plus what no chart counts is everything that moved. The tick needs every wallet to match Stellar. */
function closing(D: Desk, key: FlowKey, hit: readonly RealRow[], out: readonly MoneyRow[], q: Query): SafeHtml {
  const gaps = Object.keys(D.ends[key]).map(id => D.held[id].gap), miss = gaps.reduce<bigint>((total, gap) => total + abs(gap ?? 0n), 0n);
  const total = (rows: readonly MoneyRow[]) => !rows.length && D.partial[key] ? html`<span class="muted">${UNREAD}</span>` : exact(sum(rows));
  return html`<div class="sum"><dl><div><dt>Orang asli</dt><dd>${total(hit)}</dd></div>
      <div class="no"><dt>Tidak dihitung${out.length > 0 && html`<small>${outWords(out)}</small>`}</dt><dd>${total(out)}</dd></div>
      <div class="all"><dt>${key === "gas" ? "Semua gas fee" : "Semua fee"} <small>${FLOWS[key].unit}</small></dt><dd>${total([...hit, ...out])}</dd></div></dl>
    ${!isFiltered(q) && html`<p>${check(miss || (D.partial[key] ? null : 0n))}</p>`}</div>`;
}
/** The panel's mark on an account, as lib/server/accountSegments.ts stores it. */
function markOf(user: AdminAuthUser): { by: string; at: string } | null {
  const mark = user.app_metadata?.salapi_segment as { by?: unknown; at?: unknown } | null | undefined;
  return typeof mark?.by === "string" && typeof mark.at === "string" && Number.isFinite(Date.parse(mark.at)) ? { by: mark.by, at: mark.at } : null;
}
/** Who counts as real is changed here, on the person, and holds for every chart and total. Accounts a rule decides cannot be changed. */
function markForm(D: Desk, person: Person): SafeHtml {
  const user = D.accounts.users.find(item => item.id === person.userId);
  if (person.segment === "salapi") return html`<p class="lead">Ini wallet Salapi sendiri, jadi tidak dihitung sebagai orang.</p>`;
  if (!user) return html`<p class="lead">Wallet ini tidak punya akun Salapi sekarang, jadi tidak dihitung.</p>`;
  const unmarked = accountSegment({ ...user, app_metadata: { ...user.app_metadata, salapi_segment: null } });
  if (unmarked !== "real") return html`<p class="lead">${nameOf(person)} adalah ${SEGMENT[person.segment]} ${unmarked === "team" ? "dari setelan server" : "menurut data akunnya"}, jadi tidak dihitung dan tidak bisa diubah di sini.</p>`;
  const mark = markOf(user), by = mark && [...D.people.values()].find(item => item.userId === mark.by);
  return html`<details class="mark"><summary>Dihitung sebagai <b>${SEGMENT[person.segment]}</b>. <span>Ubah</span></summary><form method="post" action="/?section=users"><input type="hidden" name="userId" value="${user.id}">
      <fieldset><legend>${nameOf(person)} adalah</legend>${([["real", "Orang asli"], ["team", "Akun tim"], ["qa", "Akun tes"]] as const).map(([value, label]) => html`<label><input type="radio" name="as" value="${value}"${person.segment === value && html` checked`}> ${label}</label>`)}</fieldset>
      <button class="button" type="submit">Simpan</button><p>${mark && `Ditandai ${by ? nameOf(by) : `admin ${mark.by.slice(0, 8)}`} pada ${moment(mark.at)}. `}Akun tim dan akun tes keluar dari semua grafik dan total, riwayatnya tetap ada. Akun tes juga keluar dari angka pendaftar di halaman depan Salapi, akun tim tidak.</p></form></details>`;
}
const stamp = (name: string, read: string, link: string) => html`<p class="stamp"><b>${name}</b> <span>${read} WIB, Stellar Testnet. <a href="${link}">Baca ulang</a></span></p>`;
/** Why every total on this page is a lower bound. */
const unfinished = (D: Desk, flow: FlowKey, q: Query) => D.partial[flow] && html`<p class="notice" role="status"><b><span aria-hidden="true">!</span> Belum lengkap.</b> ${
  D.seen[flow] ? `Catatan tersimpan baru sampai ${short(D.seen[flow])}. Hari sesudahnya belum terbaca dari Stellar` : `Catatan ${FLOWS[flow].name.toLowerCase()} belum selesai dicocokkan dengan Stellar`}, jadi angka di halaman ini adalah batas bawah. <a href="${href(q, { page: q.page })}">Baca lagi</a></p>`;
/** No figure at all: a broken pipe, not a zero. */
function broken(q: Query, { now, noTable }: MoneyData): SafeHtml {
  const name = q.key ? FLOWS[q.key].name : "Ringkasan";
  return html`<header class="top"><div class="say">${stamp(name, `Dicoba ${moment(now.toISOString()).slice(0, -4)}`, href(q, { page: q.page }))}<h1>${name} belum ${noTable ? "disiapkan" : "bisa dibaca"}.</h1></div></header>
    <section class="desk broken" role="alert"><svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 34C250 34 260 46 400 46L386 62 402 78C260 78 250 86 0 86Z"/><path d="M1000 34C750 34 740 46 600 46L612 62 596 78C740 78 750 86 1000 86Z"/></svg>
      <p><b>Alirannya putus di sini, bukan nol.</b> ${noTable ? html`Tabel fee_ledger belum ada di database ini, jadi belum ada angka yang bisa ditampilkan. Jalankan migrasi <code>20261225110000_fee_ledger.sql</code>, lalu halaman ini mengisi catatannya sendiri dari Stellar. Halaman lain di menu tetap bisa dibuka.` : "Catatan Salapi sedang tidak bisa dibaca, jadi tidak ada angka yang ditampilkan."} Uang di wallet tidak terpengaruh.</p><p><a class="button" href="${href(q, { page: q.page })}">Coba lagi</a>${q.key !== "gas" && html` <a href="${EXPLORER}/account/${FEE_WALLETS[0].address}" target="_blank" rel="noopener noreferrer">Lihat walletnya di Stellar ↗</a>`}${!q.key && html` <a href="/?section=users" id="users">Buka daftar pengguna →</a>`}</p></section>`;
}
/** What needs a top-up or a setting now. Refusals happen only while the sponsor is on: with it off, users pay their own fee. */
function sponsorAlert({ mode, account, floorStroops, signupFloorStroops, capStroops }: SponsorLimits): string {
  const empty = account === "missing", low = !empty && account !== null && account.availableStroops <= floorStroops, signups = signupFloorStroops > floorStroops ? signupFloorStroops : floorStroops;
  const thin = empty ? "Wallet gas tidak ada di Stellar Testnet" : low ? `Isi wallet gas sudah di batas aman ${text(floorStroops)} XLM`
    : account && account.availableStroops < signups + 2n * account.baseReserveStroops + (capStroops ?? 0n) ? "Isi wallet gas menipis" : "";
  const state = mode === "off" ? "Sponsor gas fee sedang mati: pengguna membayar gas fee dari XLM mereka sendiri." : mode === "unavailable" ? "Sponsor gas fee menyala tetapi kuncinya tidak bisa dipakai: transaksi pengguna ditolak." : "";
  return `${state}${thin && `${state && " "}${thin}, ${mode !== "on" ? "isi dulu sebelum sponsor dinyalakan lagi." : empty || low ? "transaksi pengguna ditolak sampai diisi lagi." : `pendaftaran baru berhenti saat sisanya ${text(signups)} XLM. Isi lagi.`}`}`;
}
const xlm = (units: bigint) => `${text(units)} XLM`;
const limitsFold = ({ mode, capStroops, dailyLimit, floorStroops, signupFloorStroops, unlanded }: SponsorLimits) => html`<details class="all limits"><summary>Batas sponsor gas fee</summary><dl>${[
  ["Sponsor", { on: "Menyala", off: "Mati", unavailable: "Kuncinya tidak bisa dipakai" }[mode]],
  ["Paling banyak per transaksi", capStroops === null ? "Belum diketahui" : xlm(capStroops)], ["Per wallet dalam 24 jam", `${int(dailyLimit)} transaksi`],
  ["Berhenti membayar saat sisanya", xlm(floorStroops)], ["Pendaftaran baru berhenti saat sisanya", xlm(signupFloorStroops)],
  ["Tercatat tetapi tidak pernah sampai ke Stellar", unlanded === null ? "Belum diketahui" : `${int(unlanded)} transaksi, tanpa biaya`],
].map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl></details>`;

function moneyPage(D: Desk, key: FlowKey, q: Query): SafeHtml {
  const F = FLOWS[key], gas = key === "gas", known = D.rows[key], { ledger, limits, moves, asked } = D.data, alert = gas && limits ? sponsorAlert(limits) : "";
  const top = html`<div class="say">${stamp(F.name, `Dibaca ${moment(D.readAt).slice(0, -4)}`, href(q, { page: q.page }))}`, warn = alert && html`<p class="notice" role="status">${alert}</p>`;
  const after = html`${moves && !gas && renderFeeMoves(moves, address => ledger?.accounts.find(account => account.address === address)?.held ?? null, asked)}${gas && limits && limitsFold(limits)}`;
  if (!known.length) return html`<header class="top">${top}<h1>Belum pernah ada ${gas ? "gas fee yang dibayar Salapi" : "fee yang masuk"}.</h1>${warn}</div></header>
    <section class="desk">${flow(D, key, [], { ...q, ...CLEAR }, { budget: 0, top: 0 })}<p class="none">${gas ? "Biaya pertama muncul di sini begitu ada pengguna yang memakai Salapi." : "Fee pertama muncul di sini begitu ada tip, penarikan cause, atau penarikan USDC."} Salurannya sudah siap, alirannya belum ada.</p></section>${after}`;
  const set = whoSet(D, key, q.who), real = onlyReal(known), period = real.filter(inCut(q)), hit = period.filter(picker(q, set)), out = known.filter(isOut).filter(inCut(q)).filter(picker(q, set));
  const one = set?.size === 1 ? D.people.get([...set][0])! : null, groups = groupsOf(key, real), first = known[0].day, seen = D.seen[key], unread = (day: string) => seen !== null && day > seen;
  return html`<header class="top">${top}${sentence(D, key, hit, out, q, one)}
      ${!hit.length && out.length > 0 && !one && html`<p class="lead">Ada ${text(sum(out))} ${F.unit} dari yang tidak dihitung: ${outWords(out)}.</p>`}
      ${one && markForm(D, one)}
      ${one?.userId && html`<p class="lead"><a href="/?user=${encodeURIComponent(one.userId)}">Buka akun ${nameOf(one)} →</a></p>`}
      ${unfinished(D, key, q)}${warn}</div>
      ${closing(D, key, hit, out, q)}${filterForm(D, key, q)}</header>
    ${(!one || one.segment === "real") && html`<section class="desk" id="${key}-arus" aria-label="Aliran ${F.unit}">
      ${flow(D, key, period, q, { budget: gas ? 210 : 116, top: gas ? 7 : 8 })}
      ${!period.length && html`<p class="none">${D.partial[key] ? `Aliran dari orang asli ${UNREAD}` : "Tidak ada aliran dari orang asli"}${(q.from || q.to) && html`, ${when(q)}. <a href="${href(q, { from: "", to: "" })}">Tampilkan semua waktu</a>`}</p>`}
      <div class="bar strip-bar"><h2>${gas ? "Kapan dibayar" : "Kapan masuk"}</h2>${presets(D, q)}${grain(q)}</div>
      ${strip({ rows: real.filter(picker(q, set)), all: real, groups, q, by: q.by, today: D.today, first, say: u => `${text(u)} ${F.unit}`, tick: (u, full) => full ? split(u)[0] : text(u), link: cut => href(q, cut, `${key}-arus`), unread })}
      ${legend(groups, "Klik satu kolom untuk memotong waktu, klik kolom kedua untuk melebarkannya.")}
      <div class="folds">${everyone(key, period, q)}${numbers(real, key, q.by, first, D.today, unread)}</div>
      <p class="quiet">Gambar dan grafik hanya orang asli.</p>
    </section>
    ${contents(D, key)}
    ${!gas && html`<p class="quiet how">Salapi mengambil 2%, dibagi rata ke dua wallet. Pada tip sebelum 25 Des 2026 dan cause lama, separuhnya masuk ke Disaster Vault, jadi di sini yang dihitung hanya 1%.${!D.partial.fees && known.every(row => row.kind !== "withdrawal_fee") && " Biaya tarik 0,25 USDC belum pernah masuk."} Di luar tiga wallet ini ada satu fee lama, 0,003 XLM pada 1 Des 2026, di wallet arsip GCVW…MAA4.</p>`}`}
    ${history(D, key, q, set)}${after}`;
}

/** What the figure beside a wallet is made of, in a few words. */
function heldNote(D: Desk, id: string, end: End): string {
  const { held, gap, other, moved } = D.held[id], fees = sum(D.rows.fees.filter(row => row.end === id));
  if (id === "sponsor") return "membayar gas fee pengguna";
  // Without the proof (a gap of 0), what no row was found for may still be there.
  if (end.owner) return `milik ${end.owner}${fees || gap === 0n ? `, ${text(fees)} di antaranya fee` : ""}`;
  if (gap !== 0n && held !== 0n && !other) return `asal isinya ${UNREAD}`;
  return !moved ? "baru, belum terisi" : held === 0n ? "sudah dikosongkan" : other === 0n ? "semua isinya fee" : other < 0n ? `${text(-other)} sudah dipindahkan` : `${text(other)} di antaranya bukan fee`;
}
function overview(D: Desk, q: Query): SafeHtml {
  const fees = onlyReal(D.rows.fees), gas = onlyReal(D.rows.gas), base: Query = { ...q, ...CLEAR, by: "hari", page: 1 }, least = (flow: FlowKey) => D.partial[flow] ? "sedikitnya " : "", dark = { fees: D.partial.fees && !fees.length, gas: D.partial.gas && !gas.length };
  const latest = (["gas", "fees"] as const).flatMap(key => lines(key === "gas" ? gas : fees).slice(0, 8).map(line => ({ line, key }))).sort((a, b) => b.line.at - a.line.at).slice(0, 8);
  const ends = [...Object.entries(FEE_ENDS), ["sponsor", D.ends.gas.sponsor] as const], partial = D.partial.fees || D.partial.gas;
  const rest = (key: FlowKey) => { const out = D.rows[key].filter(isOut); return html`<p class="quiet">Hanya orang asli yang digambar.${out.length > 0 && ` Tidak ikut: ${outWords(out)}, ${text(sum(out))} ${FLOWS[key].unit}.`}</p>`; };
  const accounts = D.accounts.users.map(user => ({ segment: accountSegment(user), user, day: wibDay(user.created_at), u: 1n })), real = onlyReal(accounts), left = [...new Set(accounts.filter(item => item.segment !== "real").map(item => SEGMENT[item.segment]))];
  const { snapshot } = D.data, funnel = activationFunnel(realOf(D.accounts.users, accountSegment), snapshot ?? null, D.now), persons = (n: bigint) => int(n);
  const steps: [string, number][] = [["terdaftar", funnel.registered], ...(snapshot ? [["punya username", funnel.username], ["pernah bertransaksi", funnel.transacted], ["bertransaksi 3 kali lebih", funnel.regular]] as [string, number][] : [])];
  const edge = (i: number) => px(50 - steps[Math.min(i, steps.length - 1)][1] / Math.max(1, steps[0][1]) * 44);
  const upper = steps.map((_, i) => `H${i * 100 + 62}C${i * 100 + 88} ${edge(i)} ${i * 100 + 74} ${edge(i + 1)} ${i * 100 + 100} ${edge(i + 1)}`).join("");
  const lower = steps.map((_, k) => { const i = steps.length - 1 - k; return `C${i * 100 + 74} ${100 - edge(i + 1)} ${i * 100 + 88} ${100 - edge(i)} ${i * 100 + 62} ${100 - edge(i)}H${i * 100}`; }).join("");
  return html`<header class="top"><div class="say">${stamp("Ringkasan", `Dibaca ${moment(D.readAt).slice(0, -4)}`, "/")}
      <h1>${dark.fees ? `Fee dari orang asli ${UNREAD}` : html`Salapi ${fees.length ? html`menerima fee ${least("fees")}<mark>${about(sum(fees), "USDC")}</mark> dari ${int(people(fees))} orang` : "belum menerima fee dari orang asli"}`}, dan ${dark.gas ? `gas fee untuk orang asli ${UNREAD}` : html`${dark.fees && "Salapi "}${gas.length ? html`membayar gas fee ${least("gas")}<mark class="x">${about(sum(gas), "XLM")}</mark> untuk ${int(people(gas))} orang` : "belum membayar gas fee untuk orang asli"}`}.</h1>
      ${unfinished(D, D.partial.gas ? "gas" : "fees", base)}</div>
      <section class="held" aria-labelledby="ov-now"><h2 id="ov-now">Isi wallet sekarang</h2><ul class="now">${ends.map(([id, end]) => { const { held } = D.held[id], unit = id === "sponsor" ? "XLM" : "USDC";
        return html`<li${end.owner && html` class="alien"`}><svg width="30" height="22" viewBox="0 0 30 22" aria-hidden="true"><clipPath id="n-${id}"><path d="M3 4Q15 32 27 4Z"/></clipPath>${held && html`<rect class="k-${unit === "XLM" ? "donate" : end.owner ? "etc" : "tip"}" clip-path="url(#n-${id})" y="7" width="30" height="20"/>`}<path class="arc" d="M3 4Q15 32 27 4"/></svg>
        <span><b>${unit === "XLM" ? end.label : `Fee ${end.label.toLowerCase()}`}</b><small>${heldNote(D, id, end)}</small></span>${heldMoney(held, unit)}</li>`; })}</ul><p>${check(partial ? null : 0n)}</p></section></header>
    <section class="desk" aria-label="Aliran uang">
      <div class="bar"><h2>Fee masuk</h2><a class="more" href="${href(base, { key: "fees" })}">Buka fee masuk →</a></div>
      ${flow(D, "fees", fees, base, { budget: 84, top: 4 })}${rest("fees")}
      <div class="bar second"><h2>Gas fee keluar</h2><a class="more" href="${href(base, { key: "gas" })}">Buka gas fee →</a></div>
      ${flow(D, "gas", gas, base, { budget: 132, top: 5, fold: ["donate", "claim_username", "vault_gift"] })}${rest("gas")}
    </section>
    <section aria-labelledby="ov-new"><h2 id="ov-new">Transaksi terakhir</h2>${latest.length ? html`<ul class="recent">${latest.map(({ line, key }) => html`<li><i class="k-${FLOWS[key].kinds[line.kind].hue}"></i><span>${personLink(line, base, key)} <span class="did">${did(line)}</span><small>${short(line.day)}, ${CLOCK.format(line.at)} WIB · ${proof(line.hash)}</small></span><span class="n">${key === "fees" ? "+" : "−"}${money(line.u, FLOWS[key].unit)}</span></li>`)}</ul>` : html`<p class="none">${partial ? `Transaksi dari orang asli ${UNREAD}` : "Belum ada transaksi dari orang asli"}.</p>`}</section>
    <section class="desk" id="users" aria-labelledby="ov-ppl"><div class="bar"><h2 id="ov-ppl">Orang asli di Salapi</h2><a class="more" href="/?section=users">Buka daftar pengguna →</a></div>
      <div class="chan"><svg viewBox="0 0 ${steps.length * 100} 100" preserveAspectRatio="none" aria-hidden="true"><path class="k-tip" d="M0 ${edge(0)}${upper}V${100 - edge(steps.length)}${lower}Z"/></svg><ol style="--steps:${steps.length}">${steps.map(([label, n]) => html`<li><b>${int(n)}</b><span>${label}</span></li>`)}</ol></div>
      <p class="quiet">${snapshot ? `Username dan transaksi dari catatan harian ${moment(snapshot.capturedAt)}.` : "Catatan harian belum terbaca, jadi jumlah yang punya username dan yang bertransaksi tidak ditampilkan."}</p>
      <div class="bar strip-bar"><h2>Pendaftar baru, 31 hari terakhir</h2></div>
      ${strip({ rows: real, all: real, groups: [["tip", "Orang asli", () => true]], q: base, by: "hari", today: D.today, first: real.reduce((day, item) => item.day < day ? item.day : day, D.today), say: n => `${persons(n)} orang`, tick: persons })}
      <p class="quiet">${left.length ? `Tidak ikut: ${int(accounts.length - real.length)} akun (${listed(left.map(name => name.replace(/^akun /, "")))}).` : "Tidak ada akun yang dikeluarkan."}</p>
    </section>`;
}

/** The whole answer to `/`, `?section=fee-wallets` and `?section=gas-fee`: a 503 and no figure when the ledger or the accounts could not be read. */
export function renderMoneyPage(viewer: AdminViewer, data: MoneyData, params: URLSearchParams): { title: string; status: 200 | 503; body: SafeHtml } {
  const q = readQuery(params), D = data.ledger && data.accounts && deskOf(data, data.ledger, data.accounts);
  // Nothing stored and nothing readable now is not "never happened".
  const readable = D && (["fees", "gas"] as const).every(flow => D.rows[flow].length || !D.partial[flow] || q.key && q.key !== flow);
  // Moving a wallet's contents has its own table and reads the balance itself, so it stays on Fee masuk without the ledger.
  const main = !D || !readable ? html`${broken(q, data)}${q.key === "fees" && data.moves && renderFeeMoves(data.moves, () => null, data.asked)}` : q.key ? moneyPage(D, q.key, q) : overview(D, q);
  return { title: `${q.key ? FLOWS[q.key].name : "Ringkasan"} · Salapi Admin`, status: D && readable ? 200 : 503, body: renderShell(viewer, q.key ? FLOWS[q.key].section : "", html`<style>${new SafeHtml(STYLES)}</style>${main}`) };
}

// ---------- look ----------
// On top of the panel's own styles (lib/admin-view.ts), and only on these pages: this stands inside their <main>.
/** A wallet's figures under its name, each with its own label, for a table whose columns do not fit. */
const stackedTable = (table: string) => `${table},${table} tbody,${table} caption{display:block}${table} thead{display:none}${table} tr{display:flex;flex-wrap:wrap;gap:4px 16px;padding:14px 0;border-top:1px solid var(--line)}${table} td{min-width:min(110px,33% - 16px);border:0;padding:0;text-align:left}${table} .w0{flex:0 0 100%;max-width:none}${table} .is{margin-left:auto;text-align:right}${table} td[data-l]::before{content:attr(data-l);display:block;font-size:12px;color:var(--ink3)}`;
const STYLES = `
main{--tip:#5b8cff;--gift:#2eb599;--cause:#b42c92;--donate:#e5667f;--user:#a462f0;--etc:#7f8fae}
h1,h2,p,ul,ol{margin:0;padding:0}ul,ol{list-style:none}h2{font-size:17px;font-weight:600}
.quiet{color:var(--ink3);font-size:13px;max-width:92ch}
.k-tip{--c:var(--tip)}.k-gift{--c:var(--gift)}.k-cause{--c:var(--cause)}.k-donate{--c:var(--donate)}.k-user{--c:var(--user)}.k-etc{--c:var(--etc)}
.amt{white-space:nowrap;font-variant-numeric:tabular-nums}.amt i{font-style:normal;color:var(--ink3)}.amt small{font-size:.8em;color:var(--ink2);font-weight:500}
main{padding:26px clamp(16px,3vw,40px) 40px;display:grid;grid-template-columns:minmax(0,1fr);gap:34px;align-content:start;min-width:0;max-width:1240px}
.top{display:grid;grid-template-columns:minmax(0,1fr) 350px;gap:18px 48px;align-items:end}.say{display:grid;gap:12px;align-self:start}.top>.sift{grid-column:1/-1}.held{align-self:start}.stamp{color:var(--ink3);font-size:13px}.stamp b{color:var(--ink);font-weight:600;margin-right:6px}
h1{font-size:clamp(25px,3.1vw,38px);line-height:1.22;font-weight:600;letter-spacing:-.03em;max-width:27ch;text-wrap:balance}
h1 .amt{font-variant-numeric:normal}h1 .amt small{font-size:.62em;color:var(--ink);font-weight:600}
mark{color:inherit;background:linear-gradient(var(--tip),var(--tip)) 0 100%/100% 5px no-repeat;padding-bottom:3px;white-space:nowrap}mark.x{background-image:linear-gradient(var(--donate),var(--donate))}mark.dim{background-image:linear-gradient(var(--etc),var(--etc))}
.tok{color:var(--ink);text-decoration:underline;text-decoration-thickness:2px;text-decoration-color:var(--ink3);text-underline-offset:5px;overflow-wrap:anywhere}.tok span{display:inline-block;margin-left:.18em;font-size:.72em;color:var(--ink2)}.tok:hover{text-decoration-line:line-through}
/* Usernames and cause titles are typed by people: one long word breaks instead of pushing the page wide. */
.w,.did,.dw,.rest,.mark,.lead,.moves strong{overflow-wrap:anywhere}
.lead{color:var(--ink2)}
/* The sum that closes, ruled like a cash book: single line above the total, double line below it. */
.sum dl{margin:0;font-variant-numeric:tabular-nums}.sum dl>div{display:flex;justify-content:space-between;gap:16px;padding:7px 0;align-items:baseline}.sum dt small{display:block;color:var(--ink3);font-size:12px;line-height:1.4}.sum .all dt small{display:inline}.sum dd{margin:0;font-size:16px;font-weight:600}
.sum .no dt,.sum .no dd{color:var(--ink3);font-weight:400}.sum .all{border-top:1px solid rgba(169,182,204,.6);border-bottom:3px double rgba(169,182,204,.6);font-weight:600}.sum p,.held p{text-align:right;margin-top:7px}
.mark summary{cursor:pointer;width:max-content;max-width:100%;color:var(--ink2)}.mark summary b{color:var(--ink);font-weight:600}.mark summary span{color:var(--blue);text-decoration:underline;margin-left:4px}.mark form{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin-top:10px;padding:14px 16px;border-radius:14px;background:var(--panel)}.mark fieldset{display:flex;flex-wrap:wrap;gap:4px 18px;border:0;padding:0;margin:0}.mark legend{padding:0;color:var(--ink3);font-size:12px}.mark label{display:flex;align-items:center;gap:7px;min-height:32px}.mark input{accent-color:var(--action);width:17px;height:17px;margin:0}.mark p{flex-basis:100%;color:var(--ink3);font-size:13px}
.notice{padding:12px 14px;border-radius:12px;border-color:transparent;background:rgba(245,180,84,.1);color:#f8d49a;max-width:92ch}.notice b{color:var(--amber)}.notice a{color:inherit;font-weight:600}
.sift summary{cursor:pointer;color:var(--ink2);width:max-content;padding:6px 0}.sift summary span{color:var(--ink)}
.sift form{display:flex;flex-wrap:wrap;gap:10px;align-items:end;margin-top:6px}.sift label{display:grid;gap:4px;font-size:12px;color:var(--ink3);min-width:0}.sift .grow{flex:0 1 260px}
.sift input,.sift select{width:100%;min-width:0;height:38px;background:var(--panel);border:1px solid rgba(150,172,214,.28);color:var(--ink);border-radius:10px;padding:0 11px;font:inherit;font-size:14px;color-scheme:dark}.sift input::placeholder{color:var(--ink3)}.sift .button{height:38px}.reset{line-height:38px}
@supports selector(details::details-content){@media(min-width:861px){.sift summary{display:none}.sift::details-content{display:block;content-visibility:visible}}}
.desk{background:var(--panel);border-radius:18px;padding:20px 22px;display:grid;gap:14px;min-width:0;scroll-margin-top:12px}
.bar{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap}.bar h2{margin-right:auto}.more{text-decoration:none;font-weight:500}.more:hover{text-decoration:underline}
.bar.second{margin-top:12px;padding-top:20px;border-top:1px solid var(--line)}.strip-bar{margin-top:14px;padding-top:18px;border-top:1px solid var(--line)}
/* The flow: five columns that share one height, so a ribbon drawn by the server lines up at any width. */
.flow{--p:216px;--k:196px;--w:190px}.tight{display:none}.fhead,.fbody{display:grid;grid-template-columns:var(--p) minmax(0,1fr) var(--k) minmax(0,1fr) var(--w)}
.fhead{color:var(--ink3);font-size:13px;margin-bottom:12px}.fhead b{position:relative;align-self:center;height:1.5px;margin:0 12px;background:rgba(169,182,204,.45)}.fhead b::after{content:"";position:absolute;right:0;top:-3px;width:7px;height:7px;border:solid var(--ink2);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}.gas .fhead b::after{right:auto;left:0;transform:rotate(-135deg)}.fhead span:last-child{padding-left:34px}
.fbody{position:relative;height:var(--h)}.col,.gap{position:relative;height:var(--h);min-width:0}
.lay{position:absolute;inset:0;width:100%;height:100%;overflow:visible;-webkit-mask:var(--fade),linear-gradient(90deg,#000 42%,rgba(0,0,0,.7) 50%,#000 58%) 100% 0/300% 100%;mask:var(--fade),linear-gradient(90deg,#000 42%,rgba(0,0,0,.7) 50%,#000 58%) 100% 0/300% 100%;-webkit-mask-composite:source-in;mask-composite:intersect;animation:tide 1.5s ease-in-out 2 both}
/* Pale where the money starts, full where it arrives. */
.fees{--a:.42;--b:.48;--c1:.54;--d:.6;--e:.7}.gas{--a:.64;--b:.62;--c1:.58;--d:.52;--e:.44}
.l1{--fade:linear-gradient(90deg,rgb(0 0 0/var(--a)),rgb(0 0 0/var(--b)))}.l2{--fade:linear-gradient(90deg,rgb(0 0 0/var(--b)),rgb(0 0 0/var(--c1)))}.l3{--fade:linear-gradient(90deg,rgb(0 0 0/var(--c1)),rgb(0 0 0/var(--d)))}.l4{--fade:linear-gradient(90deg,rgb(0 0 0/var(--d)),rgb(0 0 0/var(--e)))}
.fees .l2{animation-delay:.3s}.fees .l3{animation-delay:.6s}.fees .l4{animation-delay:.9s}
.gas .lay{animation-direction:reverse}.gas .l3{animation-delay:.3s}.gas .l2{animation-delay:.6s}.gas .l1{animation-delay:.9s}
@keyframes tide{from{-webkit-mask-position:0 0,100% 0;mask-position:0 0,100% 0}to{-webkit-mask-position:0 0,0 0;mask-position:0 0,0 0}}
.lay path,.lay rect,.bowl rect{fill:var(--c);stroke:var(--c);stroke-width:1px;vector-effect:non-scaling-stroke}.lay path{pointer-events:visiblePainted}.lay a:hover path{fill:color-mix(in srgb,var(--c) 70%,#fff);stroke:color-mix(in srgb,var(--c) 70%,#fff)}
.hair{opacity:.55}.gap .lay{width:calc(100% + .6px)}.lay .off{opacity:.16}
.nd{position:absolute;left:0;right:0;display:flex;align-items:flex-start;gap:8px;justify-content:space-between;color:var(--ink);text-decoration:none;font-size:14px;line-height:20px;border-radius:6px;padding:0 6px 0 2px;z-index:1}
.nd>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}.nd.in{padding:7px 10px 0;border-radius:3px}.nd.in .amt{font-weight:600}.nd.in .amt i{color:inherit;font-weight:400}.nd.in em{color:inherit}
.nd em,.seg{font-style:normal;font-weight:500;font-size:11px;color:var(--ink2);margin-left:5px}.nd .amt{font-size:13px}
a.nd:hover>span:first-child,a.nd:hover b{text-decoration:underline;text-underline-offset:3px}.nd[aria-current]{box-shadow:inset 0 0 0 1.5px var(--ink2);background:rgba(238,243,251,.06)}
.nd.dim{color:var(--ink3)}.nd.dim .amt{color:var(--ink3)}.nd.dry{color:var(--ink3)}.nd.dry small{font-size:12px;white-space:nowrap}
.c-kind .nd.dry::after{content:"";position:absolute;left:0;right:0;bottom:0;height:7px;border-block:1px solid rgba(150,172,214,.22)}
.end{padding:0;justify-content:flex-start;gap:8px;align-items:center}.bowl{flex:none;overflow:visible}.bowl rect{opacity:.72}.bowl rect.off{opacity:.16}.arc{fill:none;stroke:var(--ink);stroke-width:5;stroke-linecap:round}.dry .arc,.dim .arc{stroke:#4d5f83}
.el{display:grid;line-height:1.35;font-size:13px;white-space:normal!important;overflow:visible!important;font-weight:400!important}.el b{font-size:15px;font-weight:600}.el em{margin:0}.el>span{color:var(--ink2)}.el>span .amt{color:var(--ink)}.el small{color:var(--ink3);font-size:12px}.dry .el b{color:var(--ink2)}.dry .el>span{color:var(--ink3)}
.strip{position:relative;padding:18px 0 0 38px}.strip ol{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr))}
.ticks{position:absolute;left:0;right:0;top:18px;height:var(--plot)}.ticks span{position:absolute;left:0;right:0;border-bottom:1px solid var(--line);font-size:11px;line-height:1;color:var(--ink3);padding-bottom:3px;font-variant-numeric:tabular-nums}
.strip li>*{display:block;position:relative;color:inherit;text-decoration:none;text-align:center}.strip li a:focus-visible{outline-offset:-2px}
.plot{position:relative;display:flex;flex-direction:column-reverse;align-items:center;gap:2px;height:var(--plot);border-bottom:1px solid rgba(150,172,214,.34)}
.plot i,.plot s{display:block;width:min(24px,64%);background:var(--c)}.plot i:last-of-type{border-radius:4px 4px 0 0}.plot s{position:absolute;bottom:0;background:rgba(150,172,214,.13);border-radius:4px 4px 0 0}.plot em{position:absolute;font-style:normal;font-size:12px;font-weight:600;padding-bottom:3px}
.strip b{display:block;padding:5px 0 2px;font-size:12px;font-weight:400;color:var(--ink2);font-variant-numeric:tabular-nums;line-height:1.25;white-space:nowrap}.strip b small{display:block;font-size:11px;color:var(--ink3)}
.nil .plot::after{content:"";width:4px;height:4px;border-radius:50%;background:rgba(150,172,214,.4);margin-bottom:3px}.before{opacity:.5}.before .plot{border-bottom-color:transparent}
.dark .plot{background:repeating-linear-gradient(135deg,rgba(245,180,84,.3) 0 1.5px,transparent 1.5px 7px)}.dark b{color:var(--amber)}
.out .plot i{opacity:.28}.out b{color:var(--ink3)}.strip li a:hover .plot{background-color:rgba(122,162,255,.12)}
.cut{position:absolute;top:8px;height:calc(var(--plot) + 11px);left:calc(38px + (100% - 38px)/var(--n)*var(--a));width:calc((100% - 38px)/var(--n)*var(--w));border:solid var(--ink);border-width:2px 0;pointer-events:none}
.cut::before,.cut::after{content:"";position:absolute;top:-2px;bottom:-2px;width:9px;border:5px solid var(--ink);border-width:2px 0 2px 5px;border-radius:9px 0 0 9px;left:-5px}.cut::after{left:auto;right:-5px;border-width:2px 5px 2px 0;border-radius:0 9px 9px 0}
.strip [data-tip]:is(:hover,:focus-visible)::before{content:attr(data-tip);position:absolute;z-index:3;bottom:calc(100% - 14px);left:50%;transform:translateX(-50%);width:max-content;max-width:210px;padding:7px 10px;border-radius:9px;background:#e9effb;color:#0a1224;font-size:12px;line-height:1.4;text-align:left;pointer-events:none}
.strip li:nth-child(-n+4) [data-tip]::before{left:0!important;transform:none!important}.strip li:nth-last-child(-n+4) [data-tip]::before{left:auto!important;right:0;transform:none!important}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--ink2)}.legend i,.w>i,.recent li>i{display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--c);margin-right:7px;flex:none}
.seg-nav{display:flex;gap:2px;background:var(--bg);border-radius:10px;padding:3px}.seg-nav a{padding:4px 10px;border-radius:8px;color:var(--ink2);text-decoration:none;font-size:13px;white-space:nowrap}.seg-nav a:hover{color:var(--ink)}.seg-nav a[aria-current]{background:var(--panel2);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
th{font:500 12px/1.5 'Geist',system-ui,sans-serif;letter-spacing:0;text-transform:none;white-space:normal;padding:8px 10px;border-bottom:0}td{padding:10px;border-bottom:0}tbody tr:hover td{background:none}.n{text-align:right;font-variant-numeric:tabular-nums}
th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}
.folds{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}.all summary{cursor:pointer;color:var(--ink2);font-size:13px;width:max-content;max-width:100%;padding:3px 0}.all summary:hover{color:var(--ink)}.all{scroll-margin-top:12px;overflow-x:auto}.rank{margin-top:6px;font-size:13px}.rank td{padding-block:6px;border-top:1px solid var(--line)}
.recon caption{text-align:left;font-size:17px;font-weight:600;letter-spacing:-.02em;margin-bottom:6px}.recon td{border-top:1px solid var(--line);padding-block:14px}.w0{max-width:360px}.w0 small{display:block;color:var(--ink3);font-size:13px;margin-top:3px}
.is .amt{font-size:17px;font-weight:600}.is>:not(.amt){display:block;margin-top:3px;font-size:13px}.ok{color:var(--green);font-size:13px}.miss{color:var(--amber);font-size:13px}
.how{margin-top:-18px}
.ledger{scroll-margin-top:12px;min-width:0}
.hist{margin-top:10px}.hist .hday th{padding:20px 0 6px;border-bottom:1px solid rgba(150,172,214,.3);font-size:13px;color:var(--ink3)}.hday th span:first-child{color:var(--ink);font-size:15px;font-weight:600;margin-right:10px;text-transform:capitalize}
.hist td{border-bottom:1px solid var(--line)}.hist th.t{width:52px}.hist th.p{width:206px}.hist th.g{width:138px}.hist th.f{width:176px}.hist th.b{width:112px}
.hist .out td,.hist .out .who,.hist .out cite,.hist .out .w b,.hist .out .amt,.hist .out .amt small{color:var(--ink3);font-weight:400}.hist .out .w>i{opacity:.45}
.days{margin-top:10px;border-top:1px solid var(--line)}.d{border-bottom:1px solid var(--line)}.d summary{display:grid;grid-template-columns:118px minmax(0,1fr) auto 14px;gap:0 14px;align-items:baseline;padding:11px 0;cursor:pointer;list-style:none}.d summary::-webkit-details-marker{display:none}.d summary::after{content:"";width:8px;height:8px;border:solid var(--ink3);border-width:0 1.5px 1.5px 0;transform:rotate(45deg) translate(-3px,-3px);justify-self:end}.d[open] summary::after{transform:rotate(-135deg)}.d summary:hover .dw b{text-decoration:underline;text-underline-offset:3px}
.dd b{font-size:19px;font-weight:600;letter-spacing:-.02em}.dd small{color:var(--ink3);font-size:12px;margin-left:6px;text-transform:capitalize}.dw b{font-weight:600}.dw small{display:block;color:var(--ink3);font-size:13px}.da{font-weight:600;font-size:15px}
.d .hist{margin:0 0 4px}.d .hist thead th{padding-top:2px}.d .hist tbody tr:last-child td{border-bottom:0}.rest{padding:6px 0 14px;color:var(--ink3);font-size:13px}.rest a{font-weight:600;margin-right:6px}.g{white-space:nowrap}.t{color:var(--ink3);font-variant-numeric:tabular-nums;width:54px}.p{width:190px}.who{color:var(--ink);font-weight:600;text-decoration:none;overflow-wrap:anywhere}.who:hover{text-decoration:underline}
.w{color:var(--ink2)}.w>i{margin-right:9px}.w>span{display:inline}.w cite,.did cite{font-style:normal;color:var(--ink)}.w b{color:var(--ink);font-weight:500}.f .amt{font-weight:600}.f>small{display:block;color:var(--ink3);font-size:12px;max-width:190px;margin-left:auto}.b{text-align:right;width:112px}.b,.b a{white-space:nowrap}
.proof{font-size:12px;font-family:var(--mono);color:var(--ink2);text-decoration:none}.proof:hover{color:var(--blue);text-decoration:underline}
.seg{border:1px solid rgba(150,172,214,.35);border-radius:5px;padding:0 5px;margin-left:3px}
.pager{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:14px;color:var(--ink3);font-size:13px}.pager a{font-weight:600}
.none{padding:18px 0;color:var(--ink2);max-width:80ch}
.now{margin:6px 0 0}.recent{margin:8px 0 0;columns:2;column-gap:44px}.recent li{break-inside:avoid}.now li,.recent li{display:flex;gap:12px;padding:8px 0;border-top:1px solid var(--line);align-items:center}.now li>span:nth-child(2),.recent li>span:nth-child(2){flex:1;min-width:0}
.now svg{flex:none;overflow:visible}.now .arc{stroke-width:3.5}.now rect{fill:var(--c);opacity:.8}.alien .arc{stroke:#5d6f94}.now small,.recent small{display:block;color:var(--ink3);font-size:12px}.now .amt{font-size:16px;font-weight:600}.now .amt small{display:inline;font-size:12px;color:var(--ink2)}.now b{font-weight:600}
.recent li{align-items:flex-start;gap:0;padding:9px 0}.recent li>i{margin-top:6px}.recent .n{padding-left:14px;font-weight:600;white-space:nowrap}.recent .amt small{display:inline;color:var(--ink2);font-weight:500}.did{color:var(--ink2)}
.chan{position:relative;height:104px}.chan svg{position:absolute;inset:0;width:100%;height:100%}.chan path{fill:var(--c);opacity:.42}.chan ol{position:relative;display:grid;grid-template-columns:repeat(var(--steps),1fr);height:100%;align-items:center}.chan li{padding-left:14px;display:grid;line-height:1.25}.chan b{font-size:24px;font-weight:600;letter-spacing:-.02em}.chan span{font-size:13px;color:#d3def2}
.broken{gap:18px}.broken svg{width:100%;height:110px}.broken path{fill:var(--etc);opacity:.35}.broken p{max-width:76ch}.broken p:last-child{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
${stackedTable(".many")}
@media (max-width:1100px){.flow{--p:170px;--k:140px;--w:150px}}
/* A line of the history and a wallet are stacked where the columns leave no room for the words. */
@media (max-width:1180px){.hist,.hist tbody{display:block}.hist thead{display:none}
.hist tr{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:1px 10px;padding:11px 0;border-bottom:1px solid var(--line)}.hist td{padding:0;border:0;width:auto;text-align:left}.hist .hday{display:block;padding:0;border:0}.hist .hday th{display:block;padding:18px 0 6px}
.hist .p{order:1;grid-column:1/3}.hist .f{order:2;text-align:right}.hist .w{order:3;grid-column:1/-1}.hist .g{order:4;font-size:12px;color:var(--ink3)}.hist .g .amt{white-space:normal;overflow-wrap:anywhere}.hist .b{order:5;text-align:right}.hist .t{order:4;font-size:12px}.f>small{max-width:240px}
${stackedTable(".recon")}}
@media (min-width:1001px) and (max-width:1180px){.moves .filters{grid-template-columns:1fr 1fr}.moves .field.grow{grid-column:1/-1}}
@media (max-width:860px){main{padding:20px 16px 32px;gap:28px}.top{grid-template-columns:minmax(0,1fr)}.sum{max-width:420px}.recent{columns:1}}
@media (max-width:640px){h1{max-width:none}.sum,.held{max-width:none}.d summary{grid-template-columns:minmax(0,1fr) auto 14px;gap:2px 10px}.dd{grid-row:1}.da{grid-row:1}.d summary::after{grid-row:1;grid-column:3}.dw{grid-column:1/-1;grid-row:2}.rest span{display:block;margin-top:4px}.stamp span{display:block}
.sift form{display:grid;grid-template-columns:1fr 1fr}.sift .grow{grid-column:1/-1}.sift input,.sift select{font-size:16px;height:42px}
.desk{margin-inline:-16px;border-radius:0;padding:18px 12px}.flow{--p:min(120px,31vw);--k:min(122px,32vw);--w:min(82px,22vw)}.roomy{display:none}.tight{display:inline}.fhead b{margin:0 5px}.fhead{font-size:12px}.fhead span:last-child{padding-left:0}.nd{font-size:12px;gap:4px;padding-inline:0 2px}.nd .amt{font-size:12px}.nd.in{padding:4px 4px 0}.fees .c-kind .nd.in{flex-direction:column;justify-content:flex-start;gap:0;line-height:17px}
.nd.dry small{display:none}.c-who em{display:none}
.end{gap:1px}.bowl{width:20px}.el{font-size:12px}.el b{font-size:13px}.el small{display:none}.el em{font-size:11px;line-height:1.2}
.strip{padding-left:28px}.cut{left:calc(28px + (100% - 28px)/var(--n)*var(--a));width:calc((100% - 28px)/var(--n)*var(--w))}.strip b{font-size:10px}.strip b small{font-size:9px}.strip .sparse b{visibility:hidden}.plot em{font-size:11px}
.strip-bar h2{width:100%}.seg-nav a{padding:6px 9px}.rank th,.rank td{padding-inline:4px}.rank tr>:last-child:nth-child(5){display:none}
.f>small{max-width:150px}.hist .g{font-size:11px}.recon .is{flex:0 0 100%;margin:0;text-align:left}.how{margin-top:-14px}.chan{height:92px}.chan li{padding-left:8px}.chan b{font-size:19px}.chan span{font-size:11px;line-height:1.2}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
@media (forced-colors:active){.lay path,.lay rect,.plot i{forced-color-adjust:none}}
.moves{display:grid;gap:14px;scroll-margin-top:12px}.moves h3{margin:0;font-size:15px;font-weight:600}.moves .panel{border-color:transparent;padding:16px 18px}.moves .panel-title{margin-bottom:8px;align-items:baseline}.moves .note{margin:0;font-size:13px}.moves .filters{margin:0}.moves .muted{font-size:13px;max-width:92ch}.moves .users td{border-top:1px solid var(--line)}.moves .empty{padding:14px 0;border:0;text-align:left}
.limits dl{margin:8px 0 0;max-width:520px;font-size:13px}.limits dl>div{display:flex;justify-content:space-between;gap:16px;padding:7px 0;border-top:1px solid var(--line)}.limits dt{color:var(--ink2)}.limits dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
`;

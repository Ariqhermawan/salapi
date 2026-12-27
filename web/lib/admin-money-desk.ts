// What every money page of the admin panel reads (admin.salapi.app): the stored ledger as rows with a person behind each, the
// words for what they did, amounts, days and the query. Pure. Every amount is a BigInt of base units.
import { FEE_WALLETS, type FeeMoveForm, type FeeMoveProblem, type FeeWalletsData } from "./admin-fee-wallets.ts";
import type { SponsorLimits } from "./admin-gas-fee.ts";
import { html, type SafeHtml } from "./admin-html.ts";
import type { Accounts, FeeLedger, Person, Segment } from "./admin-money.ts";
import { onlyCounted as countedOf, SEGMENT_WORDS, wibDay, type Counted } from "./admin-users.ts";

export type MoneyData = {
  /** null, either of them: it could not be read, so no figure is shown and the answer is a 503. */
  ledger: FeeLedger | null;
  accounts: Accounts | null;
  /** The ledger is null because its table is not in this database yet: a step to take, not a failure to wait out. */
  noTable?: boolean;
  /** Cause titles by `contractId:campaignId`. One that is missing reads "Cause #N". */
  causes: ReadonlyMap<string, string>;
  now: Date;
  /** What Salapi gets of a donation, in basis points, by the cause contract it went to. It arrives when the organizer withdraws. */
  feeBps?: ReadonlyMap<string, number>;
  /** Gas fee: null when it could not be read. Without it there is no days-left estimate. */
  limits?: SponsorLimits | null;
  /** Fee masuk: moving a wallet's USDC, and what stopped the last Prepare. */
  moves?: FeeWalletsData;
  asked?: { problem?: FeeMoveProblem; form?: FeeMoveForm };
};

// ---------- who counts ----------
/** Every headline, flow, chart and list of people takes Counted rows, and only onlyCounted() makes them. */
export const onlyCounted = <T extends { segment: Segment }>(rows: readonly T[]): Counted<T>[] => countedOf(rows, row => row.segment);

// ---------- words ----------
export type FlowKey = "fees" | "gas";
/** The colour class. It follows the kind on every screen and is never handed out by rank. */
export type Hue = "tip" | "gift" | "cause" | "donate" | "user" | "etc";
export type Kind = { label: string; hue: Hue };
/** `owner`: the team member whose own wallet it is. */
export type End = { label: string; address: string; about: string; owner: string | null };
export type Flow = { section: "fee-wallets" | "gas-fee"; unit: "USDC" | "XLM"; name: string; heads: readonly [string, string, string]; kinds: Record<string, Kind>; legend: readonly (readonly [Hue, string])[] };
export const FLOWS: Record<FlowKey, Flow> = {
  fees: {
    section: "fee-wallets", unit: "USDC", name: "Fee masuk", heads: ["Dari siapa", "Lewat apa", "Ke wallet"],
    kinds: {
      tip: { label: "Tip", hue: "tip" },
      gift_tip: { label: "Tip saat donasi", hue: "gift" },
      cause_withdrawal: { label: "Fee dari donasi", hue: "cause" },
      cause_refund: { label: "Refund cause", hue: "cause" },
      withdrawal_fee: { label: "Biaya tarik", hue: "etc" },
    },
    legend: [["tip", "Tip"], ["gift", "Tip saat donasi"], ["cause", "Fee dari donasi"], ["etc", "Biaya tarik"]],
  },
  gas: {
    section: "gas-fee", unit: "XLM", name: "Gas fee", heads: ["Untuk siapa", "Saat apa", "Dibayar dari"],
    kinds: {
      donate: { label: "Donasi", hue: "donate" },
      claim_username: { label: "Username", hue: "user" },
      vault_gift: { label: "Disaster Vault", hue: "etc" },
      send: { label: "Kirim uang", hue: "etc" },
      open_account: { label: "Buat akun", hue: "etc" },
      tip: { label: "Tip", hue: "etc" },
      trustline: { label: "Aktifkan USDC", hue: "etc" },
      create_cause: { label: "Buat cause", hue: "etc" },
      post_proof: { label: "Unggah bukti", hue: "etc" },
      cause_setting: { label: "Atur cause", hue: "etc" },
      withdraw: { label: "Cairkan dana", hue: "etc" },
      refund: { label: "Refund cause", hue: "etc" },
      claim: { label: "Ambil bagian", hue: "etc" },
      other: { label: "Lainnya", hue: "etc" },
    },
    legend: [["donate", "Donasi"], ["user", "Username"], ["etc", "Lainnya"]],
  },
};
/** The acts the gas drawing names. The others share one line: a dozen thin streams say less than their sum. */
export const GAS_NAMED = ["donate", "claim_username", "vault_gift"];
export const FEE_ENDS: Record<string, End> = Object.fromEntries(FEE_WALLETS.map(({ id, label, address, about, owner }) => [id, { label, address, about, owner }]));
/** How an account that is not simply a person is named. */
export const SEGMENT: Record<Segment, string> = { ...SEGMENT_WORDS, salapi: "Salapi", unknown: "tanpa akun" };
export const SEGMENT_HEAD: Record<Segment, string> = { real: "Orang asli", team: "Tim", qa: "Akun tes", simulation: "Simulasi", load_test: "Uji beban", salapi: "Salapi", unknown: "Tanpa akun" };
/** Acts that move no money. */
const NO_VALUE = new Set(["claim_username", "open_account", "trustline", "create_cause", "post_proof", "cause_setting", "other"]);
/** Acts whose USDC is always copied (AMOUNT_AT in lib/server/feeLedger.ts): one without it moved none. */
const ALWAYS = new Set(["donate", "tip", "send", "vault_gift"]);
/** Why there is no amount beside this act. `paid`: a fee came out of it, so it did go through. */
export const noValue = (kind: string, paid: boolean) => NO_VALUE.has(kind) ? "tanpa nilai" : !paid && ALWAYS.has(kind) ? "gagal atau bukan USDC" : "tidak tercatat";
export const EXPLORER = "https://stellar.expert/explorer/testnet";
/** Transactions on one page of the history. */
export const PAGE = 100;

/** What a page says where it found nothing while the ledger is not complete: that is not a zero. */
export const UNREAD = "belum terbaca";

// ---------- amounts and days ----------
export const sum = (rows: readonly { u: bigint }[]) => rows.reduce((total, row) => total + row.u, 0n);
export const int = (value: number | bigint) => value.toLocaleString("id-ID");
/** [readable, rest]: two decimals, or up to the second digit that counts when the amount is smaller. Nothing is rounded: the rest is printed dimmed. */
export function split(units: bigint): [string, string] {
  const abs = units < 0n ? -units : units, whole = abs / 10_000_000n, frac = String(abs % 10_000_000n).padStart(7, "0").replace(/0+$/, "");
  const sign = units < 0n ? "−" : "";
  if (!frac) return [sign + int(whole), ""];
  const cut = whole > 0n ? 2 : Math.max(2, frac.search(/[1-9]/) + 2);
  return [`${sign}${int(whole)},${frac.slice(0, cut).padEnd(2, "0")}`, frac.slice(cut)];
}
export const text = (units: bigint) => split(units).join("");
export function money(units: bigint, unit?: string): SafeHtml {
  const [head, rest] = split(units);
  return html`<span class="amt">${head}${rest && html`<i>${rest}</i>`}${unit && html` <small>${unit}</small>`}</span>`;
}
/** Rounded to the digits `split` would show first, for a figure and a label: the exact amount is in its title or tip. */
export function rounded(units: bigint): string {
  const [head, rest] = split(units);
  if (!rest) return head;
  const step = 10n ** BigInt(7 - head.split(",")[1].length);
  const near = split((units + step / 2n) / step * step)[0];
  return near.includes(",") ? near : `${near},00`;
}
/** What stands on a bar, short enough for its width: "5,7 jt", "12,3 rb", no decimals from a hundred up. Its tip has the exact amount. */
export function onBar(units: bigint): string {
  const one = 10_000_000n;
  if (units < 10_000n * one) return units < 100n * one ? rounded(units) : int((units + one / 2n) / one);
  const [step, word] = units < 999_950n * one ? [1_000n * one, "rb"] : [1_000_000n * one, "jt"], tenths = (units * 10n + step / 2n) / step;
  return `${tenths < 1_000n && tenths % 10n ? `${tenths / 10n},${tenths % 10n}` : int((tenths + 5n) / 10n)} ${word}`;
}
export const DAY = 86_400_000;
export const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`), msDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const dayFormat = (options: Intl.DateTimeFormatOptions) => { const format = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", ...options }); return (day: string) => format.format(new Date(dayMs(day))); };
export const short = dayFormat({ day: "numeric", month: "short" }), long = dayFormat({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const month = dayFormat({ month: "short", year: "numeric" }), weekday = dayFormat({ weekday: "long" }), dated = dayFormat({ day: "numeric", month: "short", year: "numeric" });
export const CLOCK = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const moment = (iso: string) => `${dated(wibDay(iso))}, ${CLOCK.format(new Date(iso))} WIB`;
export const span = (a: string, b: string) => a === b ? short(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} sampai ${short(b)}` : `${short(a)} sampai ${short(b)}`;
export const brief = (value: string) => `${value.slice(0, 4)}…${value.slice(-4)}`;

// ---------- query ----------
export type By = "hari" | "minggu" | "bulan";
export type Query = { key: FlowKey | ""; from: string; to: string; by: By; src: string; wallet: string; who: string; page: number };
/** Whatever does not fit is dropped, never an error page. */
export function readQuery(params: URLSearchParams): Query {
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
export function href(q: Query, patch: Partial<Query> = {}, anchor = ""): string {
  const next = { ...q, page: 1, ...patch }, params = new URLSearchParams();
  if (next.key) params.set("section", FLOWS[next.key].section);
  for (const name of ["src", "who", "wallet", "from", "to"] as const) if (next[name]) params.set(name, next[name]);
  if (next.by !== "hari") params.set("by", next.by);
  if (next.page > 1) params.set("page", String(next.page));
  return `/${params.size ? `?${params}` : ""}${anchor && `#${anchor}`}`;
}
export const CLEAR = { src: "", who: "", wallet: "", from: "", to: "" };
export const isFiltered = (q: Query) => Boolean(q.who || q.src || q.wallet || q.from || q.to);

// ---------- rows ----------
/** One amount that moved, with who is behind it: a cause withdrawal that pays two wallets is two rows with one hash. */
export type MoneyRow = {
  hash: string; at: number; day: string; pid: string; person: Person; segment: Segment; kind: string; end: string; u: bigint;
  /** What the act was worth, null when it was not recorded. `gift`: the donation a tip came with. */
  value: bigint | null; gift: bigint | null; tip: bigint | null; cause: string | null; to: string | null;
  /** The other half of this fee went to the Disaster Vault. */
  vault: boolean;
};
export type CountedRow = Counted<MoneyRow>;
/** `gap`: null when the live balance could not be read. `other`: what is in the wallet and is no fee. */
export type Held = { held: bigint | null; gap: bigint | null; other: bigint; moved: boolean };
export type Desk = {
  data: MoneyData; accounts: Accounts; now: Date; today: string; readAt: string; people: ReadonlyMap<string, Person>;
  rows: Record<FlowKey, readonly MoneyRow[]>; ends: Record<FlowKey, Record<string, End>>; held: Record<string, Held>;
  /** Not proven complete: new rows could not be read, or a wallet does not match Stellar. */
  partial: Record<FlowKey, boolean>;
  /** The last stored day, when a wallet moved after it and that could not be read, or was not asked yet: the days since are not known to be zero. */
  seen: Record<FlowKey, string | null>;
};

export const nameOf = (person: Person) => person.username ? `@${person.username}` : FEE_WALLETS.find(wallet => wallet.address === person.wallet)?.name ?? (person.wallet ? brief(person.wallet) : "Tidak diketahui");
export const whoValue = (person: Person) => person.username ?? person.wallet;

export function deskOf(data: MoneyData, ledger: FeeLedger, accounts: Accounts): Desk {
  const feeEnd = new Map(FEE_WALLETS.map(wallet => [wallet.address, wallet.id])), sponsor = ledger.accounts.find(account => !feeEnd.has(account.address))?.address ?? "";
  const ends: Desk["ends"] = { fees: FEE_ENDS, gas: { sponsor: { label: "Wallet gas", address: sponsor, about: "Wallet XLM Salapi, khusus membayar gas fee pengguna.", owner: null } } };
  const sorted = ledger.rows.map(row => ({ row, at: Date.parse(row.at) })).sort((a, b) => a.at - b.at || Number(BigInt(a.row.eventId) - BigInt(b.row.eventId)));
  const persons = new Map<string, Person>(), people = new Map<string, Person>();
  const personOf = (wallet: string) => { const known = persons.get(wallet) ?? accounts.person(wallet); persons.set(wallet, known); return known; };
  /** Drawn from the table, with a wallet that nobody ever read to its end: no day of its flow is known to be whole. */
  const never = (flow: FlowKey) => ledger.stored && ledger.accounts.some(({ address, gap }) => gap === null && feeEnd.has(address) === (flow === "fees"));
  const halves = new Map<string, number>();
  for (const { row } of sorted) if (row.kind !== "other") halves.set(row.hash, (halves.get(row.hash) ?? 0) + (feeEnd.has(row.account) ? 1 : 0));
  const rowOf = ({ row, at }: (typeof sorted)[number]): MoneyRow => {
    const gas = row.kind === "network_fee", kind = !gas ? row.kind : row.action && Object.hasOwn(FLOWS.gas.kinds, row.action) ? row.action : "other";
    // A row whose payer is not known is nobody's: never counted.
    const person: Person = row.payerWallet ? personOf(row.payerWallet) : { wallet: "", userId: null, username: null, segment: "unknown" }, pid = person.userId ?? person.wallet;
    people.set(pid, people.get(pid) ?? person);
    const gift = kind === "gift_tip";
    return {
      hash: row.hash, at, day: wibDay(row.at), pid, person, segment: person.segment, kind, end: feeEnd.get(row.account) ?? "sponsor", u: gas ? -row.units : row.units,
      value: gift ? row.tipUnits : row.amountUnits, gift: gift ? row.amountUnits : null, tip: gas ? row.tipUnits : null,
      cause: row.campaignId === null ? null : data.causes.get(`${row.contractId}:${row.campaignId}`) ?? `Cause #${row.campaignId}`,
      to: row.toWallet && nameOf(personOf(row.toWallet)),
      // Every contract pays its fee in two equal parts. When one wallet here got one, the other went to the Disaster Vault.
      vault: !gas && kind !== "withdrawal_fee" && ledger.caughtUp && !never("fees") && halves.get(row.hash) === 1,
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
  const today = wibDay(data.now.toISOString()), upTo = wibDay(ledger.readAt), behind = ledger.stored && upTo < today ? upTo : null;
  const gapped = (flow: FlowKey) => Object.keys(ends[flow]).some(id => held[id].gap !== 0n), partial = (flow: FlowKey) => !ledger.caughtUp || gapped(flow) || behind !== null;
  const seen = (flow: FlowKey) => {
    const mine = ({ row }: (typeof sorted)[number]) => feeEnd.has(row.account) === (flow === "fees"), first = never(flow) && sorted.find(mine);
    if (first) return msDay(dayMs(wibDay(first.row.at)) - DAY);
    if (behind) return behind;
    const last = !ledger.caughtUp && gapped(flow) && sorted.findLast(mine), day = last ? wibDay(last.row.at) : today;
    return day < today ? day : null;
  };
  return { data, accounts, now: data.now, today, readAt: ledger.readAt, people, rows, ends, held,
    partial: { fees: partial("fees"), gas: partial("gas") }, seen: { fees: seen("fees"), gas: seen("gas") } };
}

/** Who the search means, over every row: a whole username or address first, else a part of one. */
export function whoSet(D: Desk, flow: FlowKey, who: string): ReadonlySet<string> | null {
  if (!who) return null;
  const asked = who.toLowerCase(), found = (match: (name: string) => boolean) =>
    new Set(D.rows[flow].filter(({ person }) => match(person.username?.toLowerCase() ?? "") || match(person.wallet.toLowerCase())).map(row => row.pid));
  const whole = found(name => name === asked);
  return whole.size ? whole : found(name => name.includes(asked));
}
export const inCut = (q: Query) => (row: { day: string }) => (!q.from || row.day >= q.from) && (!q.to || row.day <= q.to);
export const picker = (q: Query, set: ReadonlySet<string> | null) => (row: MoneyRow) => (!set || set.has(row.pid)) && (!q.src || row.kind === q.src) && (!q.wallet || row.end === q.wallet);
export type Tally = { u: bigint; hashes: Set<string>; last: string };
/** Biggest first. */
export function tally<K>(rows: readonly MoneyRow[], keyOf: (row: MoneyRow) => K): [K, Tally][] {
  const map = new Map<K, Tally>();
  for (const row of rows) {
    const at = map.get(keyOf(row)) ?? { u: 0n, hashes: new Set(), last: row.day };
    at.u += row.u; at.hashes.add(row.hash); at.last = row.day > at.last ? row.day : at.last; map.set(keyOf(row), at);
  }
  return [...map].sort(([, a], [, b]) => a.u < b.u ? 1 : a.u > b.u ? -1 : 0);
}
export const count = (rows: readonly MoneyRow[]) => new Set(rows.map(row => row.hash)).size;
export const people = (rows: readonly CountedRow[]) => new Set(rows.map(row => row.pid)).size;

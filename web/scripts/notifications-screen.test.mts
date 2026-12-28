import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { USDC_ACTIVITY_ASSET, XLM_ACTIVITY_ASSET, type WalletActivityResult } from "../lib/wallet-activity.ts";
import * as arisanGatherings from "../lib/arisan-gatherings.ts";
import { activityCopy } from "../lib/i18n/wallet-activity.ts";
import * as inbox from "../lib/inbox.ts";
import * as inboxI18n from "../lib/i18n/inbox.ts";
import { appRequire } from "./app-require.ts";

type Node = { type: string; props: Record<string, unknown> };
type CauseReportsRead = { ok: true; ownerId: string; reports: Array<Record<string, unknown>> };
const ownerId = "00000000-0000-4000-8000-000000000001";
const latest = new Date().toISOString();
const older = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
const activity: Extract<WalletActivityResult, { ok: true }> = {
  ok: true, ownerId, address: null, nextCursor: null,
  items: [{ id: "20:payment", hash: "a".repeat(64), createdAt: latest, direction: "sent", amountStroops: "25000000", counterparty: null, kind: "payment", asset: XLM_ACTIVITY_ASSET, fee: { status: "unavailable" } }],
};
const reports: CauseReportsRead = {
  ok: true, ownerId,
  reports: [{ id: "11111111-1111-4111-8111-111111111111", causeId: "9", subjectType: "cause", subjectId: "9", reason: "fraud", status: "under_review", submittedAt: older, statusUpdatedAt: older, closedAt: null, evidencePurgedAt: null }],
};
const arisanInbox: Extract<arisanGatherings.ArisanGatheringInboxResult, { ok: true }> = {
  ok: true, ownerId, unreadCount: 1, delivery: "in_app", notifications: [{
    id: "22222222-2222-4222-8222-222222222222", kind: "scheduled", roomId: 9, contractId: `C${"A".repeat(55)}`,
    type: "meeting_updated", title: "Meeting updated", body: "Friday at the community hall", roomName: "Neighborhood circle",
    createdAt: latest, readAt: null, gatheringRevision: 2, startsAt: null, href: "https://wrong.example",
  }],
};
const nodes = (value: unknown): Node[] => Array.isArray(value) ? value.flatMap(nodes) : value && typeof value === "object" && "props" in value ? [value as Node, ...nodes((value as Node).props.children)] : [];
const text = (value: unknown): string => typeof value === "string" || typeof value === "number" ? String(value) : Array.isArray(value) ? value.map(text).join("") : value && typeof value === "object" && "props" in value ? text((value as Node).props.children) : "";

function setup(options: { activityStatus?: string; reportStatus?: string; arisanStatus?: string; activityValue?: unknown; reportValue?: unknown; arisanValue?: unknown; locale?: string; web?: boolean; vaultHidden?: boolean } = {}) {
  const { vaultHidden = true, activityStatus = "ready", reportStatus = "ready", arisanStatus = "ready", activityValue = activity, reportValue = reports, arisanValue = arisanInbox, locale = "en", web = false } = options;
  const jsx = (type: unknown, props: Record<string, unknown>) => typeof type === "function" ? type(props) : { type: String(type), props };
  const react = { useEffect() {}, useMemo(run: () => unknown) { return run(); }, useRef(value: unknown) { return { current: value }; }, useState(value: unknown) { return [value, () => {}]; } };
  const { default: Screen } = appRequire({ stubs: {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react,
    "next/image": { default: (props: Record<string, unknown>) => jsx("img", props) },
    "next/link": { default: (props: Record<string, unknown>) => jsx("a", props) },
    "@/components/ui/kit": { AppBar: ({ title, leading }: Record<string, unknown>) => jsx("header", { children: [title, leading] }), IconButton: ({ ariaLabel, ...props }: Record<string, unknown>) => jsx("button", { ...props, "aria-label": ariaLabel }), Ico: { back: () => null, bell: () => null, send: () => null, arrowDown: () => null, chev: () => null } },
    "@/components/I18nProvider": { useT: () => ({ locale }) },
    "@/components/WebView": { useWebView: () => web },
    "@/lib/vault-key": { VAULT_HIDDEN: vaultHidden },
    "@/lib/i18n/wallet-activity": { activityCopy, activityDayLabel: (value: string, selectedLocale: string) => {
      const date = new Date(value), now = new Date();
      return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
        ? activityCopy(selectedLocale as "en" | "id" | "tl" | "vi")("today") : activityCopy(selectedLocale as "en" | "id" | "tl" | "vi")("yesterday");
    } },
    "@/lib/ui/useOwnedAccountRead": { useOwnedAccountRead(path: string, validate: (value: unknown) => boolean) {
      const isActivity = path === "/api/account/activity";
      const isReport = path === "/api/cause-reports";
      const value = isActivity ? activityValue : isReport ? reportValue : arisanValue;
      const status = isActivity ? activityStatus : isReport ? reportStatus : arisanStatus;
      return { status: status === "ready" && !validate(value) ? "unavailable" : status, value: status === "ready" && validate(value) ? value : null, refresh() {} };
    } },
    "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
    "@/components/screens/AccountKit": { ScreenHeader: ({ title, backLabel }: Record<string, unknown>) => jsx("header", { "data-top-bar": "", children: [jsx("button", { "aria-label": backLabel }), jsx("h1", { children: title })] }) },
    "@remixicon/react": new Proxy({}, { has: () => true, get: (_, icon) => () => jsx("svg", { "data-icon": String(icon) }) }),
  } })<{ default(): unknown }>("@/components/screens/NotificationsScreen");
  return Screen();
}

test("guest sees the source-shaped sign-in empty state and no seeded notice rows", () => {
  const tree = setup({ activityStatus: "guest", reportStatus: "guest", arisanStatus: "guest", activityValue: null, reportValue: null, arisanValue: null });
  assert.match(text(tree), /Sign in to see notifications/);
  assert.ok(nodes(tree).some(node => node.type === "a" && node.props.href === "/signin?next=%2Fnotifications"));
  assert.doesNotMatch(text(tree), /Santos family|jamamam|Top up of \$5|New|Unread/);
});

test("signed-in empty state appears only when both real reads succeed empty", () => {
  const tree = setup({ activityValue: { ...activity, items: [] }, reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } });
  assert.match(text(tree), /No notifications yet/);
  assert.ok(nodes(tree).some(node => node.type === "img" && node.props.src === "/illustrations/empty-bell.png"));
  const partial = setup({ activityStatus: "unavailable", activityValue: null, reportValue: { ...reports, reports: [] } });
  assert.match(text(partial), /could not be verified/);
  assert.doesNotMatch(text(partial), /No notifications yet/);
});

test("each section renders as its read arrives: rows show while slower reads are still loading, with no early empty state", () => {
  const waiting = setup({ activityStatus: "loading", reportStatus: "loading", arisanStatus: "loading", activityValue: null, reportValue: null, arisanValue: null });
  assert.match(text(waiting), /Checking your notifications/);
  const partial = setup({ activityStatus: "loading", activityValue: null, arisanStatus: "loading", arisanValue: null });
  assert.match(text(partial), /Your report is under review/, "the cause reports show before the slower wallet history");
  assert.match(text(partial), /Checking your notifications/, "the loading line stays under the rows");
  assert.doesNotMatch(text(partial), /No notifications yet|could not be verified/);
  const emptySoFar = setup({ reportValue: { ...reports, reports: [] }, activityStatus: "loading", activityValue: null, arisanStatus: "loading", arisanValue: null });
  assert.doesNotMatch(text(emptySoFar), /No notifications yet/, "empty only once every read is in");
  const done = setup();
  assert.doesNotMatch(text(done), /Checking your notifications/);
});

test("inbox groups owner-bound Arisan room updates with reports and confirmed wallet rows", () => {
  const tree = setup();
  const rendered = text(tree);
  assert.ok(rendered.indexOf("You sent 2.5 XLM") < rendered.indexOf("Your report is under review"));
  assert.ok(rendered.indexOf("Meeting updated") < rendered.indexOf("You sent 2.5 XLM"));
  assert.match(rendered, /Today/);
  assert.match(rendered, /Earlier/);
  assert.ok(nodes(tree).some(node => node.type === "a" && node.props.href === `/tx/${"a".repeat(64)}`));
  assert.ok(nodes(tree).some(node => node.type === "a" && node.props.href === "/cause/9"));
  assert.ok(nodes(tree).some(node => node.type === "a" && node.props.href === "/arisan/scheduled/9"));
  assert.ok(nodes(tree).some(node => node.type === "span" && node.props.role === "img" && node.props["aria-label"] === "New"));
});

test("the web version draws its own layout over the phone screen, with filters read from the rows it already has", () => {
  const phoneOnly = setup();
  assert.ok(!nodes(phoneOnly).some(node => "data-web-notifications" in node.props), "no web layout without the web version");
  const tree = setup({ web: true });
  const all = nodes(tree);
  const page = all.find(node => "data-web-notifications" in node.props)!;
  assert.ok(page && "data-web-only" in page.props && "data-web-wide" in page.props);
  // The phone screen stays mounted beside it (globals.css hides it on a computer).
  assert.ok(all.some(node => node.props["data-top-bar"] === ""), "the phone header is still rendered");
  // A sent payment is Payments, a report's outcome is Causes, an Arisan room update is neither: All only.
  const rail = nodes(page).find(node => node.type === "nav" && node.props["aria-label"] === "Filter")!;
  assert.deepEqual(nodes(rail).filter(node => node.type === "button").map(text), ["All3", "Payments1", "Causes1"]);
  assert.deepEqual(nodes(rail).filter(node => node.type === "button").map(node => node.props["aria-pressed"]), [true, false, false]);
  // Each web row opens what the phone row opens, a payment as its row and receipt in Activity (owner, 25 Dec 2026).
  const hrefs = (root: unknown) => nodes(root).filter(node => node.type === "a" && typeof node.props.href === "string" && !String(node.props.href).startsWith("/signin")).map(node => node.props.href).sort();
  assert.deepEqual(hrefs(page), hrefs(phoneOnly));
  const id = `${"a".repeat(64)}.25791987282128897.payment`;
  const activityValue = { ...activity, items: [{ ...activity.items[0], id: "25791987282128897:payment" }] };
  assert.ok(hrefs(setup({ activityValue })).includes(`/activity/${id}`));
  assert.ok(hrefs(nodes(setup({ web: true, activityValue })).find(node => "data-web-notifications" in node.props)).includes(`/activity?receipt=${id}`));
  // The guest state has no rail and keeps the sign-in link.
  const guest = setup({ web: true, activityStatus: "guest", reportStatus: "guest", arisanStatus: "guest", activityValue: null, reportValue: null, arisanValue: null });
  const guestPage = nodes(guest).find(node => "data-web-notifications" in node.props)!;
  assert.ok(!nodes(guestPage).some(node => node.type === "nav"));
  assert.ok(nodes(guestPage).some(node => node.type === "a" && node.props.href === "/signin?next=%2Fnotifications"));
});

// Owner decision, 24 Dec 2026: while the Vault is hidden its NGO pages send everyone else to Donate, so the row says what
// happened to the report and leads nowhere. Its place, icon and time stay as every other row's.
test("a report on an NGO stays readable while the Vault is hidden, with no link to a page that does not open", () => {
  const ngo = `G${"A".repeat(55)}`;
  const reportValue = { ...reports, reports: [{ ...reports.reports[0], causeId: "vault", subjectType: "ngo", subjectId: ngo }, reports.reports[0]] };
  const links = (tree: unknown) => nodes(tree).filter(node => node.type === "a").map(node => String(node.props.href));
  for (const web of [false, true]) for (const [locale, named] of [["en", "NGO"], ["tl", "NGO"], ["id", "LSM"], ["vi", "NGO"]]) {
    const hidden = setup({ reportValue, web, locale });
    assert.match(text(hidden), new RegExp(`${named} GAAAAA…AAAA`), `${locale}: the row is there`);
    assert.ok(!links(hidden).some(href => href.startsWith("/ngo")), `${locale}: and is no link`);
    assert.ok(links(hidden).includes("/cause/9"), "a report on a cause still opens the cause");
    // The arrow is what says a row opens: one for each link, none on this row.
    const rows = nodes(hidden).filter(node => node.type === "li" && text(node).includes("GAAAAA"));
    assert.equal(rows.length, web ? 2 : 1);
    for (const row of rows) assert.ok(!nodes(row).some(node => node.props["data-icon"] === "RiArrowRightSLine"));
    assert.equal(links(setup({ reportValue, web, locale, vaultHidden: false })).filter(href => href === `/ngo/${ngo}`).length, web ? 2 : 1, "it links again with the switch off");
  }
});

test("a wallet page of more than 30 rows (30 transactions, tips are several rows) still shows its notices", () => {
  const items = Array.from({ length: 48 }, (_, index) => ({ ...activity.items[0], id: `${index}:payment` }));
  const rendered = text(setup({ activityValue: { ...activity, items } }));
  assert.match(rendered, /You sent 2\.5 XLM/); assert.doesNotMatch(rendered, /could not be verified/);
});

test("malformed report or wallet read is not rendered as notification content", () => {
  const badReport = { ...reports, reports: [{ ...reports.reports[0], status: "invented" }] };
  const badActivity = { ...activity, items: [{ ...activity.items[0], asset: { code: "USDC", issuer: "G" + "A".repeat(55), contractId: "C" + "A".repeat(55), decimals: 7, network: "testnet" } }] };
  const tree = setup({ reportValue: badReport, activityValue: badActivity });
  assert.match(text(tree), /could not be verified/);
  assert.doesNotMatch(text(tree), /under review|You sent/);
});

test("notification copy supports the app's four locales", () => {
  const expected = [["id", "Notifikasi"], ["tl", "Mga notification"], ["vi", "Thông báo"]] as const;
  for (const [locale, title] of expected) assert.match(text(setup({ locale, activityValue: { ...activity, items: [] }, reportValue: { ...reports, reports: [] } })), new RegExp(title));
});

test("a wallet notice opens its own receipt, and an earlier row says how long ago", () => {
  const routed = { ...activity, items: [{ ...activity.items[0], id: "25791987282128897:payment", createdAt: older }] };
  const tree = setup({ activityValue: routed, reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } });
  assert.ok(nodes(tree).some(node => node.type === "a" && node.props.href === `/activity/${"a".repeat(64)}.25791987282128897.payment`));
  assert.ok(!nodes(tree).some(node => node.type === "a" && String(node.props.href).startsWith("/tx/")));
  assert.match(text(tree), /Earlier.*2d/);
});

test("each confirmed movement writes its own source line, and a plain send names the username", () => {
  const contract = `C${"B".repeat(55)}`;
  const at = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const item = (id: number, direction: "sent" | "received", context?: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    ...activity.items[0], id: `${25791987282128897 + id}:payment`, createdAt: at(id), direction, ...(context ? { context } : {}), ...extra,
  });
  const counterparty = `G${"C".repeat(55)}`;
  const value = { ...activity, identities: [{ address: counterparty, handle: "jamamam", photoUrl: null }], items: [
    item(1, "sent", { type: "campaign-donation", contractId: contract, referenceId: "4", title: null, causeVersion: 2 }),
    item(2, "sent", { type: "disaster-contribution", contractId: contract, referenceId: null, title: null }),
    item(3, "sent", { type: "arisan-funding", contractId: contract, referenceId: "7", title: "Family Circle" }),
    item(4, "sent", { type: "wallet-withdrawal", referenceId: null, title: null }),
    item(5, "received", undefined, { kind: "account-created" }),
    item(6, "sent", undefined, { counterparty }),
    item(7, "received", { type: "campaign-refund", contractId: contract, referenceId: "4", title: null, causeVersion: 2 }),
  ] };
  const tree = setup({ activityValue: value, reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } });
  const rendered = text(tree);
  for (const line of ["Your 2.5 XLM donation was confirmed", "Your 2.5 XLM for disaster relief was confirmed", "Your 2.5 XLM deposit is locked in Family Circle",
    "Your withdrawal of 2.5 XLM was confirmed", "Top up of 2.5 XLM credited", "@jamamam received your 2.5 XLM", "Sent · @jamamam", "Your 2.5 XLM refund arrived"])
    assert.ok(rendered.includes(line), `${line} in ${rendered}`);
  assert.ok(nodes(tree).some(node => node.type === "svg" && node.props["data-icon"] === "RiDoorLockBoxLine"), "a Vault gift has the vault icon");
  assert.ok(nodes(tree).some(node => node.type === "header" && node.props["data-top-bar"] === ""), "the source top bar");
  assert.match(rendered, /Notifications/);
  const tagalog = text(setup({ locale: "tl", activityValue: value, reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } }));
  assert.match(tagalog, /Nakumpirma ang 2\.5 XLM mo para sa tulong sa sakuna/);
  assert.match(tagalog, /Natanggap ni @jamamam ang 2\.5 XLM mo/);
  // Every wallet notice opens its own receipt, never the hash-only page.
  for (const node of nodes(tree).filter(node => node.type === "a")) assert.match(String(node.props.href), /^\/activity\//);
});

test("a USDC movement's notice is exact dollars, as its Activity row ([C30]); XLM notices are unchanged", () => {
  const at = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const item = (id: number, direction: "sent" | "received", extra: Record<string, unknown> = {}) => ({
    ...activity.items[0], id: `${25791987282128897 + id}:payment`, createdAt: at(id), direction, ...extra,
  });
  const value = { ...activity, items: [
    item(1, "sent", { asset: USDC_ACTIVITY_ASSET, amountStroops: "102500000", context: { type: "wallet-withdrawal", referenceId: null, title: null } }),
    item(2, "received", { asset: USDC_ACTIVITY_ASSET, amountStroops: "1000000000", counterparty: `G${"D".repeat(55)}` }),
    item(3, "sent", { amountStroops: "123456789", context: { type: "wallet-withdrawal", referenceId: null, title: null } }),
  ] };
  const rendered = text(setup({ activityValue: value, reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } }));
  assert.ok(rendered.includes("Your withdrawal of $10.25 was confirmed"), rendered);
  assert.match(rendered, /\$100\.00/);
  assert.doesNotMatch(rendered, /10\.25 USDC|100 USDC|≈/);
  // XLM keeps its exact figure and unit.
  assert.ok(rendered.includes("Your withdrawal of 12.3456789 XLM was confirmed"), rendered);
});

test("for a USDC viewer an XLM notice reads its dollars at the time, or Value unavailable, never XLM (owner decision, 7 Dec 2026)", () => {
  const at = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const item = (id: number, extra: Record<string, unknown> = {}) => ({
    ...activity.items[0], id: `${25791987282128897 + id}:payment`, createdAt: at(id), direction: "sent", amountStroops: "123456789",
    context: { type: "wallet-withdrawal", referenceId: null, title: null }, ...extra,
  });
  const value = { ...activity, items: [
    item(1, { usdAtTime: { usdUnits: "30864197", source: "market", pricedAt: "2026-11-28T09:00:00.000Z" } }),
    item(2, { usdAtTime: null }),
    item(3, { asset: USDC_ACTIVITY_ASSET, amountStroops: "20000000" }),
  ] };
  const rendered = text(setup({ activityValue: value, reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } }));
  assert.ok(rendered.includes("Your withdrawal of ≈ $3.08 was confirmed"), rendered);
  assert.ok(rendered.includes("Your withdrawal of Value unavailable was confirmed"), rendered);
  assert.ok(rendered.includes("Your withdrawal of $2.00 was confirmed"), rendered);
  assert.doesNotMatch(rendered, /XLM|12\.34/);
});

test("the sign-up grant's notice names Salapi, never a wallet", () => {
  const at = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const item = (id: number, extra: Record<string, unknown> = {}) => ({
    ...activity.items[0], id: `${25791987282128897 + id}:payment`, createdAt: at(id), direction: "received", ...extra,
  });
  // A USDC viewer's page never carries Friendbot's account creation: the server drops it (marketPriceHistory.ts
  // withValuesAtTime), so only the grant reaches the inbox.
  const value = { ...activity, items: [
    item(1, { asset: USDC_ACTIVITY_ASSET, amountStroops: "1000000000", counterparty: `G${"T".repeat(55)}`, grant: true }),
  ] };
  const empty = { reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } };
  const rendered = text(setup({ activityValue: value, ...empty }));
  assert.ok(rendered.includes("Salapi added $100.00 to your wallet"), rendered);
  assert.ok(rendered.includes("Welcome USDC"), rendered);
  assert.doesNotMatch(rendered, /You received \$100|XLM|≈/);
  // A flag that is not exactly `true` is not trusted: the response is refused as a whole.
  assert.doesNotMatch(text(setup({ activityValue: { ...value, items: [item(1, { grant: "yes" })] }, ...empty })), /Salapi added/);
  const indonesian = text(setup({ locale: "id", activityValue: value, ...empty }));
  assert.ok(indonesian.includes("Salapi menambahkan $100.00 ke wallet kamu"), indonesian);
});

test("inbox read state: a notice since the last visit is new, and the bell keeps its dot until the inbox is opened", () => {
  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
  const now = Date.parse("2026-12-03T10:00:00Z");
  const hour = 60 * 60 * 1000;
  assert.equal(inbox.isNewNotice(new Date(now - hour).toISOString(), null, now), true, "never opened: this week's notices are new");
  assert.equal(inbox.isNewNotice(new Date(now - 30 * 24 * hour).toISOString(), null, now), false, "never opened: older history is not");
  assert.equal(inbox.readInboxMark(ownerId, storage).seenAt, null);
  inbox.noteInboxLatest(ownerId, now - hour, storage);
  assert.equal(inbox.inboxHasNew(inbox.readInboxMark(ownerId, storage), now), true);
  inbox.markInboxSeen(ownerId, now - hour, now, storage);
  const mark = inbox.readInboxMark(ownerId, storage);
  assert.equal(mark.seenAt, now);
  assert.equal(inbox.inboxHasNew(mark, now), false);
  assert.equal(inbox.isNewNotice(new Date(now - hour).toISOString(), mark.seenAt, now), false);
  inbox.noteInboxLatest(ownerId, now + hour, storage);
  assert.equal(inbox.inboxHasNew(inbox.readInboxMark(ownerId, storage), now + 2 * hour), true, "a later movement lights the bell again");
  assert.equal(inbox.readInboxMark("00000000-0000-4000-8000-000000000002", storage).seenAt, null, "another account starts unseen");
  assert.doesNotMatch(store.get(inbox.INBOX_KEY) ?? "", /XLM|G[A-Z2-7]{55}|@/, "only timestamps are stored");
});

test("the inbox copy exists in all four languages with the same placeholders", () => {
  for (const [en, row] of Object.entries(inboxI18n.INBOX_COPY)) {
    const holes = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(",");
    assert.equal(row.length, 3, en);
    for (const line of row) { assert.ok(line.trim(), en); assert.equal(holes(line), holes(en), `${en} → ${line}`); }
  }
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /<InboxBell \/>/);
  assert.match(readFileSync(new URL("../app/globals.css", import.meta.url), "utf8"), /html\[data-inbox-new\] \[data-testid="home-dashboard"\] a\[href="\/notifications"\]::after/);
});

test("Cause v2 news reads as the source's lines and opens the proof or the cause", () => {
  const rate = inbox.causeNoticeRow({ kind: "rate", deployment: "v2", campaignId: "5", title: "Santos family roof", at: latest, stage: 2, stages: 3 }, "en");
  assert.deepEqual(rate, { title: "Santos family roof posted proof. Rate it", subtitle: "Stage 2 of 3 · You gave to this stage", href: "/cause/v2-5/feedback", kind: "rate" });
  assert.equal(inbox.causeNoticeRow({ kind: "rate", deployment: "v2", campaignId: "5", title: "Roof", at: latest, stage: 1, stages: 1 }, "en").subtitle, "You gave to this cause");
  const live = inbox.causeNoticeRow({ kind: "live", deployment: "v2", campaignId: "9", title: "Reading room", at: latest }, "tl");
  assert.equal(live.title, "Live na ang Reading room");
  assert.equal(live.href, "/cause/v2-9");
  // [C2] Notices are { deployment, id } pairs: a v3 notice opens the v3 cause, and its row id never collides with v2's.
  const usdc = { kind: "rate" as const, deployment: "v3" as const, campaignId: "5", title: "Roof", at: latest, stage: 1, stages: 1 };
  assert.equal(inbox.causeNoticeRow(usdc, "en").href, "/cause/v3-5/feedback");
  assert.equal(inbox.causeNoticeRow({ kind: "live", deployment: "v3", campaignId: "9", title: "Reading room", at: latest }, "en").href, "/cause/v3-9");
  assert.equal(inbox.causeNoticeEntryId({ ...usdc, deployment: "v2" }), "cause:rate:5:1", "a Cause v2 notice keeps the row id it had");
  assert.equal(inbox.causeNoticeEntryId(usdc), "cause:rate:v3-5:1");
  const contract = `C${"B".repeat(55)}`;
  const donation = (referenceId: string, causeVersion?: 1 | 2 | 3) => ({ direction: "sent" as const, context: { type: "campaign-donation" as const, contractId: contract, referenceId, title: null, ...(causeVersion ? { causeVersion } : {}) } });
  assert.deepEqual(inbox.donatedCauseV2Ids([donation("5", 2), donation("5", 2), donation("4", 1), donation("7"), donation("1", 3), donation("9", 2), donation("1", 3)]), ["v2-5", "v3-1", "v2-9"],
    "only Cause v2-WASM gifts (XLM v2 and USDC v3), once each, as full route ids");
  const action = readFileSync(new URL("../app/inbox-actions.ts", import.meta.url), "utf8");
  // Each donated id resolves to its own deployment (a bare id from an older page means Cause v2 for one release);
  // "live" notices come from the deployment this account creates on, never from a fixed id.
  assert.match(action, /const route = causeActionRouteId\(value\);/);
  assert.match(action, /const deployment = causeDeployment\(key\);/);
  assert.match(action, /const current = currentCauseDeployment\(wallet\.ownerId\);/);
  assert.doesNotMatch(action, /requireCauseDeployment\("v2"\)/);
  assert.match(action, /getConfirmationWallet\(\)/, "notices are for the signed-in wallet only");
  assert.match(action, /"contribution", \[sc\.u64\(BigInt\(campaign\.id\)\), sc\.addr\(wallet\.address\)\]/, "a rating notice needs this wallet's gift to the stage");
  assert.match(action, /"rating", \[/, "and no rating from it yet");
  assert.match(action, /REVIEW_WINDOW_SECONDS = 7n \* 24n \* 60n \* 60n/, "the proof time is the contract's review deadline minus its 7-day window");
});

test("the result of an identity check is told in the person's language and opens the next step", () => {
  const notice = (result: "approved" | "retry" | "rejected", type: "individual" | "company" = "individual") => ({ kind: "identity" as const, result, type, at: latest });
  assert.deepEqual(inbox.causeNoticeRow(notice("approved"), "en"),
    { title: "Identity check passed", subtitle: "You can start a cause now", href: "/create", kind: "identity" });
  assert.equal(inbox.causeNoticeRow(notice("approved"), "id").title, "Pemeriksaan identitas lolos");
  assert.equal(inbox.causeNoticeRow(notice("retry"), "en").href, "/you/kyc-tier?applicantType=individual", "the check this news is about, not the one furthest along");
  assert.equal(inbox.causeNoticeRow(notice("rejected", "company"), "en").href, "/you/kyc-tier?applicantType=company");
  for (const locale of ["tl", "id", "vi"]) for (const result of ["approved", "retry", "rejected"] as const) {
    const row = inbox.causeNoticeRow(notice(result), locale), en = inbox.causeNoticeRow(notice(result), "en");
    assert.ok(row.title !== en.title && row.subtitle !== en.subtitle, `${locale} ${result}`);
  }
  // A second try, or the organization's own check, is another row; the same result keeps its row, so it is read once.
  assert.equal(new Set([notice("retry"), notice("approved"), notice("approved", "company"), { ...notice("retry"), at: "2026-12-24T01:00:00.000Z" }].map(inbox.causeNoticeEntryId)).size, 4);
  assert.equal(inbox.causeNoticeEntryId(notice("approved")), inbox.causeNoticeEntryId(notice("approved")));
});

// Organizer tips: anonymity is decided per row. Alice's Anonymous tip never notifies the organizer as "@alice", even when
// the page knows @alice from another row (her plain transfer), and even if the row still carried her wallet.
test("an Anonymous tip notifies the organizer as Anonymous, while the same sender's plain transfer keeps her name", () => {
  const alice = `G${"B".repeat(55)}`;
  const organizer = `G${"C".repeat(55)}`;
  const row = (id: string, overrides: Record<string, unknown>) => ({ id, hash: id.startsWith("1") ? "b".repeat(64) : id.startsWith("2") ? "c".repeat(64) : "d".repeat(64),
    createdAt: latest, direction: "received", amountStroops: "50000000", counterparty: alice, kind: "soroban-transfer", asset: XLM_ACTIVITY_ASSET,
    fee: { status: "unavailable" }, ...overrides });
  const value = { ok: true, ownerId, address: organizer, nextCursor: null, identities: [{ address: alice, handle: "alice", photoUrl: null }],
    items: [
      row("10:sac-0", { counterparty: null, tip: { anonymous: true } }), // as the server sends it: no sender wallet
      row("20:sac-0", { tip: { anonymous: true } }), // a row that still carried the wallet is not named either
      row("30:sac-0", {}), // Alice's plain transfer: named
    ] };
  const rendered = text(setup({ activityValue: value, reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } }));
  assert.equal(rendered.split("Anonymous tipped you 5 XLM").length - 1, 2);
  assert.equal(rendered.split("Tip · Anonymous").length - 1, 2);
  assert.equal(rendered.split("@alice sent you 5 XLM").length - 1, 1, "only the plain transfer names her");
  assert.doesNotMatch(rendered, /@alice tipped|Tip · @alice/);
  // A named tip, and the tipper's own sent tip.
  const named = text(setup({ activityValue: { ...value, items: [row("30:sac-0", { tip: { anonymous: false } }), row("40:sac-0", { direction: "sent", counterparty: alice, tip: { anonymous: false } })] },
    reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } }));
  assert.match(named, /@alice tipped you 5 XLM/);
  assert.match(named, /@alice received your 5 XLM tip/);
  // The same tips while the names could not be read: nobody is called Anonymous for it, on neither line.
  const nameless = text(setup({ activityValue: { ...value, identities: [], items: [row("30:sac-0", { tip: { anonymous: false } }), row("40:sac-0", { direction: "sent", tip: { anonymous: false } })] },
    reportValue: { ...reports, reports: [] }, arisanValue: { ...arisanInbox, notifications: [], unreadCount: 0 } }));
  assert.match(nameless, /You received a 5 XLM tip/); assert.match(nameless, /You tipped 5 XLM/); assert.doesNotMatch(nameless, /Anonymous/);
});

test("the Home bell lights for an identity result this device has not seen, and asks for it once in a while", async () => {
  const at = Date.now() - 60_000, dataset: Record<string, string> = {}, saved = new Map<string, string>();
  const document = { documentElement: { dataset } };
  const window = { localStorage: { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) } };
  let asked = 0, leave: unknown;
  const { default: Bell } = appRequire({ globals: { document, window }, stubs: {
    react: { useEffect: (run: () => unknown) => { leave = run(); } },
    "next/navigation": { usePathname: () => "/app" },
    "@/app/inbox-actions": { readInboxLatest: async () => { asked++; return { ownerId, at }; } },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/env": { supabaseConfigured: () => true },
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: ownerId } } } }) } }) },
    "@/lib/ui/screen-settled": { whenScreenSettled: (run: () => void) => { run(); return () => {}; } },
  } })<{ default: () => unknown }>("@/components/InboxBell");
  const visit = async () => { Bell(); await new Promise(resolve => setImmediate(resolve)); (leave as () => void)(); };
  await visit();
  assert.equal(dataset.inboxNew, "");
  // Notifications was opened: the dot goes, and Home does not ask again right after.
  inbox.markInboxSeen(ownerId, at, Date.now(), window.localStorage);
  await visit();
  assert.equal(dataset.inboxNew, undefined);
  assert.equal(asked, 1);
});

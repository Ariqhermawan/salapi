import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { activityStroopsToXlm, walletActivityDetailHref, XLM_ACTIVITY_ASSET, type WalletActivityResult } from "../lib/wallet-activity.ts";
import { inboxTime } from "../lib/i18n/activity-receipts.ts";
import * as arisanGatherings from "../lib/arisan-gatherings.ts";
import { activityCopy } from "../lib/i18n/wallet-activity.ts";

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
const source = ts.transpileModule(readFileSync(new URL("../components/screens/NotificationsScreen.tsx", import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const nodes = (value: unknown): Node[] => Array.isArray(value) ? value.flatMap(nodes) : value && typeof value === "object" && "props" in value ? [value as Node, ...nodes((value as Node).props.children)] : [];
const text = (value: unknown): string => typeof value === "string" || typeof value === "number" ? String(value) : Array.isArray(value) ? value.map(text).join("") : value && typeof value === "object" && "props" in value ? text((value as Node).props.children) : "";

function setup(options: { activityStatus?: string; reportStatus?: string; arisanStatus?: string; activityValue?: unknown; reportValue?: unknown; arisanValue?: unknown; locale?: string } = {}) {
  const { activityStatus = "ready", reportStatus = "ready", arisanStatus = "ready", activityValue = activity, reportValue = reports, arisanValue = arisanInbox, locale = "en" } = options;
  const component = { exports: {} as { default(): unknown } };
  const jsx = (type: unknown, props: Record<string, unknown>) => typeof type === "function" ? type(props) : { type: String(type), props };
  const react = { useEffect() {}, useRef(value: unknown) { return { current: value }; } };
  runInNewContext(source, { module: component, exports: component.exports, Date, Intl,
    require(name: string) {
      if (name === "react") return react;
      if (name === "next/image") return { default: (props: Record<string, unknown>) => jsx("img", props) };
      if (name === "next/link") return { default: (props: Record<string, unknown>) => jsx("a", props) };
      if (name === "@/components/ui/kit") return { AppBar: ({ title, leading }: Record<string, unknown>) => jsx("header", { children: [title, leading] }), IconButton: ({ ariaLabel, ...props }: Record<string, unknown>) => jsx("button", { ...props, "aria-label": ariaLabel }), Ico: { back: () => null, bell: () => null, send: () => null, arrowDown: () => null, chev: () => null } };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      if (name === "@/lib/i18n/wallet-activity") return { activityCopy, activityDayLabel: (value: string, selectedLocale: string) => {
        const date = new Date(value), now = new Date();
        return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
          ? activityCopy(selectedLocale as "en" | "id" | "tl" | "vi")("today") : activityCopy(selectedLocale as "en" | "id" | "tl" | "vi")("yesterday");
      } };
      if (name === "@/lib/cause-reports") return {
        isCauseReportId: (value: unknown) => typeof value === "string" && /^[1-9]\d{0,19}$/.test(value),
        isCauseReportStatus: (value: unknown) => ["received", "under_review", "resolved", "no_action"].includes(String(value)),
        isReportEntityType: (value: unknown) => ["cause", "ngo", "organizer"].includes(String(value)),
        isReportUuid: (value: unknown) => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value),
      };
      if (name === "@/lib/arisan-gatherings") return arisanGatherings;
      if (name === "@/lib/ui/useOwnedAccountRead") return { useOwnedAccountRead(path: string, validate: (value: unknown) => boolean) {
        const isActivity = path === "/api/account/activity";
        const isReport = path === "/api/cause-reports";
        const value = isActivity ? activityValue : isReport ? reportValue : arisanValue;
        const status = isActivity ? activityStatus : isReport ? reportStatus : arisanStatus;
        return { status: status === "ready" && !validate(value) ? "unavailable" : status, value: status === "ready" && validate(value) ? value : null, refresh() {} };
      } };
      if (name === "@remixicon/react") return new Proxy({}, { get: (_, icon) => () => jsx("svg", { "data-icon": String(icon) }) });
      if (name === "@/lib/i18n/activity-receipts") return { inboxTime };
      if (name === "@/lib/wallet-activity") return { activityStroopsToXlm, walletActivityDetailHref, isWalletActivityCursor: (value: unknown) => typeof value === "string" && /^\d+$/.test(value), USDC_TESTNET_ISSUER: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", USDC_TESTNET_SAC: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
      if (name.endsWith(".module.css")) return { default: {} };
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx };
      throw Error(`Unexpected notifications dependency ${name}`);
    },
  });
  return component.exports.default();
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

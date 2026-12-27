// Salapi's own lint rules (eslint-rules.mjs), each run on the real code it is about: the old line must fail and the line
// that replaced it must pass. The checks go through eslint.config.mjs, so a path the config stopped covering fails too.
import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });
/** The salapi rules a piece of code breaks, one entry per place. */
async function broken(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  assert.equal(result.fatalErrorCount, 0, result.messages[0]?.message);
  return result.messages.map(message => message.ruleId ?? "").filter(rule => rule.startsWith("salapi/"));
}

const CASES: { rule: string; file: string; what: string; old: string; now: string }[] = [
  { rule: "unread-as-empty", file: "app/owned-causes-actions.ts", what: "a cover that could not be read looked like a cause without photos (1afe3f5f)",
    old: `const photos = await Promise.all([covers("v1", v1), covers("v2", v2)].map(read => read.catch(() => [])));`,
    now: `const photos = await Promise.all([covers("v1", v1), covers("v2", v2)].map(read => read.catch(() => null)));` },
  { rule: "unread-as-empty", file: "lib/server/causeV5News.ts", what: "News said nothing about a supported cause it could not read (6a199b6a)",
    old: `async function read() { try { return await causes(); } catch { return []; } }`, now: `async function read() { try { return await causes(); } catch { return null; } }` },
  { rule: "unguarded-confirm", file: "components/screens/TipScreen.tsx", what: "a second tap on Review tip sent the tip (b76e9be6)",
    old: "import { confirmOrganizerTip } from \"@/app/organizer-tip-actions\"; export function Tip({ id }: { id: string }) { const confirmTip = () => { void confirmOrganizerTip(id); }; return <CtaBar><WalletButton onClick={confirmTip}>{c(\"Confirm tip\")}</WalletButton></CtaBar>; }",
    now: "import { confirmOrganizerTip } from \"@/app/organizer-tip-actions\"; export function Tip({ id }: { id: string }) { const confirmTip = () => { void confirmOrganizerTip(id); }; return <CtaBar approves={id}><WalletButton onClick={confirmTip}>{c(\"Confirm tip\")}</WalletButton></CtaBar>; }" },
  { rule: "unguarded-confirm", file: "components/screens/CauseV2DetailScreen.tsx", what: "the rating sheet opened under a finger with five stars chosen (26 Dec 2026)",
    old: "import { causeV2ConfirmRating } from \"@/app/cause-v2-actions\"; export function Rate({ id }: { id: string }) { async function sendRating() { await causeV2ConfirmRating(id); } return <CauseSheet><button onClick={() => void sendRating()}>{t(\"Send rating\")}</button></CauseSheet>; }",
    now: "import { causeV2ConfirmRating } from \"@/app/cause-v2-actions\"; export function Rate({ id, open }: { id: string; open: boolean }) { async function sendRating() { await causeV2ConfirmRating(id); } return <CauseSheet><Guarded on={open}><button onClick={() => void sendRating()}>{t(\"Send rating\")}</button></Guarded></CauseSheet>; }" },
  { rule: "unguarded-confirm", file: "components/screens/PrototypeCreateCauseScreen.tsx", what: "one tap too many on the last step launched the cause (26 Dec 2026)",
    old: "export function Create({ actions, id }: Props) { async function confirmLaunch() { await actions.confirmPublish(id); } return <section><Btn onClick={() => ready ? void confirmLaunch() : close()}>{c(\"Confirm\")}</Btn></section>; }",
    now: "export function Create({ actions, id }: Props) { async function confirmLaunch() { await actions.confirmPublish(id); } return <Guarded><Btn onClick={() => ready ? void confirmLaunch() : close()}>{c(\"Confirm\")}</Btn></Guarded>; }" },
  { rule: "unguarded-confirm", file: "components/cause-v5/WithdrawSheet.tsx", what: "a button kept in a variable and drawn outside a guard",
    old: "export function Withdraw({ actions, id }: Props) { let foot; foot = <WalletButton onClick={() => void actions.confirmWithdraw(id)} />; return <section>{foot}</section>; }",
    now: "export function Withdraw({ actions, id }: Props) { let foot; foot = <WalletButton onClick={() => void actions.confirmWithdraw(id)} />; return <WalletSheet footer={foot} />; }" },
  { rule: "unguarded-confirm", file: "components/screens/SendScreen.tsx", what: "a panel of its own takes the guard's hook",
    old: "export function Send({ actions, id }: Props) { return <div><button onClick={() => void actions.confirmSend(id)} /></div>; }",
    now: "export function Send({ actions, id }: Props) { const guard = usePressGuard(dock, true, id); return <div ref={dock} {...guard}><button onClick={() => void actions.confirmSend(id)} /></div>; }" },
  { rule: "unguarded-confirm", file: "app/sprint-2/settlement/SettlementForm.tsx", what: "an action handed on under a name that hides what it does",
    old: "export const Form = ({ actions }: Props) => <Review go={actions.confirm} />;", now: "export const Form = ({ actions }: Props) => <Review onConfirm={actions.confirm} />;" },
  { rule: "unguarded-confirm", file: "app/sprint-2/settlement/SettlementForm.tsx", what: "and one wrapped on the way",
    old: "export const Form = ({ actions, id }: Props) => <Review go={() => void actions.confirm(id)} />;", now: "export const Form = ({ actions, id }: Props) => <Review onConfirm={() => void actions.confirm(id)} />;" },
  { rule: "unguarded-confirm", file: "components/screens/SendScreen.tsx", what: "an action taken out of the ones a screen is given",
    old: "export function Send({ actions, id }: Props) { const { confirmSend } = actions; return <button onClick={() => void confirmSend(id)} />; }",
    now: "export function Send({ actions, id }: Props) { const { confirmSend } = actions; return <Guarded step={id}><button onClick={() => void confirmSend(id)} /></Guarded>; }" },
  { rule: "unguarded-confirm", file: "components/screens/SendScreen.tsx", what: "a form that sends, beside words and a sheet that only say confirm",
    old: "export const Send = ({ actions }: Props) => <form action={async () => { await actions.confirmSend(); }}><button /></form>;",
    now: "export const Send = ({ actions, confirmOpen, copy }: Props) => <WalletSheet open={confirmOpen} title={copy.confirm}><form action={async () => { await actions.confirmSend(); }}><button /></form></WalletSheet>;" },
  { rule: "unguarded-confirm", file: "components/screens/CauseV2ManageScreen.tsx", what: "a switch or a saved edit is no approval",
    old: "export const Row = ({ actions, id }: Props) => <button onClick={() => void actions.confirmSetting(id)} />;",
    now: "export const Row = ({ actions, id }: Props) => <><button role=\"switch\" aria-checked={on} onClick={() => void actions.confirmSetting(id)} /><button onClick={() => void actions.confirmGoalEdit(id)} /></>;" },
  { rule: "setting-owner", file: "components/screens/PrototypeHomeScreen.tsx", what: "the balance pill kept its own currency (Dec 2026)",
    old: `function save(currency: string) { try { window.localStorage.setItem("salapi_home_balance_currency.v1", currency); } catch { /* memory only */ } }`,
    now: `function save(currency: string) { setDisplayCurrency(currency); }` },
  { rule: "setting-owner", file: "components/screens/CauseV2DetailScreen.tsx", what: "bookmarks lived in one browser only (30b78801)",
    old: `const raw: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");`, now: `const saved = useSavedCauses();` },
  { rule: "setting-owner", file: "components/screens/SecurityScreen.tsx", what: "Hide balance had a key per screen (0e1328cd)",
    old: `try { setHideBalance(localStorage.getItem(HIDE_BALANCE_KEY) === "1"); } catch { /* shown */ }`, now: `const hidden = useHideBalance();` },

  { rule: "raw-error-text", file: "app/actions.ts", what: "Send answered with the chain's words (779893e5)",
    old: `export async function send() { try { await pay(); } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Your transfer could not be confirmed." }; } }`,
    now: `export async function send() { try { await pay(); } catch (error) { return stellarFailure(error instanceof Error ? error.message : "Your transfer could not be confirmed."); } }` },
  { rule: "raw-error-text", file: "app/disaster-v4-actions.ts", what: "the Vault contribution did too (779893e5)",
    old: `export async function give() { try { await pay(); } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Contribution failed" }; } }`,
    now: `export async function give() { try { await pay(); } catch (error) { return { ok: false as const, error: stellarFailure(error instanceof Error ? error.message : "Contribution failed").error }; } }` },
  { rule: "raw-error-text", file: "components/screens/OrganizerProfileScreen.tsx", what: "and so did a screen (6d15f343)",
    old: `load().catch(reason => setError(reason instanceof Error ? reason.message : "Organizer causes could not be loaded."));`,
    now: `load().catch(() => setError(c("Organizer causes could not be loaded.")));` },

  { rule: "untranslated-text", file: "components/DisasterPartnersV4.tsx", what: "the whole Disaster Vault stayed English (68e1250a)",
    old: `export const Panel = () => <p>Partner assignments appear when the v4 Testnet contract is configured.</p>;`,
    now: `export const Panel = () => <p>{copy("Partner assignments appear when the v4 Testnet contract is configured.")}</p>;` },
  { rule: "untranslated-text", file: "app/vault/legacy-d3/page.tsx", what: "so did the D3 archive (6e265d2c)",
    old: `export const Title = () => <h2>Original pool balance</h2>;`, now: `export const Title = () => <h2>{copy("Original pool balance")}</h2>;` },
  { rule: "untranslated-text", file: "components/vault/VaultPoolPending.tsx", what: "and the words a screen reader says (0d7e54b7)",
    old: `export const Pool = () => <section aria-label="Shared pool balance" />;`, now: `export const Pool = () => <section aria-label={copy("Shared pool balance")} />;` },

  { rule: "date-time-zone", file: "lib/i18n/activity-receipts.ts", what: "a receipt showed the server's day (3b23f8f0)",
    old: `export const day = (date: Date) => new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(date);`,
    now: `export const day = (date: Date, timeZone?: string) => new Intl.DateTimeFormat("en", { timeZone, day: "numeric", month: "short", year: "numeric" }).format(date);` },
  { rule: "date-time-zone", file: "components/screens/PrototypeCreateCauseScreen.tsx", what: "Create cause's end date broke hydration (771614ea)",
    old: "export const ends = (endDate: string, tag: string) => new Date(`${endDate}T12:00:00`).toLocaleDateString(tag, { day: \"numeric\", month: \"short\", year: \"numeric\" });",
    now: "export const ends = (endDate: string, tag: string) => new Date(`${endDate}T12:00:00Z`).toLocaleDateString(tag, { timeZone: \"UTC\", day: \"numeric\", month: \"short\", year: \"numeric\" });" },
];

for (const { rule, file, what, old, now } of CASES) test(`${rule}: ${what}`, async () => {
  assert.deepEqual(await broken(file, old), [`salapi/${rule}`], "the old line must fail");
  assert.deepEqual(await broken(file, now), [], "the line that replaced it must pass");
});

test("the same mistakes in their other shapes", async () => {
  const shapes: [rule: string, count: number, code: string][] = [
    ["raw-error-text", 2, 'load().catch(e => { setError(e.message); setNotice(String(e)); });'],
    ["raw-error-text", 2, 'export function f() { try { g(); } catch (e) { setError((e as Error).message); return { error: `Failed: ${(e as Error).message}` }; } }'],
    ["untranslated-text", 3, 'export const A = () => <p title={"Your balance"}>{ok ? "Payment sent" : "Payment failed"}</p>;'],
    ["date-time-zone", 2, 'export const d = [at.toLocaleString(tag, { month: "short", day: "numeric" }), Intl.DateTimeFormat(tag).format(at)];'],
  ];
  for (const [rule, count, code] of shapes) assert.deepEqual(await broken("components/Shape.tsx", code), Array(count).fill(`salapi/${rule}`), code);
  // A handler written out, a zero in units and an empty map say the same; a function inside a catch, and a list that holds something, do not.
  const nothing = ["read().catch(() => { return []; });", "read().catch(() => 0n);", "read().catch(() => [] as string[]);", "read().catch(() => new Map<string, string>());", 'function f() { try { return g(); } catch (error) { log(error); return "0"; } }'];
  for (const code of nothing) assert.deepEqual(await broken("lib/server/shape.ts", code), ["salapi/unread-as-empty"], code);
  for (const code of ["read().catch(() => undefined);", "read().catch(() => [last]);", "function f() { try { g(); } catch { later(() => { return []; }); } }", "const none = () => [];"]) assert.deepEqual(await broken("lib/server/shape.ts", code), [], code);
  // An answer's own message, a number and the reader's zone are none of them.
  assert.deepEqual(await broken("components/Shape.tsx", 'setError(answer.message); export const n = [total.toLocaleString(tag, { maximumFractionDigits: 2 }), Intl.DateTimeFormat().resolvedOptions().timeZone];'), []);
});

test("a browser test never waits for networkidle, which Create and Home never reached: 10 s lost on every open (27 Dec 2026)", async () => {
  const rules = async (filePath: string, code: string) => (await eslint.lintText(code, { filePath }))[0].messages.map(message => message.ruleId);
  for (const file of ["e2e/one-page-screens.spec.ts", "e2e/helpers.ts", "e2e/helpers/create-session.ts"]) {
    for (const old of ['await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});', 'await page.goto("/app", { waitUntil: "networkidle" });'])
      assert.deepEqual(await rules(file, old), ["no-restricted-syntax"], `${file}: ${old}`);
    assert.deepEqual(await rules(file, 'const settled = untilSettled(page); await page.goto("/create", { waitUntil: "domcontentloaded" }); await settled();'), [], file);
  }
});

test("the team's own pages, product names and single words stay out", async () => {
  assert.deepEqual(await broken("app/admin/page.tsx", `export const Head = () => <h1>All accounts today</h1>;`), []);
  assert.deepEqual(await broken("components/Badge.tsx", `export const Badge = () => <p title="Disaster Vault"><input placeholder="https://maps.app.goo.gl/..." />Stellar Testnet <b>USDC</b> →</p>;`), []);
  assert.deepEqual(await broken("components/I18nProvider.tsx", `localStorage.setItem(CURRENCY_PREF_KEY, choice);`), [], "the owner itself");
});

test("a name nobody reads is an error in server and money code, where it is often what a lost check left behind", async () => {
  const severity = async (filePath: string, code: string) => (await eslint.lintText(code, { filePath }))[0].messages.filter(message => message.ruleId === "@typescript-eslint/no-unused-vars").map(message => message.severity);
  // Checks like ours, whole and then without the part that decides.
  const lost: [file: string, whole: string, left: string][] = [
    ["lib/server/causeWallet.ts", "export const goes = async () => { const [cause, held] = await Promise.all([readCauseV5(), causeHeld()]); return cause?.campaign.frozenAt === null && !held; };", " && !held"],
    ["lib/server/verifiedAccountOwner.ts", "export async function owner(expected: unknown) { const { ownerId } = await identity(); return ownerId === expected ? ownerId : null; }", " === expected ? ownerId : null"],
    ["app/cause-v1-actions.ts", 'import { causeRaisedUnits } from "@/lib/cause-money"; export async function edit(goal: bigint) { if (goal < causeRaisedUnits(row)) return no("goal"); return save(goal); }', 'if (goal < causeRaisedUnits(row)) return no("goal"); '],
    ["app/api/cron/usdc-grants/route.ts", "export async function GET(request: Request) { if (!allowed(request)) return refused(); return run(); }", "if (!allowed(request)) return refused(); "],
  ];
  for (const [file, whole, part] of lost) assert.deepEqual([await severity(file, whole), await severity(file, whole.replace(part, ""))], [[], [2]], file);
});

test("words are never drawn in the orange of borders and icons, which is 2.8 to 1 on white (25 Dec 2026)", () => {
  const root = new URL("..", import.meta.url), faint: string[] = [];
  for (const folder of ["app", "components"]) for (const file of readdirSync(new URL(folder, root), { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".module.css")) continue;
    const css = readFileSync(new URL(`${folder}/${file.replaceAll("\\", "/")}`, root), "utf8").replace(/\/\*[^]*?\*\//g, "");
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      if (/(?:^|[;\s])color:\s*var\(--(?:sl-)?warning-base/.test(body) && selector.split(",").some(one => !/svg\s*$/.test(one))) faint.push(`${file}: ${selector.trim()}`);
  }
  assert.deepEqual(faint, [], "use var(--sl-warning)");
});

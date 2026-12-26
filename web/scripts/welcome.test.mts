import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  freshWelcomeGifts, isWelcomeEntry, WELCOME_AMOUNTS, WELCOME_CAUSES, WELCOME_COOKIE, WELCOME_FORGET_COOKIE, WELCOME_MAX_AGE, welcomeCauses, welcomeDue, welcomeGiftIds,
  welcomeSeenCookie,
} from "../lib/welcome.ts";
import { WELCOME_COPY, welcomeCopy, WELCOME_TITLE } from "../lib/i18n/welcome.ts";
import { GOOGLE_OWN_ORIGIN, googleSignInPlan } from "../lib/auth/google-own-domain.ts";
import type { HomeCause, HomePublicDonation } from "../lib/home-campaigns.ts";

// The guest welcome, Welcome A v2 (Ariq, 18 Dec 2026; docs/product/plan-v42.md, handoff WELCOME-A-V2): who sees it,
// which causes it tells, which live gifts it toasts, and its copy in the four languages. E2E: e2e/welcome.spec.ts.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const NOW = 1_800_000_000;
const DAY = 86_400;
function cause(id: string, fields: Partial<HomeCause> = {}): HomeCause {
  return { id, title: `Cause ${id}`, category: "Community", coverSrc: null, createdAt: String(NOW - 40 * DAY), fundingDeadline: String(NOW + DAY),
    goal: "1000000000", total: fields.netTotal ?? "100000000", netTotal: "100000000", recentDonorCount: 0, ...fields };
}
const gift = (id: string, createdAt: number): HomePublicDonation => ({ id, amountStroops: "50000000", createdAt: String(createdAt), display: { kind: "anonymous" } });

test("the welcome shows only to a guest who has not seen it, where sign-in exists", () => {
  const guest = { seen: undefined, signedIn: false, enabled: true };
  assert.equal(welcomeDue(guest), true);
  assert.equal(welcomeDue({ ...guest, seen: "1" }), false, "seen once, never again");
  assert.equal(welcomeDue({ ...guest, seen: "0" }), true);
  assert.equal(welcomeDue({ ...guest, signedIn: true }), false, "a Supabase session never gets it");
  assert.equal(welcomeDue({ ...guest, enabled: false }), false, "no sign-in to offer, no welcome");
});

test("only Home's door shows it, also when a guest taps Home from another screen; a direct link never marks it seen", () => {
  for (const path of ["/", "/app"]) assert.equal(isWelcomeEntry(path), true);
  for (const path of ["/causes", "/cause/v3-14", "/signin", "/r/ABC", "/app/", "/vault", "", null, undefined]) assert.equal(isWelcomeEntry(path), false);
  const provider = read("../components/welcome/WelcomeProvider.tsx");
  // Seen is written only by Continue as guest (dismiss), never on a page load; a session takes it away again.
  assert.equal(provider.match(/document\.cookie = welcomeSeenCookie/g)?.length, 1);
  assert.equal(provider.match(/document\.cookie = /g)?.length, 2);
  assert.match(provider, /const dismiss = useCallback\(\(\) => \{\s*document\.cookie = welcomeSeenCookie\([^;]*;\s*setDismissed\(true\);/);
  // Open wherever the current path is Home's door, not only for a document that opened there (Farrel, 18 Dec 2026:
  // a guest who came in by /causes and tapped Home got Home without it).
  assert.match(provider, /const open = \(due \|\| asked\) && own && !dismissed && isWelcomeEntry\(pathname\);/);
  // The web version's Sign in on the profile opens it again (Ariq, 20 Dec 2026); Continue as guest closes it again.
  assert.match(provider, /const reopen = useCallback\(\(\) => \{ setDismissed\(false\); setAsked\(true\); \}, \[\]\);/);
  assert.match(provider, /setDismissed\(true\);\s*setAsked\(false\);/);
  const settings = read("../components/screens/SettingsScreen.tsx");
  assert.match(settings, /function signInGuest\(\) \{\s*if \(!web\) \{ router\.push\("\/signin\?next=%2Fyou"\); return; \}\s*welcome\.reopen\(\);/);
  assert.match(read("../components/HomeAccountButton.tsx"), /if \(welcomeOpen && open\) setOpen\(false\);/);
  assert.doesNotMatch(provider, /useState\(\(\) => isWelcomeEntry/);
});

test("Continue with Google leaves for Sign in from the welcome, never through Home, and marks nothing seen", () => {
  const welcome = read("../components/welcome/Welcome.tsx");
  const signIn = welcome.match(/const signIn = useCallback\(\(next: string\) => \{([\s\S]*?)\}, \[/)?.[1] ?? "";
  assert.match(signIn, /router\.push\(`\/signin\?next=/);
  assert.doesNotMatch(signIn, /dismiss\(/, "dismiss closes the welcome and shows Home while Sign in loads");
  assert.doesNotMatch(signIn, /remember|document\.cookie/, "a guest who leaves Sign in gets the welcome again, not Home");
  assert.doesNotMatch(welcome, /onGuestSignIn/);
  assert.doesNotMatch(read("../components/welcome/WelcomeProvider.tsx"), /remember/);
  assert.match(welcome, /router\.prefetch\("\/signin"\)/);
});

test("on a computer and a phone Continue with Google signs in from the welcome, the Quick donate gate and Home in one tap, never in a popup; an in-app browser gets Sign in", () => {
  const hook = read("../components/useGoogleDirect.ts");
  // Wherever Sign in runs Option B on the canonical origin, with a client and Supabase (Welcome A, Ariq 20 Dec 2026).
  assert.match(hook, /const ownPlan = \(ownOrigin: string\) => googleSignInPlan\(\{[\s\S]*?\}, ownOrigin\)\.own !== null;/);
  // Anything but the canonical origin only for the harness's own config, which production never has.
  assert.match(hook, /harness \? \(\) => ownPlan\(ownOrigin\) : browserDirect, serverDirect\)/);
  assert.match(hook, /const ownOrigin = harness\?\.ownOrigin \?\? GOOGLE_OWN_ORIGIN;/);
  const plan = (userAgent: string, standalone = false, maxTouchPoints = 5) => googleSignInPlan({ userAgent, maxTouchPoints, origin: GOOGLE_OWN_ORIGIN, standalone }).own;
  // Android Chrome: Chrome's account list over the page, Google's page behind it; iPhone Safari: Google's page in this tab.
  assert.equal(plan("Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"), "redirect");
  assert.equal(plan("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"), "redirect");
  assert.equal(plan("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", true), "redirect", "the iOS home-screen app");
  assert.equal(plan("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", false, 0), "popup");
  // Google refuses in-app browsers (Instagram, TikTok, any Android WebView an app opens a link in): the caller opens Sign
  // in, with its Open in browser help.
  for (const userAgent of [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0",
    "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 trill_350000 BytedanceWebview/d8a21c6",
    "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36",
  ]) assert.equal(plan(userAgent), null, userAgent);
  assert.match(hook, /Boolean\(googleWebClientId\(\)\) && !isLocalPreview && supabaseConfigured\(\) && ownPlan\(GOOGLE_OWN_ORIGIN\)/);
  // Google's page in this tab (Option B "redirect"), never a popup window (Farrel, 19 Dec 2026).
  assert.match(hook, /createGoogleOwnDomain\(\{ clientId, mode: "redirect", ownOrigin \}/);
  assert.doesNotMatch(hook, /mode: "popup"|window\.open/);
  // Chrome's account list first where Chrome has it, as on a phone: no await before it inside the click.
  assert.match(hook, /const sheetOn = useSyncExternalStore\(noSubscription, browserSheet, serverSheet\) && direct;/);
  assert.match(hook, /createGoogleSheet\(\{ clientId, origin: window\.location\.origin \}, \{ credentials: navigator\.credentials \}/);
  assert.match(hook, /const start = useCallback\(\(next: string\) => \{\s*asked\.current = next;\s*const sheet = sheetControl\.current;\s*if \(!sheet\?\.ready\(\)\) return own\(next\);\s*const slow = setTimeout\([^\n]*\);\s*void sheet\.run\(\)/);
  assert.match(hook, /outcome === "page-now" && !own\(next\)/);
  assert.match(hook, /auth\.signInWithIdToken\(\{ provider: "google", token, nonce: rawNonce \}\)/);
  // The same end as Sign in: a real session, the post-login action, then the destination replaces the page.
  assert.match(hook, /data\.session\.user\.is_anonymous !== true/);
  assert.match(hook, /const result = await completeGoogleSignIn\(next\);\s*if \(!result\.ok\) throw[^;]*;\s*markSignInPending\(by\);\s*window\.location\.replace\(result\.destination\);/);
  assert.match(hook, /router\.push\(`\/signin\?error=oauth&next=\$\{encodeURIComponent\(asked\.current\)\}`\)/);
  assert.doesNotMatch(hook, /localStorage|sessionStorage|id_token|console\./);
  const welcome = read("../components/welcome/Welcome.tsx");
  assert.match(welcome, /const signIn = useCallback\(\(next: string\) => \{\s*if \(direct\.start\(next\)\) return;\s*router\.push\(`\/signin\?next=\$\{encodeURIComponent\(next\)\}`\);/);
  assert.match(welcome, /data-testid="welcome-google"\s*disabled=\{googleBusy\}/);
  const quick = read("../components/web/WebQuickDonate.tsx");
  assert.match(quick, /const signIn = \(amount: AmountCarried\) => \{\s*if \(direct\.start\(causeV2DonatePath\(cause\.id, "amount", amount\)\)\) return;\s*leaving\.current = true;/);
  // Home's guest pill too (Ariq, 20 Dec 2026: "sign in di home web langsung ke google juga"): Google from Home on a
  // computer, back to /app; its link stays Sign in for a phone, a new tab, or a browser where the hook cannot run.
  const home = read("../components/screens/PrototypeHomeScreen.tsx");
  assert.match(home, /function GuestSignIn\(\{ grant, children \}[^)]*\) \{\s*const \{ locale \} = useT\(\);\s*const direct = useGoogleDirect\(\);/);
  assert.match(home, /href=\{`\/signin\?next=\$\{encodeURIComponent\("\/app"\)\}`\}/);
  assert.match(home, /if \(event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey\) return;[^\n]*\n\s*if \(busy \|\| direct\.start\("\/app"\)\) event\.preventDefault\(\);/);
  // Only the guest card mounts it, so a signed-in Home prepares no Google attempt.
  assert.equal(home.match(/useGoogleDirect\(\)/g)?.length, 1);
  assert.match(home, /<strong>\{copy\("Guest account"\)\}<\/strong>\{guestSignIn\}/);
});

test("the seen cookie lasts a year, for the whole site, first-party", () => {
  assert.equal(WELCOME_COOKIE, "salapi_welcome");
  assert.equal(WELCOME_MAX_AGE, 31_536_000);
  assert.equal(welcomeSeenCookie(true), "salapi_welcome=1; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
  assert.equal(welcomeSeenCookie(false), "salapi_welcome=1; Path=/; Max-Age=31536000; SameSite=Lax");
  assert.equal(WELCOME_FORGET_COOKIE, "salapi_welcome=; Path=/; Max-Age=0; SameSite=Lax");
  // The root layout decides before the first paint, from the cookie and the auth cookie, in the landing's frame too.
  const layout = read("../app/layout.tsx");
  assert.match(layout, /welcomeDue\(\{ seen: jar\.get\(WELCOME_COOKIE\)\?\.value, signedIn,/);
  assert.doesNotMatch(layout, /sec-fetch-dest/);
  // A session forgets Continue as guest (Ariq, 25 Dec 2026): signing out leads to the welcome, not to a guest's Home. The
  // CI server has no Supabase, so no browser spec can hold a session.
  assert.match(layout, /<WelcomeProvider due=\{welcome\} signedIn=\{signedIn\}>/);
  assert.match(read("../components/welcome/WelcomeProvider.tsx"), /if \(signedIn && [^\n]*document\.cookie = WELCOME_FORGET_COOKIE/);
});

test("the welcome tells Home's Trending causes first, then the other open causes in the Causes list's order, five at most", () => {
  // Welcome B (Ariq, 20 Dec 2026): one Trending cause no longer loops on itself, so Up next always has a cause.
  assert.equal(WELCOME_CAUSES, 5);
  const catalog = { now: String(NOW), causes: [
    cause("v3-1", { recentDonorCount: 3 }),
    cause("v3-2", { recentDonorCount: 9 }),
    cause("v3-3", { recentDonorCount: 1 }),
    cause("v3-4", { recentDonorCount: 12, paused: true }),
    cause("v3-5", { recentDonorCount: 20, netTotal: "1000000000" }),
  ] };
  assert.deepEqual(welcomeCauses(catalog).map(item => item.id), ["v3-2", "v3-1", "v3-3"],
    "Trending first, most donors first, then the open causes left; never a paused or full one");
  // One Trending cause among quiet ones (Production, 20 Dec 2026): it leads, the newest open causes follow, five in all.
  const one = { now: String(NOW), causes: [
    cause("v3-20"), cause("v3-19"), cause("v3-18", { recentDonorCount: 6 }), cause("v3-17"), cause("v3-16"), cause("v3-15"), cause("v3-14"),
  ] };
  assert.deepEqual(welcomeCauses(one).map(item => item.id), ["v3-18", "v3-20", "v3-19", "v3-17", "v3-16"]);
  const quiet = { now: String(NOW), causes: [cause("v3-7"), cause("v3-8"), cause("v3-9", { fundingDeadline: String(NOW - 1) })] };
  assert.deepEqual(welcomeCauses(quiet).map(item => item.id), ["v3-7", "v3-8"], "no Trending cause: the open ones, in the list's order");
  assert.deepEqual(welcomeCauses({ now: String(NOW), causes: [] }), []);
  // Trending already fills the story: nothing is added, and the rest of Trending waits.
  const many = { now: String(NOW), causes: [cause("v3-30"), ...Array.from({ length: 12 }, (_, index) => cause(`v3-${index + 1}`, { recentDonorCount: 3 + index }))] };
  assert.deepEqual(welcomeCauses(many).map(item => item.id), ["v3-12", "v3-11", "v3-10", "v3-9", "v3-8"]);
});

test("a live gift toasts once, oldest first; gifts already there when the welcome opened never toast", () => {
  const causes = [cause("v3-1"), cause("v3-2")];
  const first = new Map([["v3-1", [gift("1", NOW - 600)]]]);
  const seen = welcomeGiftIds(first);
  assert.deepEqual(freshWelcomeGifts(seen, first, causes), []);
  // Each cause counts its own donations: cause 2's donation 1 is a new gift, not cause 1's again.
  const next = new Map([["v3-1", [gift("2", NOW - 10), gift("1", NOW - 600)]], ["v3-2", [gift("1", NOW - 20)]]]);
  assert.deepEqual(freshWelcomeGifts(seen, next, causes).map(item => `${item.cause.id}:${item.donation.id}`), ["v3-2:1", "v3-1:2"]);
  for (const key of welcomeGiftIds(next)) seen.add(key);
  assert.deepEqual(freshWelcomeGifts(seen, next, causes), []);
  // A cause the welcome does not tell is never toasted.
  assert.deepEqual(freshWelcomeGifts(new Set(), next, [causes[0]]).map(item => item.cause.id), ["v3-1", "v3-1"]);
});

test("the guest's amounts are the handoff's chips, and the guest path prepares and sends nothing", () => {
  assert.deepEqual([...WELCOME_AMOUNTS], [2, 5, 10, 20]);
  for (const file of ["../components/welcome/Welcome.tsx", "../components/welcome/WelcomeSheet.tsx", "../components/web/GuestDonate.tsx"]) {
    assert.doesNotMatch(read(file), /from "@\/(app|lib\/server|lib\/wallet)|"use server"|submitTransaction|signTransaction/, file);
  }
});

// The toast's avatar (handoff §6, mockup .toast .av, 19 Dec 2026): the account's photo, else its initial in the brand
// circle at 14px/700, never the app's pastel initials; an anonymous gift keeps the heart.
test("a gift's toast shows the account photo, else its initial in the brand circle", () => {
  const welcome = read("../components/welcome/Welcome.tsx");
  assert.match(welcome, /\{handle && photo \? <AccountAvatar [^>]*photoUrl=\{photo\} size=\{32\}/);
  assert.match(welcome, /<span className=\{styles\.av\} aria-hidden="true">\{handle \? handle\[0\]\.toUpperCase\(\) : <RiHeart3Fill size=\{14\} \/>\}<\/span>/);
  assert.match(read("../components/welcome/Welcome.module.css"), /\.av \{[^}]*width:32px; height:32px;[^}]*background:#335cff; color:#fff; font-size:14px; font-weight:700; \}/);
});

test("every welcome phrase has Tagalog, Indonesian and Vietnamese, with the same placeholders, and no QA", () => {
  for (const [english, row] of Object.entries(WELCOME_COPY)) {
    assert.equal(row.length, 3, english);
    const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(",");
    for (const text of row) {
      assert.ok(text.trim(), english);
      assert.equal(holes(text), holes(english), `${english} → ${text}`);
      assert.doesNotMatch(text, /\bQA\b/);
    }
  }
  assert.equal(welcomeCopy("id", "Sign in to donate {amount}", { amount: "$5" }), "Masuk untuk berdonasi $5");
  assert.equal(welcomeCopy("en", "{name} just gave {amount}", { name: "@ana", amount: "$2" }), "@ana just gave $2");
  // The two-line title reads as its full sentence in each language.
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const sentence = WELCOME_TITLE[locale].map(([quiet, rest]) => quiet + rest).join(" ");
    assert.equal(sentence, welcomeCopy(locale, "Community giving, traced on-chain."), locale);
  }
});

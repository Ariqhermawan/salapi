import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { forwardFrameEscape, FRAME_READY, FRAME_READY_LIMIT_MS, FRAME_SENDING, frameMoneyMoved, frameSending, isWebView, moneyPopupPath, moneyPopupStep, quickDonateCauseId, quickDonateStep, frameShowsForm, WEB_ENTER_BOOT_SCRIPT, webViewTarget } from "../lib/web-view.ts";
import { storyAt, storyMounted, storyMove, storyOnCopy, storySnap, storyStart, storyTrack, type Story } from "../lib/ui/web-story.ts";
import { activityMonth, activityParty, partyTotal, signedUsdcTotal, WEB_ACTIVITY_FILTERS } from "../lib/web-activity.ts";
import type { WalletActivityItem } from "../lib/wallet-activity.ts";
import { DISASTER_VAULT_COPY } from "../lib/i18n/disaster-vault.ts";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase.ts";
import type { HomeCause } from "../lib/home-campaigns.ts";
import { appRequire } from "./app-require.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// Owner, 16 Dec 2026: the landing's "Web version" opens /web, which remembers the choice and opens Home.
test("/web always opens Home and keeps only the link's ad and campaign keys", () => {
  assert.equal(webViewTarget(""), "/app");
  assert.equal(webViewTarget("?utm_source=x&utm_campaign=launch&next=/send&version=web"), "/app?utm_source=x&utm_campaign=launch");
  assert.equal(webViewTarget("?gclid=abc&utm_source=https://evil.example"), "/app?gclid=abc");
  // "Phone version" lands on Try the App, the landing's phone picture, never the bare /app page.
  assert.equal(webViewTarget("?version=phone"), "/landing?view=app");
  assert.equal(webViewTarget("?version=phone&utm_source=x&next=/send"), "/landing?view=app&utm_source=x");
  assert.equal(isWebView("web"), true);
  for (const value of ["", "phone", "WEB", undefined, null]) assert.equal(isWebView(value), false);
});

// Quick donate follows the app's own donation flow in its frame: a gift is sent only by that flow, the popup only reads
// where it is. Leaving the flow (Back, Done, Sign in) closes the popup.
test("Quick donate reads the donation step from the frame's path and closes once the flow is left", () => {
  const donate = "/donate/v3-11";
  assert.equal(quickDonateStep("/donate/v3-11", donate), "amount");
  // K2 (19 Dec 2026): one Donate step; an old /review address is sent on to it, so the popup still reads Donate there.
  assert.equal(quickDonateStep("/donate/v3-11/review", donate), "amount");
  assert.equal(quickDonateStep("/donate/v3-11/success", donate), "success");
  assert.equal(quickDonateStep("/donate/v3-11/review", "/donate/v3-11?amount=5"), "amount");
  for (const path of ["/cause/v3-11", "/signin", "/donate/v3-1", "/donate/v3-11/reviewx", "/app"]) assert.equal(quickDonateStep(path, donate), null, path);
});

test("the web version is opt-in: every rule waits for the cookie and a computer, and the default CSP keeps frame-src 'none'", () => {
  const globals = read("../app/globals.css");
  const block = globals.slice(globals.indexOf("@media (min-width:1024px) and (pointer:fine) {\n  html[data-view=\"web\"]"));
  assert.ok(block.length > 0);
  for (const line of block.slice(0, block.indexOf("\n}\n")).split("\n").slice(1)) {
    if (/^ {2}[^ }/]/.test(line)) assert.match(line, /^ {2}html\[data-view="web"\] /, line);
  }
  assert.match(globals, /@media not all and \(min-width:1024px\) and \(pointer:fine\) \{ \[data-web-only\] \{ display:none!important; \} \}/);
  const home = read("../components/screens/PrototypeHomeScreen.module.css");
  const web = home.slice(home.indexOf("@media (min-width:1024px) and (pointer:fine) {\n  :global(html[data-view=\"web\"])"));
  for (const line of web.slice(0, web.indexOf("\n}\n")).split("\n").slice(1)) {
    if (/^ {2}[^ }/]/.test(line)) assert.match(line, /^ {2}:global\(html\[data-view="web"\]\) \.liveHome:has\(\[data-web-wide\]\)/, line);
  }
  assert.match(read("../app/layout.tsx"), /data-view=\{webView \? "web" : undefined\}/);
  assert.match(read("../proxy.ts"), /buildCsp\(nonce, googleSignIn, !adminHost && isWebView\(request\.cookies\?\.get\(WEB_VIEW_COOKIE\)\?\.value\)\)/);
});

test("Quick donate sends nothing itself: it frames the app's own donate route and never changes the flow", () => {
  const quick = read("../components/web/WebQuickDonate.tsx");
  // With what the form held before Add money, when it was opened there and is opened again.
  assert.match(quick, /takeFrame\(frameBox\.current, causeV2DonatePath\(given\.id, "amount", kept && \{ \.\.\.kept, anonymous: kept\.anonymous === "1" \}\)\)/);
  assert.match(quick, /const donatePath = causeV2DonatePath\(cause\.id\);/);
  assert.doesNotMatch(quick, /\bfetch\(|from "@\/lib\/server|from "@\/app\/.*actions/);
  // Whoever has to sign in does so on the page itself, at the address the frame went to: it names the donation to come back
  // to, with its amount and "Donate anonymously".
  assert.match(quick, /if \(path !== homeCauseHref\(cause\.id\)\) router\.push\(`\$\{path\}\$\{at\?\.search \?\? ""\}`\);/);
  // Esc, the backdrop and Close wait only while a gift is on its way (frameSending, read at the close); Review itself
  // closes (owner, 16 Dec 2026). A close that slips through while it sends opens it again.
  assert.match(quick, /onCancel=\{event => \{ if \(locked\(\)\) event\.preventDefault\(\); \}\}/);
  assert.match(quick, /if \(locked\(\) && !leaving\.current\) \{ dialog\.current\?\.showModal\(\); return; \}/);
  assert.match(quick, /onClick=\{event => \{ if \(event\.target === dialog\.current && !locked\(\)\) shut\(\); \}\}/);
  assert.match(quick, /disabled=\{sending\}/);
  assert.doesNotMatch(quick, /=== "review"/);
});

// Owner, 16 Dec 2026: in the web version every cause link opens Quick donate, not only Home's.
test("a link to another Cause v2/v3 page of this site opens Quick donate; anything else goes to its page", () => {
  const here = "https://salapi.app/causes";
  assert.equal(quickDonateCauseId("/cause/v3-11", here), "v3-11");
  assert.equal(quickDonateCauseId("https://salapi.app/cause/v2-4?from=home", here), "v2-4");
  assert.equal(quickDonateCauseId("/cause/v5-7", here), "v5-7");
  assert.equal(quickDonateCauseId("/donate/v5-7", "https://salapi.app/cause/v5-7", true), "v5-7");
  for (const href of ["/cause/v3-11/donate", "/cause-v1/7", "/cause/abc", "https://evil.example/cause/v3-11", "/donate/v3-11", "/organizer/lara", "javascript:alert(1)"])
    assert.equal(quickDonateCauseId(href, here), null, href);
  assert.equal(quickDonateCauseId("/cause/v3-11", "https://salapi.app/cause/v3-11"), null);
  // A cause page's own Donate (data-quick-donate) opens Quick donate too, as from Causes and Home; other Donate links do not.
  assert.equal(quickDonateCauseId("/donate/v3-6", "https://salapi.app/cause/v3-6", true), "v3-6");
  assert.equal(quickDonateCauseId("/donate/v3-6/review?amount=5", "https://salapi.app/cause/v3-6", true), null);
  assert.equal(quickDonateCauseId("/donate/v3-6", "https://salapi.app/cause/v3-6"), null);
  assert.match(read("../components/screens/CauseV2DetailScreen.tsx"), /href=\{`\/donate\/\$\{savedId\}`\} data-testid="cause-v2-donate" data-quick-donate="">/);
  assert.match(read("../components/web/WebCauseLinks.tsx"), /quickDonateCauseId\(link\.href, window\.location\.href, link\.hasAttribute\("data-quick-donate"\)\)/);
  const links = read("../components/web/WebCauseLinks.tsx");
  assert.match(links, /document\.addEventListener\("click", onClick, true\)/);
  assert.match(links, /event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey/);
  assert.match(links, /link\.closest\("\[data-full-story\], \[data-testid=\\"web-quick-donate\\"\]"\)/);
  // Loaded only for the web version.
  assert.match(read("../components/WebView.tsx"), /\{web \? <WebCauseLinks \/> : null\}/);
  // One popup for both doors (26 Dec 2026: a title waiting for its read and Home's Donate opened one over the other), and
  // Home and Causes hand over the causes on screen, so the popup never shows other figures than the card.
  assert.equal(links.match(/<WebQuickDonate /g)?.length, 1);
  const webHome = read("../components/web/WebHome.tsx");
  assert.doesNotMatch(webHome, /WebQuickDonate"/);
  assert.equal(webHome.match(/onClick=\{\(\) => openQuickDonate\(cause\)\}/g)?.length, 2);
  assert.match(webHome, /useHeldCauses\(causes\);/);
  assert.match(read("../components/web/WebCauses.tsx"), /useHeldCauses\(useMemo\(\(\) => causes\.flatMap\(cause => cause\.peek\?\.cause \?\? \[\]\), \[causes\]\)\);/);
  // Try the App's 390 px frame on a computer (owner, 18 Dec 2026): no view transition off a computer, so a tap draws the
  // next screen at once, as the phone app does, instead of painting the screen under the sheet and cross-fading it.
  const viewSource = read("../components/WebView.tsx");
  assert.match(viewSource, /export function WebViewProvider\(\{ web, children \}[^\n]*\n {2}useComputerViewTransitions\(web\);/);
  assert.match(viewSource, /get: \(\) => \(matchMedia\(COMPUTER\)\.matches \? native : undefined\)/);
});

// Home and the Donate under it hold theirs side by side (2 Jan 2027): Donate's empty list, while it loaded, let go of Home's,
// and a click on Home waited for the network. The list read last has the newest figures.
test("a click on Home's cause opens from Home's own list while Donate under it still loads", async () => {
  const { holdCauses, readOpenCause } = appRequire()<typeof import("../components/web/WebCauseLinks.tsx")>("@/components/web/WebCauseLinks");
  const list = (title: string) => [{ id: "v3-1", title }] as never, title = async () => (await readOpenCause("v3-1"))?.title;
  const letGo = holdCauses(list("on Home")), loading = holdCauses([]);
  assert.equal(await title(), "on Home");
  loading();
  const donate = holdCauses(list("on Donate"));
  assert.equal(await title(), "on Donate");
  donate();
  assert.equal(await title(), "on Home");
  letGo();
});

// Owner, Galeri v2.6 (approved 16 Dec 2026): web Causes opens with the landing's live numbers, a rail that switches views
// (All causes, For you, each category) under a sliding knob, Highlights over every category's cards on All causes, and a
// banner with a Spotlight on a category. Saved and a category page keep the phone screen.
test("web Causes: numbers panel, a rail of views, Highlights over the chapters, a category link opens on its view, and the phone screen for Saved", () => {
  const screen = read("../components/screens/CauseV1CausesScreen.tsx");
  assert.match(screen, /web && !initialSavedOnly\s*\? <><WebCauses category=\{categorySlugParam\} causes=\{causes\} partial=\{catalog\?\.partial\} loading=\{loading\} error=\{error\} onRetry=\{retry\} archiveLinks=\{usdcMainList === false\} forYou=\{forYou\} giftAt=\{giftAt\} under=\{under\} \/>\{under \? null : screen\}<\/> : screen/);
  const page = read("../components/web/WebCauses.tsx");
  // A list that misses a cause gives no total and no count: panel, rail, chapters and a category's own figures.
  for (const kept of [/const total = partial \? null : raisedSum\(/, /const count = \(n: number\) => partial \? null : /, /\{!partial && <b>\{item\.n\}<\/b>\}/, /\{!partial && <dl className=\{styles\.catStats\}>/])
    assert.match(page, kept);
  assert.match(page, /\{!partial && <div><dt>\{causesCopy\(locale, "Causes"\)\}/);
  // Shown on a computer only, full width, and the phone screen underneath is hidden there (globals.css).
  assert.match(page, /data-web-only data-web-wide data-web-causes/);
  assert.match(read("../app/globals.css"), /html\[data-view="web"\] :is\(\[data-web-causes\],\[data-web-vault\](,\[data-web-[a-z-]+\])*\) ~ \* \{ display:none; \}/);
  // The same chapters and order as the phone, and the same search over titles and organizers.
  assert.match(page, /browseCauseRows\(shown, browseCategories\(shown\)\)/);
  assert.match(page, /filterBrowseCauses\(causes, ALL, ALL, query\)/);
  // Highlights by donatePicks' own rules (lib/donate-catalog.ts webCauseHighlights), left out while searching.
  assert.match(page, /const \{ slots, trending, almost \} = webCauseHighlights\(causes\);/);
  assert.match(page, /\{!searching && !under && lead && <section className=\{styles\.highlights\}/);
  // Trending as the one Highlights card; New and Closest to goal as chapters after For you, with For you's cards
  // (owner, 17 Dec 2026), and the same kinds in Browse with what each one holds.
  assert.equal(page.match(/<WebHighlight /g)?.length, 2, "Highlights' one card and a category's Spotlight");
  assert.match(page, /const \[lead, \.\.\.kindChapters\] = slots;/);
  assert.match(page, /chapter\(FOR_YOU,[\s\S]*?kindChapters\.map\([\s\S]*?rows\.map\(\(\{ category/);
  assert.doesNotMatch(page, /role="tab"/);
  assert.match(page, /\.\.\.slots\.map\(\(\{ kind, causes: list \}\) => \{[\s\S]*?n: list\.length/);
  // The rail switches views. The page reads nothing itself; the panel's two landing figures are read once and per gift.
  assert.match(page, /<button type="button" aria-current=\{view === item\.key \? "true" : undefined\} onClick=\{\(\) => choose\(item\.key\)\}>/);
  assert.doesNotMatch(page, /\bfetch\(|from "@\/lib\/server/);
  const figures = read("../lib/ui/useLandingFigures.ts");
  assert.match(figures, /fetch\(`\/api\/public\/landing-stats\$\{giftAt \? `\?at=\$\{encodeURIComponent\(giftAt\)\}` : ""\}`/);
  assert.doesNotMatch(figures, /setInterval|\.live\b/);
});


test("a cause's page in the web version reads in two columns, and only there", () => {
  const screen = read("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(screen, /data-testid="cause-v2-detail" data-web-wide=\{web \|\| undefined\} data-web-cause=\{web \|\| undefined\}/);
  // A bigger cover only for the web version; everyone else keeps the 390 px phone cover.
  assert.match(screen, /sizes=\{web \? "\(min-width: 1024px\) and \(pointer: fine\) 820px, [^"]*" *\n? *: "\(max-width: 639px\) 100vw, \(pointer: coarse\) 100vw, 390px"\}/);
  const css = read("../components/cause/CauseSource.module.css");
  const block = css.slice(css.indexOf("/* ---- Web version"));
  assert.match(block, /^[^]*?@media \(min-width: 1024px\) and \(pointer: fine\) \{/);
  for (const line of block.split("\n").filter(line => /^\s+:global|^\s+\./.test(line))) assert.match(line, /^\s+:global\(html\[data-view="web"\]\) /, line);
  assert.match(block, /\.screen\[data-web-cause\] > \.webAside \{ position: sticky; top: 24px; grid-column: 2; grid-row: 1 \/ span 40;/);
  // Owner, 16 Dec 2026: the donor activity sits under the funding card in the right column, as on board C-Cause, with
  // its own scroll; the news, story and aid groups follow the cover on the left.
  assert.match(block, /\.screen\[data-web-cause\] \.webFeed \{ display: block; min-height: 0; overflow-y: auto;/);
  const aside = screen.slice(screen.indexOf("<WebColumn className={styles.webAside}>"), screen.indexOf("{web && storyBlock}"));
  assert.match(aside, /^<WebColumn className=\{styles\.webAside\}>\n\s*<section className=\{`\$\{styles\.card\} \$\{styles\.funding\}`\}/);
  assert.match(aside, /\{!web && storyBlock\}\n\s*<WebColumn className=\{styles\.webFeed\}>\n\s*<div ref=\{tabsRef\}/);
  assert.match(aside, /<\/section>\}\n\s*<\/WebColumn>\n\s*<\/WebColumn>\n\s*$/);
  // Phones keep one column in the old order: the story block still comes between the funding card and the tabs.
  assert.match(screen, /const storyBlock = <>\n\s*\{showcase && <ShowcaseNews [^]*?<section className=\{`\$\{styles\.card\} \$\{styles\.story\}`\}>[^]*?\{showcase && <ShowcaseAidGroups [^\n]*\n\s*\{\/\* C14 [^]*?\{!web && [^]*? \/>\}\n\s*<\/>;/);
  assert.match(screen, /scrollIntoView\(\{ block: web \? "nearest" : "start", behavior: "instant" \}\)/);
  // A showcase disaster's clip fits the left column, only on that page in the web version.
  assert.match(read("../components/vault/DisasterShowcase.module.css"), /@media \(min-width: 1024px\) and \(pointer: fine\) \{\n  :global\(html\[data-view="web"\] main\[data-web-cause\]\) > \.hero \{/);
});

test("a guest gets no donation frame: the amount, then Sign in to donate, which comes back to this donation and amount", () => {
  const quick = read("../components/web/WebQuickDonate.tsx");
  assert.match(quick, /const \[guest\] = useState\(\(\) => !hasAuthCookie\(\)\);/);
  // No frame and no follower for a guest; the frame only for someone signed in.
  assert.match(quick, /if \(guest\) return;\s*const timer = window\.setInterval/);
  // The column fills its box (Review at the foot, the gate in the middle) and its small card shows the photo on show.
  assert.match(quick, /\{guest \? <div className=\{`\$\{styles\.frameBox\} \$\{styles\.guestBox\}`\} data-ready="" data-testid="web-quick-guest">\s*<GuestDonate cause=\{cause\} onSignIn=\{signIn\} photo=\{slides\[story\.at\] \?\? cause\.coverSrc\} \/>/);
  assert.match(quick, /router\.push\(`\/signin\?next=\$\{encodeURIComponent\(causeV2DonatePath\(cause\.id, "amount", amount\)\)\}`\)/);
  // The guest column (Welcome A v2, Ariq 18 Dec 2026) asks for no wallet and sends nothing: chips, Review, the gate.
  const guest = read("../components/web/GuestDonate.tsx");
  assert.match(guest, /WELCOME_AMOUNTS/);
  assert.doesNotMatch(guest, /from "@\/(app|lib\/server|lib\/wallet)|"use server"|submitTransaction|signTransaction|fetch\(/);
});

// Owner, 16 Dec 2026 (board C, round 5): Send, Add money, Withdraw and Receive read in two columns in the web version.
// Only the layout changes: the same screens prepare, confirm and reconcile every transfer, and a phone keeps the app.
test("the money screens' web layout waits for the cookie and a computer, and moves no money of its own", () => {
  const kit = read("../components/wallet/WalletKit.tsx");
  assert.match(kit, /return useWebView\(\) \? \{ "data-web-wide": "", "data-web-money": "" \} : undefined;/);
  assert.match(kit, /\{web \? <div className=\{styles\.webChoice\} data-web-only="">\{list\}\{phone \? null : <Doodle \/>\}<\/div> : null\}/);
  for (const [file, rule] of [["../components/wallet/WalletKit.module.css", /^ {2}(:global\(html\[data-view="web"\]\) |\.webChoice )/],
    ["../components/screens/SendRevamp.module.css", /^ {2}:global\(html\[data-view="web"\]\) /],
    ["../components/screens/ReceiveScreen.module.css", /^ {2}:global\(html\[data-view="web"\]\) \[data-web-send\] /],
    ["../components/web/WebMoneyPanel.module.css", /^ {2}:global\(html\[data-(?:view="web"|web-popup="money")\]\) \.sides\.sides/]] as const) {
    const css = read(file);
    let from = css.indexOf("@media (min-width: 1024px) and (pointer: fine) {\n  :global(html[data-view=\"web\"])");
    assert.ok(from > 0, file);
    for (; from > 0; from = css.indexOf("@media (min-width: 1024px) and (pointer: fine) {\n  :global(html[data-view=\"web\"])", from + 1)) {
      const block = css.slice(from, css.indexOf("\n}\n", from));
      for (const line of block.split("\n").slice(1)) if (/^ {2}[^ }/]/.test(line)) assert.match(line, rule, `${file}: ${line}`);
    }
  }
  for (const screen of ["PrototypeTopUpScreen", "UsdcWithdrawScreen"]) assert.match(read(`../components/screens/${screen}.tsx`), /useWebMoney\(\)/, screen);
  // Since 25 Dec 2026 as Send's: a blue side and the form (components/web/WebMoneyPanel.tsx), only on a computer.
  for (const screen of ["screens/ReceiveScreen", "screens/PrototypeTopUpScreen", "screens/UsdcWithdrawScreen", "screens/UsdcFaucetScreen", "ramp/RampStart", "ramp/RampOrderScreen"])
    assert.match(read(`../components/${screen}.tsx`), /useWebSides\(\)/, screen);
  assert.match(read("../components/web/WebMoneyPanel.tsx"), /const web = useWebLayoutShown\(\);/);
  const send = read("../components/screens/SendScreen.tsx");
  assert.match(send, /const webSend = web && \(showingForm \|\| webSending \|\| !!done && !isLocalPreview && !done\.statusOnly && !!done\.posterAmount\);/);
  assert.match(send, /data-web-send=\{webSend \? done \? "done" : webSending \? "sending" : "form" : undefined\}/);
  // K9 (Ariq, 20 Dec 2026): while sending, the card stays on the left ("ready when it arrives") and the third step reads
  // Sending. Only what is shown changes: the same doSend confirms, and a check or an unresolved send keeps the phone column.
  assert.match(send, /const webSending = web && !isLocalPreview && transferPhase === "send" && !!recipient;/);
  assert.match(send, /<WebSendSteps step=\{done \|\| webSending \? 3 : reviewOpen \? 2 : 1\} sending=\{webSending\} \/>/);
  const preview = read("../components/web/WebSendPreview.tsx");
  assert.match(preview, /webCopy\(locale, sending \? "Sending" : "Done"\)/);
  assert.match(preview, /sending \? "Your share card · ready when it arrives"/);
  assert.match(preview, /data-web-only=""/);
  assert.doesNotMatch(preview, /\bfetch\(|from "@\/lib\/server|from "@\/app\/|useRouter/);
});

// Owner pick, 16 Dec 2026 (board "Activity web · Opsi 2 + History"): a rail, a table by day and the picked row's History,
// only while the web layout is shown (the cookie and a computer). A receipt opened from the History is the receipt page's
// own component, drawn from the row it already holds.
test("Activity's web table, rail and History wait for the cookie and a computer", () => {
  const screen = read("../components/screens/ActivityScreen.tsx");
  assert.match(screen, /const web = useWebLayoutShown\(\);/);
  assert.match(screen, /const webTable = web && tab === "personal" && !isLocalPreview && personal\.items\.length > 0;/);
  assert.match(screen, /<TransferActivityDetail key=\{`\$\{webReceipt\.hash\}\.\$\{webReceipt\.id\}`\} receipt=\{webReceipt\}/);
  assert.match(screen, /onClick=\{event => \{ if \(event\.button \|\| event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey\) return; event\.preventDefault\(\); pick\(\); \}\}/);
  // The phone's filters and notes stay the phone's; the rail carries the totals' note and CoinGecko's credit.
  assert.match(screen, /\{!isLocalPreview && !web && personal\.items\.length > 0 \? <div className=\{styles\.activityFilters\}/);
  assert.match(read("../components/web/WebActivity.tsx"), /href="https:\/\/www\.coingecko\.com" target="_blank" rel="noopener noreferrer"/);
  for (const [file, rule] of [["../components/screens/ActivityRevamp.module.css", /^ {2}:global\(html\[data-view="web"\]\) /],
    ["../components/screens/TransferActivityDetail.module.css", /^ {2}:global\(html\[data-view="web"\]\) \.screen\[data-receipt-panel\]/]] as const) {
    const css = read(file);
    const marker = "@media (min-width: 1024px) and (pointer: fine) {\n  :global(html[data-view=\"web\"])";
    assert.ok(css.indexOf(marker) > 0, file);
    for (let from = css.indexOf(marker); from > 0; from = css.indexOf(marker, from + 1)) {
      for (const line of css.slice(from, css.indexOf("\n}\n", from)).split("\n").slice(1)) if (/^ {2}[^ }/]/.test(line)) assert.match(line, rule, `${file}: ${line}`);
    }
  }
  const detail = read("../components/screens/TransferActivityDetail.tsx");
  assert.match(detail, /const goBack = onDone \?\? leave;/);
  assert.match(detail, /\{panel \? dock : layer && createPortal\(dock, layer\)\}/);
});

// Owner, 16 Dec 2026 (board C): You, the organizer and the public profile put the blue card in a left column, and only
// in the web version. WebColumn has no box of its own until a screen's web CSS (computer only) gives it one.
test("the profiles' web columns wait for the cookie and a computer, and leave the phone DOM alone", () => {
  const view = read("../components/WebView.tsx");
  assert.match(view, /return useWebView\(\) \? <div className=\{className\} data-web-column="">\{children\}<\/div> : <>\{children\}<\/>;/);
  assert.match(read("../app/globals.css"), /\n\[data-web-column\] \{ display:contents; \}/);
  const organizer = read("../components/screens/OrganizerProfileScreen.tsx");
  assert.match(organizer, /data-web-wide=\{web \? "" : undefined\} data-web-profile=\{web \? "" : undefined\}/);
  assert.match(organizer, /<WebColumn className=\{styles\.webSide\}>\s*<section className=\{styles\.identity\}/);
  assert.match(organizer, /<WebColumn className=\{styles\.webMain\}>/);
  const you = read("../components/screens/SettingsScreen.tsx");
  assert.match(you, /const webYou = web && profileView;/);
  assert.match(you, /data-web-wide=\{webYou \? "" : undefined\} data-web-you=\{webYou \? "" : undefined\}/);
  assert.match(you, /<WebColumn className=\{`\$\{styles\.webSide\} sl-stagger`\}>/);
  for (const [file, rule] of [["../components/screens/OrganizerProfileScreen.module.css", /^ {2}:global\(html\[data-view="web"\]\) \.screen\[data-web-profile\]/],
    ["../components/screens/SettingsRevamp.module.css", /^ {2}:global\(html\[data-view="web"\]\) \.screen\[data-web-you\]/]] as const) {
    const css = read(file);
    const from = css.indexOf("@media (min-width: 1024px) and (pointer: fine) {\n  :global(html[data-view=\"web\"]) .screen[data-web-");
    assert.ok(from > 0, file);
    for (const line of css.slice(from, css.indexOf("\n}\n", from)).split("\n").slice(1)) if (/^ {2}[^ }/]/.test(line)) assert.match(line, rule, `${file}: ${line}`);
  }
});

// Board C-Vault (owner, 16 Dec 2026): on a computer with the cookie the web Vault replaces the phone screen, so its pollers
// run once; anywhere else the phone screen renders exactly as before, in the same place of the same fragment.
test("the web Vault waits for the cookie and a computer, drops the phone screen only there, and reuses the aid group page", () => {
  const screen = read("../components/screens/TransparencyScreen.tsx");
  assert.match(screen, /const COMPUTER = "\(min-width:1024px\) and \(pointer:fine\)";/);
  assert.match(screen, /const webLayout = useWebView\(\) && !archive;/);
  assert.match(screen, /const computer = useSyncExternalStore\(watchComputer, \(\) => window\.matchMedia\(COMPUTER\)\.matches, \(\) => null\);/);
  assert.match(screen, /const screen = webLayout && computer \? null : \(/);
  assert.match(screen, /return <>\n {4}\{webLayout && computer !== false && <WebVault [\s\S]*?\/>\}\n {4}\{screen\}\n {2}<\/>;\n\}/);
  const web = read("../components/web/WebVault.tsx");
  assert.match(web, /<div className=\{styles\.page\} data-web-only="" data-web-wide="" data-web-vault="">/);
  assert.match(web, /\{group \? <AidGroupDetails slug=\{group\} \/> : null\}/);
  assert.doesNotMatch(web, /@\/lib\/server|@\/app\/actions|use server/);
  assert.match(read("../components/vault/AidGroupScreen.tsx"), /<AidGroupDetails slug=\{slug\} \/>/);
  assert.match(read("../app/globals.css"), /html\[data-view="web"\] :is\(\[data-web-causes\],\[data-web-vault\](,\[data-web-[a-z-]+\])*\) ~ \* \{ display:none; \}/);
});

// Owner, 16 Dec 2026 (the login tests of #461/#462): Activity cards stay 340 px or wider; You opens Supported only in the web layout on screen while there is no news; toasts are a card in the middle.
test("web polish: Home's two columns, no room left for a menu at the foot, Activity card width, You's first tab, centered toasts", () => {
  const css = read("../components/web/WebHome.module.css");
  assert.match(css, /\.news \{ grid-area:news;/);
  assert.match(read("../components/screens/PrototypeHomeScreen.module.css"),
    /grid-template-areas:"head head" "lead balance" "lead actions" "lead mine" "lead week" "ticker ticker" "more more" "news news" "start start";/);
  assert.match(read("../app/globals.css"), /html\[data-view="web"\] \.sl-main:not\(:has\(\[data-web-activity\]\)\):has\(~ \.sl-tabbar\) \{ padding-bottom:32px; \}/);
  const activity = read("../components/screens/ActivityRevamp.module.css");
  assert.match(activity, /:is\(\.webHead, \.webRow\) \{ display: grid; grid-template-columns: 48px 128px minmax\(0, 1fr\) 104px;/);
  assert.match(activity, /\[data-personal-history-state\] \{ flex: 1; min-height: 0; margin: 0 -6px 12px;/);
  // The server takes the web version's cookie for a computer, so a hard load draws the web layout at once (17 Dec 2026).
  assert.match(read("../components/WebView.tsx"), /export function useWebLayoutShown\(\): boolean \{\n {2}const computer = useSyncExternalStore\(watchComputer, \(\) => matchMedia\(COMPUTER\)\.matches, \(\) => true\);\n {2}return useWebView\(\) && computer;/);
  const tabs = read("../components/YouTabs.tsx");
  assert.match(tabs, /const tab: Tab = picked \?\? \(leads \? "causes" : web && newsItems && !newsItems\.length && supported\?\.length \? "supported" : "news"\);/);
  for (const file of ["../components/screens/CauseOrganizerParts.module.css", "../components/cause/CauseSource.module.css"])
    assert.match(read(file), /:global\(html\[data-view="web"\]\) \.toast \{ right: 0; left: 0; width: max-content; max-width: min\(420px, 100% - 32px\); margin-inline: auto; \}/);
});

// Galeri v2.6 (owner, 16 Dec 2026): each card plays its photos as a story while on screen and holds still under Quick
// donate; the photo and Donate open Quick donate, Read story the page, the organizer their page; dollars roll, and a gift
// reads "+$X just now" in place of "raised of …". A highlight's last photo hands over to its next cause.
test("web Causes cards: story photos, Quick donate and Read story, organizer link, rolling dollars, no bottom padding", () => {
  const css = read("../components/web/WebCauses.module.css");
  assert.match(css, /\.head h1 \{ margin: 0; font-size: 48px; font-weight: 500; line-height: 56px;/);
  // The shell leaves the dock's room (globals.css), so the page adds none.
  assert.match(css, /width: var\(--web-col\); margin: 0 auto; padding: 24px 0 0;/);
  assert.match(css, /\.rail \{ position: sticky; top: 24px; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.page \*, \.page \*::before, \.page \*::after \{ animation: none !important; transition: none !important; \}/);
  const parts = read("../components/web/WebCauseParts.tsx");
  // The photo is the shared one (WebCauseStory; owner, 26 Dec 2026), linked as the title and Donate are.
  assert.match(parts, /<WebCauseStory \{\.\.\.story\} href=\{causeHref\(cause\.id, true\)\} photos=\{photosOf\(cause\)\} barsClassName=\{styles\.reelBars\}>/);
  assert.match(parts, /entry=\{\{ visit: 0, last: move\?\.edge === true && move\.dir < 0 \}\}/);
  // Read story opens Quick donate on the full story (Galeri v2.6, WebCauseLinks `data-quick-story`).
  assert.match(parts, /<Link href=\{href\} className=\{`\$\{styles\.btn\} \$\{styles\.btnLine\}`\} data-quick-story prefetch=\{false\} title=\{webCopy\(locale, "Read story"\)\} aria-label=\{webCopy\(locale, "Read story"\)\}>/);
  assert.match(parts, /<Link href=\{`\/organizer\/\$\{handle\}`\} className=\{styles\.org\} prefetch=\{false\}>/);
  assert.match(parts, /<b className=\{styles\.big\}><Raised cause=\{cause\} flow \/><\/b>/);
  assert.match(parts, /if \(cause\.raised > seen && inDollars\(cause\)\) setGift\(\{ cents: cause\.raised - seen, at: cause\.raised \}\);/);
  assert.match(parts, /onEdge=\{count > 1 && photosOf\(cause\)\.length \? by => go\(by, true\) : undefined\}/);
  assert.match(parts, /disabled=\{count < 2\}/);
  assert.match(read("../components/web/WebCauseLinks.tsx"), /useSyncExternalStore\(watchQuick, \(\) => quick !== null, \(\) => false\)/);
  // A USDC figure reads in dollars on every card (owner, 22 Dec 2026); only the web layout's goal names the asset.
  const screen = read("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(screen, /const figure = usdcAsDollars\(text\) \|\| text;/);
  assert.equal((screen.match(/const web = useWebLayoutShown\(\);/g) ?? []).length, 2);
});


// Owner, 16 Dec 2026 (login tests of #460 and #462): Tip reads in two columns as Send does; Send's Details card shows a
// recent person's photo; a short window keeps Done's receipt under the steps; currency rows keep one size before and
// after a pick; and only a screen with the dock gets room for it (Send, Tip and the wallet screens have none).
test("web money: Tip beside its share card, Send's Details photo, Done under the steps, still currency rows", () => {
  const tip = read("../components/screens/TipScreen.tsx");
  assert.match(tip, /<WebSendPreview amount=\{shown\} name=\{`@\$\{handle\}`\} photoUrl=\{organizerPhoto\} \/>/);
  assert.match(tip, /const webForm = web && !phase && !unresolved && !self && !tipsUnavailable && !walletEmpty;/);
  assert.match(tip, /\{webForm \? webPanel\(1, previewAmount\(amount\)\) : null\}/);
  assert.match(tip, /\{webPanel\(2, reviewedAmount\)\}/);
  assert.match(read("../components/screens/TipScreen.module.css"),
    /:global\(html\[data-view="web"\]\) \.webTip\[data-web-send\] \{ --send-side: clamp\(480px, 42%, 640px\); position: relative;/);
  const send = read("../components/screens/SendScreen.tsx");
  // One photo for the recipient wherever Send shows them (owner's QA of #466: Review's "To" showed "A" beside the photo).
  assert.match(send, /const recipientPhoto = shownIdentity\?\.photoUrl \?\? \(photoName \? photos\[photoName\] : undefined\) \?\? searchPhoto \?\? null;/);
  // K9 (20 Dec 2026): the search result's photo counts too, only for the exact username and the reviewed wallet.
  assert.match(send, /const searchPhoto = exactMatch && exactMatch\.username === photoName && \(!recipient \|\| recipient\.address === exactMatch\.wallet\)\s+\? suggestionPhotos\.get\(exactMatch\.wallet\) : undefined;/);
  assert.equal(send.match(/shownIdentity\?\.photoUrl/g)?.length, 1, "no screen part reads the lookup's photo on its own");
  assert.equal(send.match(/photoUrl: recipientPhoto|photoUrl=\{recipientPhoto\}/g)?.length, 4, "Details card, Review, receipt and poster");
  assert.match(read("../components/screens/SendRevamp.module.css"),
    /\.screen\[data-web-send="done"\] :global\(\[data-wallet-receipt="success"\]\) \{ justify-content: safe center; padding-top: 24px; \}/);
  const kit = read("../components/wallet/WalletKit.module.css");
  assert.match(kit, /\.webChoice \.options, :global\(html\[data-view="web"\]\) \.screen\[data-web-money\] > \.shortBody > \.options \{ margin-top: 16px; \}/);
  assert.match(kit, /\.webChoice \.option, :global\(html\[data-view="web"\]\) \.screen\[data-web-money\] > \.shortBody > \.options > \.option \{ min-height: 72px; padding: 12px 16px; \}/);
});

// Orchestrator's signed-in test of #465 (16 Dec 2026): For you (#427) sat only in the hidden phone screen, so a signed-in
// donor lost it in the web version. It is the first rail view after All causes and the first chapter, each card with its reason.
test("web Causes: For you is the first rail view and chapter for a signed-in donor, each card with its reason", () => {
  const web = read("../components/web/WebCauses.tsx");
  assert.match(web, /const forYouRows = \(forYou \?\? \[\]\)\.flatMap\(pick => \{/);
  assert.match(web, /\.\.\.forYouRows\.length \? \[\{ key: FOR_YOU, label: causesCopy\(locale, "For you"\)/);
  assert.match(web, /\{!searching && forYouRows\.length > 0 && chapter\(FOR_YOU, causesCopy\(locale, "For you"\)/);
  assert.ok(web.indexOf("chapter(FOR_YOU") < web.indexOf("rows.map(({ category, causes: list }) => chapter("));
  assert.match(read("../components/web/WebCauseParts.tsx"), /\{reason \? <ReasonLine reason=\{reason\} organizer=\{cause\.organizer\} \/> : toGo \? <WhyLine kind="closest" cause=\{cause\} \/> : null\}/);
});


// Owner, 16 Dec 2026 (13:50 to 13:52 WIB, web version): the popup's photo story really plays, Read full story closes the
// popup before the page opens, the Vault's Donate sits on the disaster on show, and a showcase cause's banner holds its
// photos in the web version so the news, organizer and aid groups are on the first screen.
// Galeri v2.6 (owner, 16 Dec 2026): Read full story turns the popup's left side to the full story, its photos held
// still; Full page closes the popup before opening the page.
test("Quick donate's photos play as a story, Read full story turns to the full story, Full page gives its place to the page", () => {
  const quick = read("../components/web/WebQuickDonate.tsx");
  const story = read("../components/web/WebStory.tsx");
  assert.match(quick, /const slides = causeStoryPhotos\(cause\);[\s\S]*const story = useWebStory\(slides\.length, \{ active: !reading, start: photo \}\);/);
  assert.match(quick, /onClick=\{\(\) => turn\("story"\)\} data-testid="web-quick-read-story"/);
  assert.match(quick, /onClick=\{\(\) => turn\("photos"\)\}/);
  assert.match(quick, /className=\{styles\.storyFull\} onClick=\{openPage\}/);
  // Ariq, 25 Dec 2026: Full page is a white button with its icon in both modes, and the title is a link in both. Every link
  // to the cause's page, See all comments too, closes the popup (e2e/web-popup-leave.spec.ts): first, or in the one change
  // that draws a page fetched ahead (e2e/web-smooth-screens.spec.ts).
  assert.match(quick, /<Link href=\{homeCauseHref\(cause\.id\)\} className=\{styles\.quickFull\} prefetch=\{ahead\} onClick=\{openPage\}/);
  assert.match(quick, /<h2><Link href=\{homeCauseHref\(cause\.id\)\} onClick=\{openPage\}/);
  assert.equal(quick.match(/<RiExpandDiagonalLine /g)?.length, 2);
  assert.match(quick, /onOpenPage=\{openPage\}/);
  const parts = read("../components/web/WebQuickStory.tsx");
  assert.match(parts, /<h2 key="title">\{onOpenPage \? <Link href=\{homeCauseHref\(cause\.id\)\} onClick=\{onOpenPage\}>/);
  assert.match(parts, /<CauseCommentsPreview routeId=\{cause\.id\} rows=\{comments\.rows\.slice\(0, 3\)\} onOpen=\{onOpenPage\} \/>/);
  assert.match(read("../components/cause/CauseDonorComments.tsx"), /href=\{`\/cause\/\$\{routeId\}\?tab=activity`\} onClick=\{onOpen\}/);
  assert.match(read("../components/web/WebHome.module.css"), /\.quickFull, \.quickStory \.storyFull \{ [^}]*background:#fff; color:#0e121b;/);
  // Owner's QA, 17 Dec 2026: View profile closes the popup before the profile opens; any other page
  // change (Back, Forward, the frame's flow) closes Quick donate and Contribute too, unless a gift is on its way
  // (e2e/web-popup-leave.spec.ts).
  assert.match(quick, /className=\{styles\.org\} onClick=\{openPage\} data-testid="web-quick-organizer"/);
  assert.match(quick, /const href = event\.currentTarget\.getAttribute\("href"\) \?\? homeCauseHref\(cause\.id\);/);
  assert.match(quick, /href === homeCauseHref\(cause\.id\) && href !== pathname\) \{ setHanding\(true\);[^\n]*\}\n    else shut\(\);\n    router\.push\(href\);/);
  for (const file of ["WebQuickDonate", "WebContribute"]) {
    assert.match(read(`../components/web/${file}.tsx`), /useClosesOnPageChange\(\(\) => \{ leaving\.current = true; shut\(\); \}, locked\);/, file);
  }
  const leave = read("../components/web/useFrameReady.ts");
  assert.match(leave, /const pathname = usePathname\(\);\n  const opened = useRef\(pathname\);/);
  assert.match(leave, /if \(pathname !== opened\.current && !latest\.current\.busy\(\)\) latest\.current\.close\(\);/);
  // Recent donations sit over the photo, in the copy that Read full story hides, never above the donation frame: there
  // they left Amount's chips and Pay from under Review (owner's QA, 17 Dec 2026; e2e/web-quick-donate-fit.spec.ts).
  assert.match(quick, /<div className=\{styles\.quickCopy\} inert=\{reading\}>\s*\{\/\*[\s\S]*?\*\/\}\s*<QuickRecent causeId=\{cause\.id\} feed=\{recent\} fit onComments=\{onComments\} onOpenPage=\{openPage\} \/>\s*<h2>/);
  // Recent donations on the photos and, under the figures, in the full story (Welcome A v2, Ariq 18 Dec 2026): one feed,
  // read once for both, and the story shows its parts together once that feed is here (Ariq, 22 Dec 2026). The comments
  // are read once too, for the rows and the story, and only by the open popup.
  assert.equal(quick.match(/useQuickGifts\(/g)?.length, 1);
  assert.equal(parts.match(/= useCauseComments\(/g)?.length, 1);
  assert.equal(quick.match(/<QuickRecent /g)?.length, 2);
  assert.match(quick, /recent=\{<QuickRecent causeId=\{cause\.id\} feed=\{recent\} onComments=\{onComments\} onOpenPage=\{openPage\} \/>\} ready=\{!!recent\}\s+comments=\{comments\}/);
  // A tap on that box turns no photo; a swipe that starts on it still does.
  assert.match(parts, /className=\{`\$\{styles\.feed\}\$\{arrive\}`\} data-story-still=""/);
  assert.match(story, /return step\(dx < 0 \? 1 : -1\);\s+if \(from\.still \|\| /);
  assert.match(read("../components/web/WebCauseLinks.tsx"), /const story = link\.hasAttribute\("data-quick-story"\), photo = Number\(link\.dataset\.storyOpen\) \|\| 0;[\s\S]*if \(cause\) setQuick\(\{ cause, story, photo \}\);/);
  assert.match(story, /return \[cause\.coverSrc, \.\.\.\(cause\.morePhotos \?\? \[\]\)\]/);
  // A hidden page plays nothing (19 Dec 2026): its timers stepped the story under no frame.
  assert.match(story, /const shown = useSyncExternalStore\(onVisibility, \(\) => !document\.hidden, \(\) => true\);/);
  // Reduced motion holds every story still, unless its caller plays it (the welcome's Play, Ariq 19 Dec 2026).
  assert.match(story, /const playing = movable && active && !held && \(!still \|\| playWhenStill\) && shown;/);
  assert.match(story, /\{ tap, active = true, onEdge, entry = null, start = 0, playWhenStill = false \}: StoryOptions = \{\}/);
  for (const caller of ["../components/web/WebCauseStory.tsx", "../components/web/WebQuickDonate.tsx", "../components/welcome/WelcomeSheet.tsx"]) {
    assert.doesNotMatch(read(caller), /playWhenStill/, caller);
  }
  assert.match(story, /const timer = window\.setTimeout\(\(\) => stepRef\.current\(1\), STORY_MS\);/);
  assert.match(story, /frame: movable \|\| opens \? \{ ref, onPointerDown, onPointerMove, onPointerUp, onPointerCancel,/);
  assert.match(quick, /\{\.\.\.\(reading \? null : story\.frame\)\} onKeyDown=\{reading \? undefined : onStoryKey\}>/);
  assert.match(quick, /event\.key === "ArrowLeft" \|\| event\.key === "ArrowRight"/);
  assert.match(story, /\{count > 1 \? <div key=\{round\} className=/);
});

// Owner, 16 Dec 2026 (15:10 WIB): a fade read as nothing moving. Each photo slides in like an Instagram story, on its
// own every 5 s or by hand, on one track; the last photo slides on to the first, and the bars sit inside the corner.
test("Quick donate's story slides on one track, wraps forward, and its bars are inset and shadowed", () => {
  const story = read("../components/web/WebStory.tsx");
  assert.match(story, /style=\{count > 1 \? \{ transform: `translateX\(\$\{-story\.pos \* 100\}%\)` \} : undefined\}/);
  assert.match(story, /<div className=\{styles\.track\} data-snap=\{story\.snap \|\| undefined\} aria-hidden="true"/);
  const css = read("../components/web/WebStory.module.css");
  assert.match(css, /\.track \{ position:absolute; inset:0; z-index:-2; display:flex; transition:transform 450ms /);
  assert.match(css, /\.track\[data-snap\] \{ transition:none; \}/);
  assert.match(css, /\.bars \{ position:absolute; top:12px; right:12px; left:12px; isolation:isolate; [^}]*\}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.track \{ transition:none; \}/);
  // The popup keeps none of its own: one story for the popup and the hero.
  assert.doesNotMatch(read("../components/web/WebHome.module.css"), /\.quickTrack|\.quickBars|quickStoryFill/);

  // Looping over 3 photos: slots [3rd's copy, 1st, 2nd, 3rd, 1st's copy]. On from the last lands on the first's copy
  // (still forward), nothing steps there, and the snap puts the track on the real first photo.
  assert.deepEqual(storyTrack(3, true), [2, 0, 1, 2, 0]);
  let at: Story = storyStart(3, true);
  assert.equal(storyAt(at, 3, true), 0);
  at = storyMove(at, 3, true, 1) as Story;
  at = storyMove(at, 3, true, 1) as Story;
  at = storyMove(at, 3, true, 1) as Story;
  assert.equal(at.pos, 4);
  assert.equal(storyAt(at, 3, true), 0);
  assert.ok(storyOnCopy(at, 3, true));
  assert.equal(storyMove(at, 3, true, 1), at);
  assert.deepEqual(storySnap(at, 3), { ...at, pos: 1, snap: true });
  // Back from the first slides onto the last's copy; the last photo is mounted from the start for that.
  const back = storyMove(storyStart(3, true), 3, true, -1) as Story;
  assert.equal(storyAt(back, 3, true), 2);
  assert.ok(storyMounted(storyStart(3, true), 3, true, 2));
});

// Tester #27, 19 Dec 2026 ("Cuma satu slide?"): the story froze while the pointer rested on the photo and after a click
// left focus in the banner, and it could not be dragged. It holds only on Donate or a button, a press or keyboard focus.
test("the web Vault's Donate is on the banner; the story holds only on a control or keyboard focus, and drags and arrows step it", () => {
  const web = read("../components/web/WebVault.tsx");
  const foot = web.slice(web.indexOf("<div className={styles.foot}>"), web.indexOf("{count > 1 ? <div className={styles.pills}"));
  assert.match(foot, /<Link className=\{styles\.donate\} href=\{href\}>/);
  assert.equal(web.split("styles.donate").length, 2);
  const css = read("../components/web/WebVault.module.css");
  assert.match(css, /\.banner\[data-paused\] \.bars i, \.banner:has\(:is\(a, button\):hover\) \.bars i, \.banner:active \.bars i, \.banner:focus-visible \.bars i,\s+\.banner:has\(:focus-visible\) \.bars i, \.page:has\(\.sheet\[open\]\) \.bars i \{ animation-play-state: paused; \}/);
  assert.doesNotMatch(css, /\.banner:hover|\.banner:focus-within/);
  // Only a banner with more than one disaster (its pills) drags: one disaster and the skeletons never show a grab cursor.
  assert.match(css, /\.banner:has\(> \.pills\) \{ cursor: grab; touch-action: pan-y; user-select: none;/);
  assert.doesNotMatch(css, /^\.banner \{[^}]*(cursor|user-select)/m);
  // The cause banner's drag, shared: a press on the photo (not Donate or a button) steps from the disaster on show.
  assert.match(web, /const \{ swipe \} = useSwipe\(by => go\(at \+ by\), target => !target\.closest\("a, button"\)\);/);
  assert.match(web, /aria-label=\{copy\("Disasters"\)\} \{\.\.\.\(count > 1 \? swipe : \{\}\)\}/);
  // Previous and next either side of the pills, in the four languages.
  const pills = web.slice(web.indexOf("{count > 1 ? <div className={styles.pills}"), web.indexOf("</section>", web.indexOf("styles.pills")));
  assert.match(pills, /^\{count > 1 \? <div className=\{styles\.pills\} role="group" aria-label=\{copy\("Disasters"\)\}>\n\s+<button type="button" className=\{styles\.arrow\} aria-label=\{copy\("Previous disaster"\)\} onClick=\{\(\) => go\(at - 1\)\}>/);
  assert.match(pills, /<button type="button" className=\{styles\.arrow\} aria-label=\{copy\("Next disaster"\)\} onClick=\{\(\) => go\(at \+ 1\)\}><RiArrowRightSLine size=\{20\} aria-hidden="true" \/><\/button>\n\s+<\/div> : null\}/);
  const rows = DISASTER_VAULT_COPY as Record<string, readonly string[]>;
  for (const phrase of ["Previous disaster", "Next disaster"]) assert.ok(rows[phrase]?.length === 3 && rows[phrase].every(text => text.trim() && text !== phrase), phrase);
});

test("the web Vault is one screen: In the news beside the steps, both columns ending 32 px over the window's foot", () => {
  const web = read("../components/web/WebVault.tsx");
  const css = read("../components/web/WebVault.module.css");
  // In the news took the single news line's place under the aid groups; nothing is left below the fold.
  assert.match(web, /<div className=\{styles\.steps\}>\{steps\}<\/div>\n\s+\{\/\*[\s\S]*?\*\/\}\n\s+\{news \? <div className=\{styles\.news\}>\{news\}<\/div> : null\}/);
  assert.doesNotMatch(web, /newsLink|NewsLine/);
  assert.equal(web.split("styles.news").length, 2);
  // 24 px on top + the column + the shell's 32 px = the window; the banner takes what is left.
  assert.match(css, /\.main \{[^}]*min-height: calc\(100dvh - 56px\)/);
  // The words sit in the banner's flow under room for the organizer's row, so a long title makes the banner taller; laid
  // over it (position: absolute, a fixed 300 px) they printed across the organizer on a laptop (22 Dec 2026).
  assert.match(css, /\.banner \{ position: relative; display: flex; flex: 1 0 300px; flex-direction: column; justify-content: flex-end; min-height: min-content; max-height: 660px;/);
  assert.match(css, /\.foot \{ position: relative;[^}]*margin: 72px /);
  assert.match(css, /\.side \{[^}]*top: 104px;[^}]*height: calc\(100dvh - 136px\);[^}]*margin-top: 80px;/);
  assert.doesNotMatch(css, /padding-top: 48px|100dvh - 400px/);
});

test("the web Vault's Latest gifts are plain rows with the cause's cover easing in, and the phone keeps its shade", () => {
  const css = read("../components/screens/VaultScreen.module.css");
  assert.match(css, /:global\(\[data-web-vault\]\) \.onTheWay \.feeWash \{ display: none; \}/);
  assert.match(css, /:global\(\[data-web-vault\]\) \.onTheWay\[data-cover\] strong \{ color: var\(--sl-ink\); \}/);
  assert.match(css, /:global\(\[data-web-vault\]\) \.onTheWay \.feeCover \{ inset: 0 56px 0 auto; width: 64px; -webkit-mask-image: linear-gradient\(90deg, transparent, #000 60%, #000 84%, transparent\);/);
  // One line with an ellipsis (no two-line clamp), the cover narrow enough to start after the words.
  assert.match(css, /:global\(\[data-web-vault\]\) \.onTheWay\[data-cover\] small \{ color: var\(--sl-sub\); \}/);
  assert.doesNotMatch(css, /\[data-cover\] small \{[^}]*line-clamp/);
  // Rows that open somewhere show it on hover and keyboard focus, like the web Activity table, clipped to the card.
  const rows = readFileSync(new URL("../components/screens/VaultsRevamp.module.css", import.meta.url), "utf8");
  assert.match(rows, /:global\(\[data-web-vault\]\) \.vaultContributions \{ overflow: hidden; \}/);
  assert.match(rows, /@media \(hover: hover\) and \(pointer: fine\) \{ :global\(\[data-web-vault\]\) a\.vaultActivityRow:hover \{ background: var\(--sl-surface-alt\); \} \}/);
  assert.match(rows, /:global\(\[data-web-vault\]\) a\.vaultActivityRow:focus-visible \{ outline: 2px solid var\(--sl-focus\); outline-offset: -2px; \}/);
  // The phone's rule is untouched: the cover under its shade, the words white.
  assert.match(css, /\n\.onTheWay\[data-cover\] strong, \.onTheWay\[data-cover\] > b \{ color: #fff; \}/);
  assert.match(css, /\n\.feeWash \{ z-index: -1; background: linear-gradient\(90deg, rgb\(10 12 16 \/ \.84\)/);
});

test("a showcase cause's banner holds its photos in the web version, and the phone keeps the photo grid", () => {
  const screen = read("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(screen, /<ShowcaseHero showcase=\{showcase\} copy=\{vaultCopy\} onOpen=\{web \? setPhoto : undefined\}/);
  assert.match(screen, /\{showcase \? !web && <ShowcasePhotos /);
  const hero = read("../components/vault/DisasterShowcase.tsx");
  assert.match(hero, /\{photo \? <button type="button" className=\{styles\.heroPhoto\} aria-label=\{photoLabel\(at - 1\)\} onClick=\{event => \{/);
  // Owner, 16 Dec 2026 ("swipe swipe sama kaya tampilan app"): a drag or swipe steps the banner, and a swipe that ends
  // on the photo does not open the gallery.
  assert.match(hero, /return \{ swipedRef: swiped, swipe: \{ onPointerDown: onPress, onPointerMove: onMove, onPointerUp: onRelease, onPointerCancel: \(\) => \{ press\.current = null; \} \} \};/);
  assert.match(hero, /const \{ swipedRef, swipe \} = useSwipe\(step, target => \{\n\s+const button = target\.closest\("button"\);\n\s+return !button \|\| button\.classList\.contains\(styles\.heroPhoto\);/);
  assert.match(hero, /\{\.\.\.\(onOpen \? swipe : \{\}\)\}/);
  assert.match(hero, /if \(Math\.abs\(dx\) > SWIPE_PX && Math\.abs\(dx\) > Math\.abs\(event\.clientY - from\.y\)\) \{ swiped\.current = true; step\(dx < 0 \? 1 : -1\); \}/);
  assert.match(hero, /if \(swipedRef\.current\) \{ swipedRef\.current = false; if \(event\.detail !== 0\) return; \}\n\s*onOpen\?\.\(at - 1\);/);
  assert.match(hero, /event\.currentTarget\.setPointerCapture\(event\.pointerId\)/);
  assert.match(read("../components/vault/DisasterShowcase.module.css"), /\.hero\[data-media\] \{ touch-action: pan-y;/);
  assert.match(hero, /\{onOpen \? <div className=\{styles\.heroBar\}>\{chips\}<div className=\{styles\.heroThumbs\}/);
});

// Owner, 23 Dec 2026: the menu stands in the page's top row on every web page. One rule in the shell places it, and no
// screen's styles move it (16 Dec: Activity's own rule moved the bar about 60 px left).
test("web menu: one place at the top of every page, and no screen moves it", () => {
  assert.match(read("../app/globals.css"), /html\[data-view="web"\] \.sl-app-frame-preview \.sl-tabbar \{\s+inset:26px calc\(50% - 50vw\) auto;/);
  const files = (dir: string): string[] => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? files(`${dir}${entry.name}/`) : entry.name.endsWith(".css") ? [`${dir}${entry.name}`] : []);
  for (const file of [...files("../components/"), ...files("../app/")].filter(file => !file.endsWith("app/globals.css")))
    assert.doesNotMatch(read(file).replace(/\/\*[\s\S]*?\*\//g, ""), /sl-tabbar/, `${file} must leave the dock to app/globals.css`);
  assert.match(read("../components/screens/ActivityRevamp.module.css"), /> \.webReceipt \{ grid-column: 2; grid-row: 2; display: flex; min-width: 0; min-height: 0; padding-bottom: 12px; \}/);
});

// The shell names the room a title has beside the menu, since only the shell knows the menu's width; a cause's own name can be
// any length, so its page takes that room less what stands before the name, and shows all of it (24 Dec 2026: the menu covered
// the end of the name on /manage/v5-…). e2e/web-top-menu.spec.ts holds the real menu to --web-menu.
test("web menu: a cause's name of any length keeps to the room the shell leaves beside the menu, and is never cut", () => {
  const shell = read("../app/globals.css"), page = read("../components/cause-v5/CauseV5.module.css");
  assert.match(shell, /html\[data-view="web"\] \{ --web-menu:\d+px; --web-title:calc\(50% - var\(--web-menu\) \/ 2 - 12px\); \}/);
  for (const window of ["1499px", "1365px", "1239px"]) assert.match(shell, new RegExp(`@media \\(max-width:${window}\\) \\{ html\\[data-view="web"\\][^\\n]*--web-menu:`), window);
  const [inline, hanging] = [...page.matchAll(/:global\(html\[data-view="web"\]\) \.top h1 \{ max-width: calc\(var\(--web-title\) - (\d+)px\);([^}]*)\}/g)];
  assert.deepEqual([inline?.[1], hanging?.[1]], ["116", "60"], "Back and the photo stand before the name, then the photo alone");
  assert.match(inline[2], /-webkit-line-clamp: none;/);
});

// Owner pick, 16 Dec 2026 (board "Activity web · Opsi 2 + History"): one kind per filter, a History per other side, and the
// month's totals in USDC only (an XLM movement's dollars are a value at the time, never money in or out).
// Owner, 16 Dec 2026 ("terlalu kaku"): the table's rows are soft and rounded with room between them, each with the phone
// card's doodle for Light and Dark or its cause's cover easing in before the amount, and a day row with that day's total.
// Under 1200 px the names need the room, so the doodles step aside.
test("web Activity rows: doodles and covers before the amount, rounded rows, day totals", () => {
  assert.equal(signedUsdcTotal(40_000_000n), "+$4.00");
  assert.equal(signedUsdcTotal(-125_000_000n), "−$12.50");
  assert.equal(signedUsdcTotal(0n), "$0.00");
  const screen = read("../components/screens/ActivityScreen.tsx");
  assert.match(screen, /\{rowCover \? <MediaImg className=\{styles\.webArtPhoto\} \{\.\.\.coverProps\} aria-hidden="true" \/>\n\s+: art \? <span className=\{styles\.webArt\} aria-hidden="true" \/> : null\}/);
  assert.match(screen, /const dayTotal = partyTotal\(dayItems\);/);
  const css = read("../components/screens/ActivityRevamp.module.css");
  for (const art of ["sent", "received", "vault", "grant", "tip"]) {
    assert.ok(css.includes(`\n.webRow[data-art="${art}"] .webArt { background-image: url("/activity-art/${art}-light.webp"); }\n`), `${art} light`);
    assert.ok(css.includes(`\n:global([data-theme="dark"]) .webRow[data-art="${art}"] .webArt { background-image: url("/activity-art/${art}-dark.webp"); }\n`), `${art} dark`);
  }
  assert.match(css, /\.webRow \{ --web-art-right: 132px; --web-photo: min\(100px, 38%\); position: relative; isolation: isolate; overflow: hidden; width: 100%; min-height: 60px; margin: 2px 0; border: 0; border-radius: 16px;/);
  assert.match(css, /\.webArt \{ top: 5px; height: calc\(100% - 10px\); background-repeat: no-repeat; background-position: right center; background-size: contain; \}/);
  const narrow = css.slice(css.indexOf("@media (min-width: 1024px) and (max-width: 1199px) and (pointer: fine)"));
  assert.match(narrow.slice(0, narrow.indexOf("\n}\n")), /:is\(\.webArt, \.webArtPhoto\) \{ display: none; \}/);
  // History stays narrow so "To or from" shows a whole @username (owner, 17 Dec 2026); under 1500 px the doodles shrink first.
  assert.match(css, /\{ --act-rail: 300px; --act-side: 320px; --act-gap: 24px; \}/);
  assert.match(css, /\{ --act-rail: 248px; --act-side: 300px; --act-gap: 16px; \}/);
  const mid = css.slice(css.indexOf("@media (min-width: 1024px) and (max-width: 1499px) and (pointer: fine)"));
  assert.match(mid.slice(0, mid.indexOf("\n}\n")), /\.webRow\[data-art\] \.webWho \{ padding-right: 56px; \}/);
});

// Orchestrator, 17 Dec 2026: a signed-in hard load drew the guest's one column, then narrowed it once the rows came (CLS
// 0.18). A session cookie (the root layout's hint, so the server's HTML has it) draws the table's frame while the first
// rows load: the rail and the History waiting, the list's card under its head. A guest's page keeps its one column.
test("web Activity: a session cookie draws the table's frame while the first rows load", () => {
  const screen = read("../components/screens/ActivityScreen.tsx");
  assert.match(screen, /const noSessionCookie = useNoSessionCookie\(\);/);
  assert.match(screen, /const webWaiting = web && tab === "personal" && !isLocalPreview && loading && !webTable && supabaseConfigured\(\) && !noSessionCookie;/);
  assert.match(screen, /data-web-activity=\{web \? webTable \|\| webWaiting \? "table" : "" : undefined\}/);
  assert.match(screen, /: webWaiting \? <WebActivityRailWaiting \/> : null\}/);
  assert.match(screen, /<>\{webWaiting \? webHead : null\}<SkeletonRows label=\{h\("checking"\)\} rows=\{5\} testId="activity-loading" \/><\/>/);
  assert.match(screen, /\{webWaiting \? <aside className=\{styles\.webReceipt\} data-web-only="" aria-hidden="true"><WebActivityHistoryWaiting \/><\/aside> : null\}/);
  const rail = read("../components/web/WebActivity.tsx");
  assert.match(rail, /export function WebActivityRailWaiting\(\) \{[\s\S]*?<aside className=\{styles\.rail\} data-web-rail="" aria-hidden="true">/);
  assert.match(rail, /export function WebActivityHistoryWaiting\(\) \{[\s\S]*?<section className=\{styles\.history\}>/);
  // While the month is read, its figures' bars sit in their 28 px lines and a line holds each legend line the loaded rows
  // have, so the card does not move when the figures come.
  assert.match(rail, /\{waiting \? waitParts\.length \? <div className=\{styles\.monthWait\} aria-hidden="true"><i \/>\{waitParts\.map\(part => <i key=\{part\.id\} \/>\)\}<\/div> : null/);
  assert.match(read("../components/web/WebActivity.module.css"), /\.inOut b\[data-wait\] \{ width: 72%; height: 28px; padding: 3px 0;[^}]*background-clip: content-box;/);
});

// Owner, 16 Dec 2026: a gift to a USDC cause, picked in the table, puts that cause in the right panel: the Causes card
// (WebCauseCard, read from the same catalog), then Your gifts, the cause's live Activity, and the organizer's Proof & news,
// each the cause page's own part. The panel loads only when such a gift is picked; any other row keeps its History.
test("web Activity cause panel: the Causes card, then Your gifts, Activity and Proof & news from the cause page's parts", () => {
  const screen = read("../components/screens/ActivityScreen.tsx");
  assert.match(screen, /cause=\{webRow\.context\?\.type === "campaign-donation" \? \/\^\\\/cause\\\/\(v\[345\]-\\d\+\)\$\/\.exec\(activityContextHref\(webRow\.context\) \?\? ""\)\?\.\[1\] \?\? null : null\}/);
  const history = read("../components/web/WebActivity.tsx");
  assert.match(history, /const WebActivityCause = lazy\(\(\) => import\("\.\/WebActivityCause"\)\);/);
  // Until the card is read, its place alone: nothing under it to drop when it fills (17 Dec 2026, a signed-in hard load).
  assert.match(history, /<Suspense fallback=\{wait\}><WebActivityCause causeId=\{cause\} head=\{head\} gifts=\{gifts\} wait=\{wait\} \/><\/Suspense>/);
  assert.match(history, /const wait = <div className=\{styles\.causeCard\} aria-hidden="true"><div className=\{`\$\{styles\.causeCardWait\} sl-skel`\} \/><\/div>;/);
  const panel = read("../components/web/WebActivityCause.tsx");
  // A Cause v5's card is its own read, so that one is waited for too.
  assert.match(panel, /if \(catalog === null \|\| \(key === "v5" && feed === null\)\) return wait;\n  return <>/);
  // A failed read shows the History's head, as for an unlisted cause, never the waiting card for good.
  assert.match(panel, /\(\) => \{ if \(active\) setCatalog\(current => current \|\| false\); \}/);
  assert.match(panel, /\{cause \? <div className=\{styles\.causeCard\}><WebCauseCard cause=\{cause\} \/><\/div> : head\}/);
  assert.match(panel, /const TABS = \["gifts", "activity", "proof"\] as const;/);
  assert.match(panel, /tab === "activity" \? <CauseActivityFeed only="User" \{\.\.\.feedProps\} \/>/);
  // Where the money is and what comes next first, the organizer's own updates after it (owner, 30 Dec 2026).
  assert.match(panel, /<CauseProofOfDelivery campaign=[^\n]+\/>\n\s+<CauseActivityFeed only="Organizer" \{\.\.\.feedProps\} \/>/);
  assert.match(panel, /fetch\(`\/api\/public\/\$\{causeApiNamespace\(key\)\}\/\$\{id\}\/activity\$\{at \? `\?at=\$\{at\}` : ""\}`/);
  assert.match(panel, /const giftAt = useLiveGiftAt\("web-activity-cause"\);/);
  // The cause page shows the same card, in the same order.
  assert.match(read("../components/screens/CauseV2DetailScreen.tsx"), /\{tab === "Proof" && <CauseProofOfDelivery campaign=\{campaign\} [\s\S]+?<\/CauseProofOfDelivery>\}\n\n\s+\{tab === "Proof" && <div className=\{styles\.proofNews\}>/);
  const css = read("../components/web/WebActivity.module.css");
  assert.match(css, /\.history\[data-cause\] \{ overflow-y: auto; scrollbar-width: none; \}/);
  assert.match(css, /\.causeTabs \{ position: sticky; top: 0;/);
  // In the 300-320 px panel the tabs take their labels' widths and the card's goal line spans under the share (17 Dec 2026).
  assert.match(css, /\.causeTabs \{[^}]*grid-template-columns: repeat\(3, auto\);/);
  const causeCss = read("../components/web/WebCauses.module.css");
  assert.match(causeCss, /\.fig \{ display: grid; grid-template-columns: minmax\(0, 1fr\) auto; align-items: start; gap: 2px 12px; \}\n\.amt \{ display: contents; \}\n\.fig \.of \{ grid-column: 1 \/ -1; \}/);
  assert.match(causeCss, /\.money \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
  // Donate is never cut: Read story shortens first; a cut tab keeps its whole name as its title (17 Dec 2026).
  assert.match(causeCss, /\.foot \{ container-type: inline-size; display: grid; grid-template-columns: minmax\(0, max-content\) minmax\(max-content, 1fr\);/);
  assert.match(causeCss, /@container \(max-width: 260px\) \{\n  \.foot > \[data-quick-story\] \{ width: 46px; padding: 0; \}\n  \.foot > \[data-quick-story\] \.btnText \{ display: none; \}\n\}/);
  assert.match(read("../components/web/WebCauseParts.tsx"), /title=\{webCopy\(locale, "Read story"\)\} aria-label=\{webCopy\(locale, "Read story"\)\}>\n\s+<RiBookOpenLine size=\{18\} aria-hidden="true" \/><span className=\{styles\.btnText\}>/);
  assert.match(read("../components/web/WebActivityCause.tsx"), /tabIndex=\{tab === key \? 0 : -1\} title=\{label\(key\)\}/);
  assert.match(css, /\.causeCardWait \{ height: 588px; border-radius: 24px; \}/);
});

// 17 Dec 2026 (Orchestrator, a signed-in hard load of Home at 1707 px): the held LIVE row sat in the lead's empty cell,
// then dropped 541 px; the lead's own place now stands while the catalog is read.
test("web Home: the held LIVE row takes the strip's place, and the lead's place stands while the catalog is read", () => {
  const home = read("../components/screens/PrototypeHomeScreen.module.css");
  assert.match(home, /\.liveHome:has\(\[data-web-wide\]\) :is\(\[data-live-ticker\], \[data-live-hold\]\) \{ grid-area:ticker; margin:20px 0 12px; \}/);
  assert.match(read("../components/HomeDonationTicker.tsx"), /data-live-hold=\{causes\.length \? "drawn" : ""\}>\{tag\}<\/div>/);
  const web = read("../components/web/WebHome.tsx");
  assert.match(web, /<\/section> : waiting \? <section className=\{`\$\{styles\.leadWaiting\} sl-skel`\} data-web-only data-web-lead aria-hidden="true" \/> : null\}/);
  assert.match(read("../app/page.tsx"), /waiting=\{catalog\.status === "loading"\} \/> : undefined;/);
});

test("web Activity: kind filters, the other side a History gathers, and the month in USDC", () => {
  const usdc = { code: "USDC", issuer: "G", contractId: "C", decimals: 7, network: "testnet" } as const;
  const xlm = { code: "XLM", issuer: null, contractId: null, decimals: 7, network: "testnet" } as const;
  const base = { hash: "a".repeat(64), fee: { status: "unavailable" }, kind: "soroban-transfer", counterparty: "GPERSON" } as const;
  const move = (id: string, at: string, direction: "sent" | "received", units: string, extra: object = {}) =>
    ({ ...base, id, createdAt: at, direction, amountStroops: units, asset: usdc, ...extra }) as WalletActivityItem;
  const gift = move("1", "2026-12-16T05:00:00Z", "sent", "50000000", { context: { type: "campaign-donation", contractId: "CC", referenceId: "6", title: "Tarps" } });
  const vault = move("2", "2026-12-15T05:00:00Z", "sent", "20000000", { context: { type: "disaster-contribution", contractId: "CV", referenceId: null, title: null } });
  const tip = move("3", "2026-12-14T05:00:00Z", "sent", "10000000", { tip: { anonymous: false } });
  const sent = move("4", "2026-12-13T05:00:00Z", "sent", "20000000");
  const grant = move("5", "2026-12-04T05:00:00Z", "received", "1000000000", { grant: true, counterparty: "GTREASURY" });
  const old = { ...move("6", "2026-12-04T04:00:00Z", "sent", "100000000"), asset: xlm } as WalletActivityItem;
  const lastMonth = move("7", "2026-11-30T05:00:00Z", "sent", "990000000");
  const items = [gift, vault, tip, sent, grant, old, lastMonth];
  const count = (filter: keyof typeof WEB_ACTIVITY_FILTERS) => items.filter(WEB_ACTIVITY_FILTERS[filter]).map(item => item.id);
  assert.deepEqual(count("donated"), ["1"]);
  assert.deepEqual(count("vault"), ["2"]);
  assert.deepEqual(count("tip"), ["3"]);
  assert.deepEqual(count("sent"), ["4", "6", "7"]);
  assert.deepEqual(count("received"), ["5"]);
  assert.equal(activityParty(gift), "campaign:CC:6");
  assert.equal(activityParty(vault), "vault");
  assert.equal(activityParty(grant), "salapi");
  assert.equal(activityParty(sent), activityParty(tip));
  const month = activityMonth(items, false)!;
  assert.equal(month.start.getMonth(), new Date(gift.createdAt).getMonth());
  assert.equal(month.inUnits, 1000000000n);
  assert.equal(month.outUnits, 100000000n);
  assert.deepEqual({ ...month.out }, { donated: 50000000n, vault: 20000000n, sent: 20000000n, tip: 10000000n, withdraw: 0n, other: 0n });
  assert.equal(month.xlm, 1);
  assert.equal(month.partial, false);
  assert.equal(activityMonth(items.slice(0, 3), true)!.partial, true);
  assert.equal(activityMonth([], false), null);
  assert.equal(partyTotal([sent, tip]), -30000000n);
  assert.equal(partyTotal([old]), null);
});

// Owner, 16 Dec 2026 ("Ya, sebulan penuh"): the card counts the whole calendar month, read on the server page by page with
// the Activity page's labels, not only the 30 loaded rows.
test("web Activity month: the whole calendar month, its edges, rows past the first 30, and Tips", async () => {
  const { activityTotals, monthRange, monthTotalsFromJson, monthTotalsJson } = await import("../lib/web-activity.ts");
  const usdc = { code: "USDC", issuer: "G", contractId: "C", decimals: 7, network: "testnet" } as const;
  const base = { hash: "a".repeat(64), fee: { status: "unavailable" }, kind: "soroban-transfer", counterparty: "GPERSON" } as const;
  const move = (id: string, at: number, direction: "sent" | "received", units: string, extra: object = {}) =>
    ({ ...base, id, createdAt: new Date(at).toISOString(), direction, amountStroops: units, asset: usdc, ...extra }) as WalletActivityItem;
  const { from, to } = monthRange("2026-12-16T05:00:00Z");
  assert.equal(new Date(from).getDate(), 1);
  assert.equal(new Date(to).getMonth(), (new Date(from).getMonth() + 1) % 12, "December's month ends at January's first day");
  // 35 small sends (past one page of 30), a tip, a vault gift, the first and last instants of the month, and both sides.
  const sends = Array.from({ length: 35 }, (_, n) => move(`s${n}`, to - 3_600_000 * (n + 2), "sent", "1000000"));
  const items = [move("tip", to - 60_000, "sent", "20000000", { tip: { anonymous: false } }), ...sends,
    move("vault", from + 60_000, "sent", "30000000", { context: { type: "disaster-contribution", contractId: "CV", referenceId: null, title: null } }),
    move("first", from, "received", "50000000"), move("next", to, "sent", "990000000"), move("before", from - 1, "received", "990000000")];
  const totals = activityTotals(items, from, to);
  assert.equal(totals.transfers, 38, "35 sends, the tip, the vault gift and the month's first instant; not its end or the day before");
  assert.equal(totals.inUnits, 50000000n);
  assert.deepEqual({ ...totals.out }, { donated: 0n, vault: 30000000n, sent: 35000000n, tip: 20000000n, withdraw: 0n, other: 0n });
  const wire = JSON.parse(JSON.stringify(monthTotalsJson(totals)));
  assert.deepEqual(monthTotalsFromJson(wire), totals);
  for (const bad of [null, { ...wire, inUnits: "-1" }, { ...wire, out: { ...wire.out, tip: 5 } }, { ...wire, xlm: 1.5 }, { ...wire, out: null }])
    assert.equal(monthTotalsFromJson(bad), null);

  // The server read: newest first, each page labelled (withdrawals, then the tip fold), stopping once a page reaches past
  // the month, or after MAX_MONTH_PAGES with `complete: false`.
  const pages = [items.slice(0, 30), items.slice(30)];
  const seen: unknown[] = [];
  let owner: string | null = "owner-1";
  let pageCount = pages.length;
  let organizer: string | undefined = "GORG", tipRead = "read";
  const server = appRequire({ stubs: {
    "@stellar/stellar-sdk": { StrKey: { isValidEd25519PublicKey: (key: string) => key === "GWALLET" } },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { public_key: "GWALLET" }, error: null }) }) }) }) }) },
    "@/lib/server/walletActivity": { readWalletActivityPage: async (address: string, cursor: string | null, options: unknown) => {
      const index = cursor === null ? 0 : Number(cursor);
      seen.push(["page", address, cursor, options]);
      const page = pages[Math.min(index, pages.length - 1)];
      return { ok: true, address, items: page, nextCursor: index + 1 < pageCount ? String(index + 1) : null };
    } },
    "@/lib/server/walletActivityWithdrawal": { attachConfirmedWalletWithdrawals: async (who: string, _wallet: string, rows: WalletActivityItem[]) => { seen.push(["withdrawals", who, rows.length]); return rows; } },
    // The fold drops a tip router's fee transfer, as organizerTips.ts does: here the first send.
    "@/lib/server/organizerTips": { attachOrganizerTips: async (_wallet: string, rows: WalletActivityItem[]) => {
      if (tipRead === "throws") throw new Error("unavailable");
      return tipRead === "unread" ? { items: rows.map(row => ({ ...row, tip: undefined })), unread: true } : { items: rows.filter(row => row.id !== "s0"), unread: false }; } },
    "@/lib/server/walletActivityContext": { resolveActivityContextTitles: async (rows: WalletActivityItem[]) => {
      seen.push(["organizers", rows.map(row => row.id)]);
      return (all: WalletActivityItem[]) => all.map(row => row.context?.type === "campaign-donation" ? { ...row, context: { ...row.context, organizer } } : row); } },
    "@/lib/server/userWallet": { verifiedOwnerOrNull: async () => owner },
    "@/lib/server/shortReadCache": { cachedRead: (key: string, ttl: number, run: () => Promise<unknown>, options: unknown) => {
      seen.push(["cache", key, ttl, options]); return run(); } },
  } })<{ currentWalletActivityMonth(from: number, to: number, options?: { fresh?: boolean }): Promise<Record<string, unknown>>; MAX_MONTH_PAGES: number }>("@/lib/server/walletActivityMonth");
  // An empty page in between (failed or self payments only) does not end the read early.
  pages.splice(1, 0, []); pageCount = 3;
  const answer = await server.currentWalletActivityMonth(from, to, { fresh: true });
  assert.equal(JSON.stringify(answer), JSON.stringify({ ok: true, ownerId: "owner-1", complete: true, giftTips: "0",
    ...monthTotalsJson({ ...totals, transfers: 37, out: { ...totals.out, sent: 34000000n } }) }));
  assert.equal(JSON.stringify(seen), JSON.stringify([["cache", `activity-month:owner-1:${from}:${to}`, 5_000, { fresh: true }],
    ["page", "GWALLET", null, { fees: false }], ["withdrawals", "owner-1", 30], ["page", "GWALLET", "1", { fees: false }], ["withdrawals", "owner-1", 0],
    ["page", "GWALLET", "2", { fees: false }], ["withdrawals", "owner-1", 10]]));
  pageCount = 99; seen.length = 0;
  const pages30 = Array.from({ length: server.MAX_MONTH_PAGES }, () => items.slice(0, 30));
  pages.splice(0, pages.length, ...pages30);
  assert.equal((await server.currentWalletActivityMonth(from, to)).complete, false, "a busier month says it stops early");
  assert.equal(seen.filter(entry => (entry as unknown[])[0] === "page").length, server.MAX_MONTH_PAGES);
  // The tips given with a gift (the phone's list writes them inside it) are said apart: only those gifts' organizers are
  // read, the totals stay as they were, and an organizer that could not be read leaves the part unknown, never zero.
  const cause = (id: string, at: number) => move(id, at, "sent", "30000000", { context: { type: "campaign-donation", contractId: "CC", referenceId: "1", title: null, causeVersion: 3 } });
  const tipTo = (id: string, at: number, to: string) => move(id, at, "sent", "20000000", { counterparty: to, tip: { anonymous: false, vaultUnits: "0", salapiUnits: "400000" } });
  const gifts = [tipTo("25791987282128899:sac-0", to - 80_000, "GORG"), cause("25791987282128898:sac-0", to - 90_000), tipTo("25791987282128897:sac-0", to - 600_000, "GORG"), cause("25791987282128896:sac-0", from + 60_000)];
  pages.splice(0, pages.length, gifts); pageCount = 1; seen.length = 0;
  const tips = await server.currentWalletActivityMonth(from, to);
  assert.equal(tips.giftTips, "20000000");
  assert.equal(JSON.stringify(tips.out), JSON.stringify(monthTotalsJson(activityTotals(gifts, from, to)).out));
  assert.equal(JSON.stringify(seen.at(-1)), JSON.stringify(["organizers", ["25791987282128898:sac-0"]]));
  // Tips that were not read look like plain sends: unknown too, so the month says no figure under a row that holds one.
  for (tipRead of ["unread", "throws"]) assert.equal((await server.currentWalletActivityMonth(from, to)).giftTips, null, tipRead);
  tipRead = "read"; organizer = undefined;
  assert.equal((await server.currentWalletActivityMonth(from, to)).giftTips, null);
  owner = null;
  assert.equal(JSON.stringify(await server.currentWalletActivityMonth(from, to)), JSON.stringify({ ok: false, code: "unauthenticated" }));

  // The route takes one calendar month only (27 to 32 days), nothing else, and keeps the answer private.
  const route = read("../app/api/account/activity/month/route.ts");
  assert.match(route, /end - start < 27 \* DAY \|\| end - start > 32 \* DAY/);
  assert.match(route, /"Cache-Control": "private, no-store", Vary: "Cookie"/);
  // The rail reads it once per month shown and again when a new movement heads the list; the loaded rows stand in until then.
  const rail = read("../components/web/WebActivity.tsx"), monthRead = read("../lib/ui/useActivityMonth.ts");
  assert.match(rail, /const read = useActivityMonth\(key, refreshKey\);/);
  assert.match(monthRead, /\}, \[key, refreshKey\]\);/);
  assert.match(monthRead, /const fresh = keptMonth\(key\)\?\.head !== head;/);
  assert.match(route, /currentWalletActivityMonth\(start, end, \{ fresh: freshRequested\(request\) \}\)/);
  assert.match(rail, /const month = loaded && full \? \{ \.\.\.loaded, \.\.\.full\.totals, outUnits: outTotal\(full\.totals\.out\), partial: false \} : loaded;/);
  assert.match(rail, /\{readFailed && month\.partial \?/);
  // Until it answers the figures wait (no loaded-rows total first); the loaded rows stand in only when the read fails.
  // A month this device last read shows meanwhile (scripts/private-cache.test.mts).
  assert.match(rail, /const waiting = Boolean\(key\) && !full && !readFailed;/);
  assert.match(rail, /\{waiting \? <b data-wait="" \/> : <b>\+\{formatUsdcList\(month\.inUnits\)\}<\/b>\}/);
  assert.match(rail, /\{waiting \? <b data-wait="" \/> : <b>−\{formatUsdcList\(month\.outUnits\)\}<\/b>\}/);
  assert.match(rail, /\{waiting \? waitParts\.length \? <div className=\{styles\.monthWait\} aria-hidden="true">/);
  assert.match(rail, /\{month\.xlm && !waiting \?/);
});

// 24 Dec 2026: the month's card waited for up to ten history pages even when the rows on screen held the whole month.
test("web Activity month: rows that reach past the month's first day are the whole month, so nothing is read", async () => {
  const { activityTotals, monthRange } = await import("../lib/web-activity.ts");
  const usdc = { code: "USDC", issuer: "G", contractId: "C", decimals: 7, network: "testnet" } as const;
  const { from, to } = monthRange("2026-12-16T05:00:00Z");
  const move = (id: string, at: number, units: string) => ({ id, hash: "a".repeat(64), fee: { status: "unavailable" }, kind: "soroban-transfer",
    counterparty: "GPERSON", createdAt: new Date(at).toISOString(), direction: "sent", amountStroops: units, asset: usdc }) as WalletActivityItem;
  const month = [move("a", to - 60_000, "10000000"), move("b", from + 60_000, "20000000")], before = move("c", from - 1, "990000000");
  const asked: string[] = [];
  type Read = ReturnType<typeof import("../lib/ui/useActivityMonth.ts").useActivityMonth>;
  const rail = (items: WalletActivityItem[], morePages: boolean, answer: Read = null) => {
    const { WebActivityRail } = appRequire({ stubs: {
      "@/components/I18nProvider": { useT: () => ({ locale: "en" }) },
      "@/lib/ui/useActivityMonth": { useActivityMonth: (key: string) => { asked.push(key); return key ? answer : null; } },
    } })<typeof import("../components/web/WebActivity.tsx")>("@/components/web/WebActivity");
    return renderToStaticMarkup(React.createElement(WebActivityRail, { items, morePages, filter: "all", onFilter() {}, owner: "owner", refreshKey: "a" }));
  };
  const out = (html: string) => /Money out<\/small>(.*?)<\/p>/.exec(html)![1];
  assert.equal(out(rail([...month, before], true)), "<b>−$3.00</b>", "the row from the month before proves the month is all here");
  assert.equal(out(rail(month, false)), "<b>−$3.00</b>", "no earlier page is left");
  assert.deepEqual(asked.splice(0), ["", ""], "the server is not asked");
  // The month goes on past the loaded rows: their part of it never stands as the month while it is read.
  assert.equal(out(rail(month, true)), '<b data-wait=""></b>');
  assert.deepEqual(asked.splice(0), [`owner:${from}:${to}`]);
  const totals = activityTotals([...month, move("d", from, "50000000")], from, to);
  assert.equal(out(rail(month, true, { totals, complete: true })), "<b>−$8.00</b>");
  assert.match(rail(month, true, { totals, complete: false }), /Totals cover this month&#x27;s latest 3 transfers\./, "a month cut short says so, also from this device's copy");
  assert.match(rail(month, true, "failed"), /Totals cover the transfers loaded so far\./);
});

// Owner, 16 Dec 2026 ("harusnya ada tab, trending, almosth there sama new … bisa swipe"; "nominal … usdc … orginizer …
// foto … rating"): the web hero holds each Home tag's own causes (no rule of its own) in a carousel, and
// each week row reads its money as web Causes rows do and its organizer as Quick donate's card does.
test("web Home: hero tabs from Home's tag rules in a swipeable carousel, week rows with USDC, photo and rating", () => {
  const home = read("../components/web/WebHome.tsx");
  assert.match(home, /const HERO_TABS: HomePickKind\[\] = \["trending", "almost", "new"\];/);
  // The arrows flank the dots at the far end of the tabs' row; a long tab counts instead.
  assert.match(home, /\{count > MAX_DOTS \? <span className=\{styles\.heroCount\}>\{entryCopy\(locale, "\{n\} of \{count\}", \{ n: at \+ 1, count \}\)\}<\/span>/);
  assert.match(read("../components/web/WebHome.module.css"), /\.heroNav \{ position:absolute; top:32px; right:20px;/);
  // Almost there in the hero holds every open cause, closest to its goal first (owner, 16 Dec 2026).
  assert.match(home, /const hero = \{ \.\.\.ranked, almost: homeCausesClosestFirst\(causes\) \};/);
  assert.match(home, /const ranked = homeCausePickLists\(causes, now\);/);
  assert.match(home, /\{homeCopy\(locale, PICK_LABEL\[kind\]\)\}/);
  assert.match(home, /<HeroCarousel key=\{tab\?\.kind \?\? "lead"\}/);
  assert.doesNotMatch(home, /setInterval\(/);
  assert.match(home, /inert=\{!current\}/);
  assert.match(home, /const photos = usePublicAccountPhotos\(wallets\);\n {2}const ratings = usePublicOrganizerRatings\(wallets\);/);
  assert.match(home, /causesCopy\(locale, "raised of \{goal\}"\)/);
  assert.match(home, /`\$\{figures\.goal\.replace\("\$", ""\)\} USDC`/);
  assert.match(home, /<OrganizerRatingSlot rating=\{rating\} \/>/);
});

// Ariq, 22 Dec 2026: the donation popup said "No ratings yet", then "4.7 (3)". Not read yet and nobody has rated are two
// answers, and every card takes them from one component, which keeps the line's place while it is read.
test("a rating still being read is never shown as No ratings yet, on any card", () => {
  const slot = read("../components/ui/OrganizerRating.tsx");
  assert.match(slot, /data-rating-unread=\{rating \? undefined : ""\}/);
  assert.match(read("../app/globals.css"), /\[data-rating-unread\] \{ visibility: hidden; \}/);
  for (const path of ["../components/web/WebHome.tsx", "../components/web/WebQuickDonate.tsx", "../components/welcome/WelcomeSheet.tsx"]) {
    assert.match(read(path), /<OrganizerRatingSlot rating=\{rating\} \/>/, path);
    assert.doesNotMatch(read(path), /No ratings yet|ratings\.get\(wallet\) \?\? null/, path);
  }
  assert.match(read("../components/web/WebQuickStory.tsx"), /data-rating-unread=\{unread\}/);
  assert.match(read("../components/welcome/Welcome.tsx"), /data-rating-unread=\{rating \? undefined : ""\}/);
});

// Owner, 26 Dec 2026: a click on Home's big cause turned its photo and nothing opened the cause, and the news card's photo
// and title did nothing. A cause's photo on a page is WebCauseStory, whose link opens the cause; a tap that turns photos is
// only for where the cause is open already. e2e/cause-cards-open-popup.spec.ts clicks every photo and title.
test("a cause's photo opens the cause on every web card; a tap turns photos only inside its popup and the welcome", () => {
  const files = ["components", "app"].flatMap(folder => readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true, encoding: "utf8" })
    .filter(file => file.endsWith(".tsx")).map(file => `${folder}/${file.replaceAll("\\", "/")}`));
  const using = (part: RegExp) => files.filter(file => part.test(read(`../${file}`))).sort();
  // A new card draws WebCauseStory. Only a place where the cause is open already joins these lists.
  assert.deepEqual(using(/\buseWebStory\((?!count: number)/), ["components/web/WebCauseStory.tsx", "components/web/WebQuickDonate.tsx", "components/welcome/Welcome.tsx", "components/welcome/WelcomeSheet.tsx"]);
  assert.deepEqual(using(/<WebStoryPhotos\b/), ["components/web/WebCauseStory.tsx", "components/web/WebQuickDonate.tsx", "components/welcome/WelcomeSheet.tsx"]);
  const card = read("../components/web/WebCauseStory.tsx");
  assert.match(card, /useWebStory\(photos\.length, \{ tap: "opens", active: seen && !popup && !paused, onEdge, entry \}\);/);
  assert.match(card, /<Link href=\{href\} className=\{styles\.reelOpen\} data-story-open=\{story\.at\} tabIndex=\{-1\} aria-hidden="true"/);
  // Home's big cause and its news card: the photo, and the title as a link of its own.
  const home = read("../components/web/WebHome.tsx");
  assert.equal(home.match(/<WebCauseStory /g)?.length, 2);
  assert.match(home, /<h2><Link href=\{homeCauseHref\(cause\.id\)\} prefetch=\{false\}>/);
  assert.doesNotMatch(home, /<h2>\{/);
  // The arrows show without a pointer over the photo where they are the hint, and where nothing can hover.
  const css = read("../components/web/WebStory.module.css");
  assert.match(css, /@media \(hover: none\) \{ \.reelArrow \{ opacity:1; \} \}/);
  assert.match(css, /\.reelArrow:focus-visible, \.reel\[data-hints\] \.reelArrow \{ opacity:1; \}/);
});

// Owner, 16 Dec 2026 (16:57 WIB: "gambar yg nge slide sendiri kaya instagram story … orginizernya gaada pfp nya, dan
// rating nya gaada … user juga bisa swipe foto yg didalam campaign tersebut tampa perlu klik yg muncul popup nya"): each
// hero cause plays its photos as Quick donate's story does, its swipes step photos and then causes, and its organizer
// line carries their photo and rating.
test("web Home hero: each cause's photos play as the popup's story, on into the next cause, with the organizer's photo and rating", () => {
  const home = read("../components/web/WebHome.tsx");
  // One story for both (no copy of the popup's in the hero), drawn as on every card (WebCauseStory), its arrows always there.
  assert.match(home, /<WebCauseStory href=\{homeCauseHref\(cause\.id\)\} photos=\{causeStoryPhotos\(cause\)\} className=\{styles\.heroPhoto\} sizes="840px" minWidth=\{828\}[\s\S]{0,120} paused=\{!current\} hints onEdge=\{onEdge\} entry=\{entry\}/);
  assert.match(home, /onEdge=\{count > 1 \? by => edge\(slide, by\) : undefined\}/);
  // Still under the popup too: every story reads that itself (useQuickDonateOpen), whichever door opened it.
  assert.match(read("../components/web/WebCauseStory.tsx"), /active: seen && !popup && !paused,/);
  assert.doesNotMatch(home, /STORY_MS|setPointerCapture|data-drag|scrollTo\(/);
  // A story never stands still (owner check 16 Dec 2026: a one-cause tab stopped on its last photo): past the row's
  // last photo it goes round to the first cause, before the first to the last cause's last photo, a lone cause to itself.
  // The arrows, dots and keys still stop at the ends.
  assert.match(home, /show\(\(slide \+ by \+ count\) % count, by < 0\);/);
  assert.match(home, /const target = Math\.max\(0, Math\.min\(count - 1, to\)\);\n\s*if \(target !== at\) show\(target, false\);/);
  assert.match(home, /disabled=\{at === 0\}/);
  // The organizer line: photo, @handle, rating (or No ratings yet once read; its place is kept until then), then the place.
  assert.match(home, /<div className=\{styles\.leadBy\} data-testid="web-hero-organizer">\{organizer\(cause, 64\)\}<\/div>/);
  assert.equal(home.split("{organizer(cause, ").length, 2);
  const css = read("../components/web/WebHome.module.css");
  // Only the hero moves its track, by a transform (in line at any width), and a slide never shows its neighbour's photos.
  assert.match(home, /<div className=\{styles\.heroTrack\} style=\{\{ transform: `translateX\(\$\{-at \* 100\}%\)` \}\}>/);
  assert.match(css, /\.heroTrack \{ display:flex; flex:1; min-width:0; transition:transform 500ms /);
  assert.doesNotMatch(css, /scroll-snap/);
  assert.match(css, /\.heroSlide \{ [^}]*overflow:hidden;/);
  assert.match(read("../components/web/WebStory.tsx"), /node\.addEventListener\("wheel", onWheel, \{ passive: false \}\);/);

  // In a row (no loop): no copies, and past either end the story hands over to the next or previous cause.
  assert.deepEqual(storyTrack(3, false), [0, 1, 2]);
  const first = storyStart(3, false);
  assert.equal(storyMove(first, 3, false, -1), -1);
  const last = storyStart(3, false, true);
  assert.equal(storyAt(last, 3, false), 2);
  assert.equal(storyMove(last, 3, false, 1), 1);
  assert.equal(storyMove(storyStart(1, false), 1, false, 1), 1);
  // A popup opens on the photo shown where it was opened (Welcome A v2), within the photos it has.
  assert.equal(storyAt(storyStart(3, true, false, 2), 3, true), 2);
  assert.equal(storyAt(storyStart(3, false, false, 9), 3, false), 2);
  assert.equal(storyAt(storyStart(3, true, false, -1), 3, true), 0);
  assert.ok(storyMounted(storyStart(3, true, false, 2), 3, true, 2));
  // The cause in view mounts its next photo ahead; one not in view only the photos it has shown.
  assert.ok(storyMounted(first, 3, false, 1));
  assert.ok(!storyMounted(first, 3, false, 1, false));
  assert.ok(storyMounted(first, 3, false, 0, false));
});

// Owner, 16 Dec 2026 (screenshot /cause/v3-11): "donate itu menyatu saja" with the raised card and opens in a popup, the
// cover at least 320px high (26 Dec 2026, instead of the smaller one of 16 Dec), and the Vault's Contribute opens over the Vault too.
test("web cause page: Save, Share and Donate in the raised card, a tall cover; web Contribute in a popup", () => {
  const detail = read("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(detail, /const barInCard = useWebLayoutShown\(\);/);
  assert.match(detail, /\{frame && !barInCard && createPortal\(ctaBar, frame\)\}/);
  assert.match(detail, /\{barInCard && ctaBar\}\n {6}<\/section>/);
  assert.match(detail, /href=\{\x60\/donate\/\$\{savedId\}\x60\} data-testid="cause-v2-donate" data-quick-donate="">/);
  const css = read("../components/cause/CauseSource.module.css");
  assert.match(css, /\.screen\[data-web-cause\] :is\(\.heroImage, \.coverEmpty\) \{ height: var\(--cause-cover\); \}/);
  // The loading frame and a showcase cause's clip take the same height (e2e/web-loading-frame.spec.ts measures the first two).
  for (const file of ["route-loading/RouteLoading", "vault/DisasterShowcase"]) assert.match(read(`../components/${file}.module.css`), /main\[data-web-cause\][^\n]*\{ height: var\(--cause-cover\);/, file);
  // What the cover cuts of a photo leaves the faces in view (26 Dec 2026): the photo and the story's later ones alike.
  assert.match(css, /\.screen\[data-web-cause\] :is\(\.heroImage, \.storySlide\) \{ object-position: var\(--cover-at\); \}/);
  // The tapped card's photo behind the cover has the same crop, so nothing jumps when the cover is in.
  assert.match(css, /\.screen\[data-web-cause\] \{ --cover-at: 50% 25%; --cause-cover: clamp\(320px, calc\(100vh - 624px\), 520px\); \}/);
  assert.match(read("../lib/ui/cause-card-handoff.ts"), /var\(--cover-at, center\) \/ cover url/);
  assert.match(css, /\.screen\[data-web-cause\] \.funding > \.ctaBar \{ position: static;/);
  assert.doesNotMatch(css, /\.ctaBar\[data-cause\] \{ right: max\(/);
  const controls = read("../components/DisasterControls.tsx");
  assert.match(controls, /<ContributeButton className=\{[^\n]+\} label=\{copy\("Contribute"\)\} onContribute=\{onContribute\} \/>/);
  const popup = read("../components/web/WebContribute.tsx");
  assert.match(popup, /onClick=\{web \? openOver : onContribute\}/);
  assert.match(popup, /window\.addEventListener\(OPEN_EVENT, open\);/);
  assert.match(read("../components/WebView.tsx"), /\{web \? <WebContributeHost \/> : null\}/);
  assert.match(css, /\.screen\[data-web-cause\] \{[^\n]*padding: 24px 0 32px;/);
  assert.match(popup, /<iframe ref=\{frame\} src=\{CONTRIBUTE_PATH\}/);
  // Board farreledwin/salapi#23: the frame names its popup, so Thank you keeps the row under Close empty and its blue card
  // never sits under Close; a phone never has the marker (e2e/web-contribute-done-close.spec.ts measures it).
  assert.match(popup, /<iframe ref=\{frame\} src=\{CONTRIBUTE_PATH\}[^\n]* data-web-popup="contribute"/);
  assert.match(read("../components/ResponsiveFrameTheme.tsx"), /parentFrame\.getAttribute\("data-web-popup"\)[\s\S]*root\.dataset\.webPopup = popup;/);
  assert.match(read("../components/VaultParts.module.css"), /:global\(html\[data-web-popup="contribute"\]\) \.flowHost:has\(\.success\) \{ padding-top: 56px; \}/);
  assert.match(popup, /setSending\(frameSending\(frame\.current\)\);/);
  assert.match(popup, /onCancel=\{event => \{ if \(locked\(\)\) event\.preventDefault\(\); \}\}/);
  assert.match(popup, /if \(locked\(\) && !leaving\.current\) \{ dialog\.current\?\.showModal\(\); return; \}/);
  assert.match(popup, /disabled=\{sending\}/);
  assert.match(popup, /if \(path !== "\/vault"\) router\.push\(/);
  assert.match(read("../components/screens/TransparencyScreen.tsx"), /data-testid="vault-contribute-review"/);
});

// Orchestrator's signed-in QA, 16 Dec 2026: after a Quick donate the cause page behind kept 92.12 USDC and 7 donors until
// a reload. Thank you in the frame has the page behind read again: its server render (raised, donors, activity) and
// this page's money reads; the Vault's Contribute popup reads the balance again on its Thank you.
test("web popups: the page behind reads again once the gift goes through", () => {
  const quick = read("../components/web/WebQuickDonate.tsx");
  assert.match(quick, /if \(now === "success" && !gave\.current\) \{ gave\.current = true; setGaveV5\(!!causeV5RouteId\(cause\.id\)\); refreshMoneyReads\(\); router\.refresh\(\); \}/);
  // Ariq, 23 Dec 2026: beside Thank you the photo side still said 0% of goal for a Cause v5, which the live snapshot leaves out.
  assert.match(quick, /const giftAt = gaveV5 \? `\$\{liveAt\}\+` : liveAt;/);
  assert.match(quick, /if \(gave\.current\) \{ refreshMoneyReads\(\); router\.refresh\(\); \}\n {4}closeRef\.current\(\);/);
  const contribute = read("../components/web/WebContribute.tsx");
  assert.match(contribute, /if \(!gave\.current && doc\?\.querySelector\('\[data-testid="vault-contribute-done"\]'\)\) \{\n {10}gave\.current = true;\n {10}refreshMoneyReads\(\);/);
  assert.match(read("../components/screens/TransparencyScreen.tsx"), /<div className=\{parts\.flowHost\} data-testid="vault-contribute-done">/);
});

// Orchestrator's signed-in QA, 16 Dec 2026: after a $1 Contribute in the popup the pool behind moved, but Latest gifts and
// "collected in December" waited for a reload: their GETs answered from an edge copy up to 30 s old.
test("web Contribute: the Vault behind reads its gifts and month total again, past the edge copy", () => {
  const popup = read("../components/web/WebContribute.tsx");
  assert.match(popup, /refreshMoneyReads\(\);\n {10}window\.dispatchEvent\(new Event\(VAULT_GIFT_EVENT\)\);/);
  const screen = read("../components/screens/TransparencyScreen.tsx");
  assert.match(screen, /const gift = \(\) => \{ setLiveAt\(new Date\(\)\.toISOString\(\)\); void refresh\(\); \};\n {4}window\.addEventListener\(VAULT_GIFT_EVENT, gift\);/);
  const controls = read("../components/DisasterControls.tsx");
  assert.match(controls, /readVaultEvents\(vaultKey, liveQuery\(live\)\)/);
  assert.match(controls, /readVaultMonths\(vaultKey, liveQuery\(live\)\)/);
  assert.match(controls, /\}, \[proposalsGate, before, tab, vaultKey, live\]\);/);
  for (const route of ["events", "months"])
    assert.match(read(`../app/api/public/disaster-vault/${route}/route.ts`), /at\.length > 1 \|\| \(at\.length === 1 && !\/\^\\d\{1,13\}\$\/\.test\(at\[0\]\)\)/);
});

// Owner, 16 Dec 2026 (21:30 WIB): "saya klik back tapi gabisa saya klik X". Review has sent nothing, so X, Esc and a
// click outside close Quick donate and Contribute there; only a gift on its way (Confirm busy) keeps them open.
test("a popup closes on Review while nothing is sent, and stays open while Confirm sends", () => {
  const frameWith = (busy: Set<string>) => ({ contentDocument: { querySelector: (selector: string) => {
    assert.equal(selector, FRAME_SENDING);
    return busy.size ? {} : null;
  } } });
  assert.equal(frameSending(frameWith(new Set())), false, "Review, Confirm not pressed: closes");
  assert.equal(frameSending(frameWith(new Set(["cause-v2-donate-sending"]))), true, "Confirm pressed: stays open");
  assert.equal(frameSending(null), false);
  assert.equal(frameSending({ contentDocument: null }), false, "a frame still loading is not sending");
  assert.equal(frameSending({ get contentDocument(): null { throw new Error("cross-origin"); } }), false);

  // Cause: the Sending screen, which replaces Review (and its Confirm) for the whole send. Owner's QA, 16 Dec 2026
  // (23:49 WIB): the first rule named the busy Confirm, which is unmounted in the same render, so it never matched.
  assert.match(FRAME_SENDING, /(^|, )\[data-testid="cause-v2-donate-sending"\](,|$)/);
  // K2 (19 Dec 2026): one Donate tap prepares and confirms. Its button stays on screen, busy, from the tap until Sending
  // replaces it, so a confirm already on its way before Sending draws still keeps the popup open; so does a tip being sent.
  assert.match(FRAME_SENDING, /\[data-testid="cause-v2-confirm-donation"\]\[aria-busy="true"\]/);
  assert.match(FRAME_SENDING, /(^|, )\[data-tip-sending\](,|$)/);
  // Cause v5 sends the gift and its tip in one payment, with the same two states under its own ids.
  assert.match(FRAME_SENDING, /\[data-testid="cause-v5-donate-sending"\], \[data-testid="cause-v5-confirm-donation"\]\[aria-busy="true"\]/);
  const v5 = read("../components/cause-v5/DonateScreen.tsx");
  assert.match(v5, /if \(sending\) return <div [^>]*data-testid="cause-v5-donate-sending"/);
  assert.match(v5, /data-testid="cause-v5-confirm-donation" disabled=\{!canDonate\} aria-busy=\{busy \|\| undefined\}/);
  assert.match(FRAME_SENDING, /\[data-testid="vault-contribute-confirm"\]\[aria-busy="true"\]/);
  // Owner's QA, 16 Dec 2026 (22:42 WIB): the Vault's Confirm sits in PinnedBar's portal, outside its Review screen, so
  // the first rule ("[data-testid=vault-contribute-review] [aria-busy]") never matched and a contribution closed mid-send.
  // Each part names the button itself: no descendant step, so where a screen draws its Confirm never matters.
  for (const part of FRAME_SENDING.split(",")) assert.doesNotMatch(part.trim(), /\]\s+\[|\S\s+\S/, part);
  const cause = read("../components/screens/CauseV2DonationScreen.tsx");
  // Donate is busy from its own tap; once prepared, the screen is Sending until the send settles (finally).
  assert.match(cause, /actionLock\.current = true; setBusy\(true\); setRecoveryError\(""\);/);
  assert.match(cause, /setPreview\(prepared\); setSending\("sending"\);/);
  assert.match(cause, /aria-busy=\{busy \|\| undefined\} onClick=\{\(\) => void donate\(\)\}/);
  assert.match(cause, /const showSending = step === "amount" && !!sending && !!preview;/);
  assert.match(cause, /data-testid=\{`cause-v2-donate-\$\{showSending \? "sending" : step\}`\}/);
  assert.match(cause, /\} finally \{\n\s+window\.clearTimeout\(slowTimer\.current\); setSending\(""\);/);
  assert.match(cause, /const form = step === "amount" && !showSending && !usdcBlocked && !short;/);
  assert.match(cause, /\{frame && form && createPortal\(/, "Donate is unmounted while Sending shows");
  const vault = read("../components/screens/TransparencyScreen.tsx");
  assert.match(vault, /data-testid="vault-contribute-review"[\s\S]{0,2400}<PinnedBar>\s*<button [^>]*data-testid="vault-contribute-confirm" disabled=\{!canContribute\} aria-busy=\{pending \|\| undefined\} onClick=\{contribute\}>/);
  assert.match(read("../components/VaultParts.tsx"), /createPortal\(<div className=\{styles\.cta\} data-dock>\{children\}<\/div>, layer\)/, "PinnedBar draws in a portal");
  assert.match(vault, /const pending = transitionPending \|\| submission\.locked;/);
  // X, Esc (also from inside the frame) and a click outside go through the same rule in both popups.
  for (const file of ["../components/web/WebQuickDonate.tsx", "../components/web/WebContribute.tsx"]) {
    const popup = read(file);
    assert.match(popup, /const shutIfIdle = \(\) => \{ if \(!locked\(\)\) shut\(\); \};/, file);
    // One way out, which never waits for the dialog's `close` event: a page transition can swallow it (e2e/web-popup-leave.spec.ts).
    assert.match(popup, /const shut = \(\) => \{ dialog\.current\?\.close\(\); onClosed\(\); \};/, file);
    assert.equal(popup.match(/dialog\.current\?\.close\(\)/g)?.length, 1, file);
    assert.match(popup, /onClick=\{shutIfIdle\} disabled=\{sending\}>/, file);
    // Quick donate's frame outlives it (lib/ui/ready-frame.ts): Esc goes to the popup that has it now.
    if (file.includes("QuickDonate")) { assert.equal(popup.match(/forwardFrameEscape\(node, \(\) => shutRef\.current\(\)\)/g)?.length, 2); assert.match(popup, /useEffect\(\(\) => \{ shutRef\.current = shutIfIdle; \}\);/); }
    else assert.match(popup, /onLoad=\{\(\) => forwardFrameEscape\(frame\.current, shutIfIdle\)\}/, file);
  }
});

// Owner, 17 Dec 2026: "buka donasi itu ada jeda yg terlihat seperti website murahan". Quick donate and Contribute draw the form's shape until the frame shows the form itself, then crossfade.
test("a popup keeps the form's shape until its frame shows the form, then fades the frame in", () => {
  // `forms`: each form the frame holds, as whether it sits in a hidden holder.
  const frameWith = (form: boolean | boolean[], sheets: Array<object | null>) => ({ contentDocument: {
    querySelectorAll: (selector: string) => {
      if (selector === FRAME_READY) return (form === true ? [false] : form || []).map(held => ({ closest: (near: string) => { assert.equal(near, "[hidden]"); return held ? {} : null; } }));
      assert.equal(selector, 'link[rel="stylesheet"]'); return sheets.map(sheet => ({ sheet }));
    },
  } as unknown as Document });
  assert.equal(frameShowsForm(frameWith(false, [{}])), false, "a blank start or the route skeleton is not the form");
  assert.equal(frameShowsForm(frameWith([true], [{}])), false, "a form still streaming in React's hidden holder, behind the Loading screen, is not shown yet");
  assert.equal(frameShowsForm(frameWith([true, false], [{}])), true, "once React swaps it in, the form shows");
  assert.equal(frameShowsForm(frameWith(true, [{}, null])), false, "the form before its styles would fade in blank");
  assert.equal(frameShowsForm(frameWith(true, [{}, {}])), true, "the form, styled");
  assert.equal(frameShowsForm(null), false);
  assert.equal(frameShowsForm({ contentDocument: null }), false);
  assert.equal(frameShowsForm({ get contentDocument(): null { throw new Error("cross-origin"); } }), false, "the time limit shows it");
  assert.ok(FRAME_READY_LIMIT_MS >= 4000 && FRAME_READY_LIMIT_MS <= 10000, "an error page is never hidden for long");
  const look = read("../components/web/useFrameReady.ts");
  assert.match(look, /if \(frameShowsForm\(frame\.current\) \|\| Date\.now\(\) - opened >= FRAME_READY_LIMIT_MS\) setReady\(true\);/);
  assert.match(look, /return \(\) => window\.clearInterval\(look\);/);

  // Every state of both flows is the form, closed and archived included; the route skeletons (donate-loading,
  // vault-loading) are not.
  assert.equal(FRAME_READY, '[data-testid^="cause-v2-donate-"], [data-testid^="cause-v5-donate-"], [data-testid^="vault-contribute-"], [data-send-screen], [data-topup-screen], [data-withdraw-screen], [data-receive-screen="true"], [data-faucet-screen], [data-ramp-order], [data-testid="cause-unread"]');
  const cause = read("../components/screens/CauseV2DonationScreen.tsx");
  for (const state of ["closed", "archived"]) assert.match(cause, new RegExp(`data-testid="cause-v2-donate-${state}"`));
  assert.match(read("../components/screens/TransparencyScreen.tsx"), /<div className=\{parts\.flow\} data-testid="vault-contribute-amount">/);

  const skeleton = read("../components/web/WebFrameSkeleton.tsx");
  assert.match(skeleton, /role=\{ready \? undefined : "status"\} aria-busy=\{ready \? undefined : true\}/);
  for (const [file, css, kind, label] of [["WebQuickDonate", "WebHome", "donate", "Loading donation…"], ["WebContribute", "WebContribute", "contribute", "Loading contribution…"]]) {
    const popup = read(`../components/web/${file}.tsx`);
    assert.match(popup, /const ready = useFrameReady\(frame\);/, file);
    assert.ok(popup.includes(`data-ready={ready || undefined}>\n`) && popup.includes(`<WebFrameSkeleton kind="${kind}" label={webCopy(locale, "${label}")} ready={ready} />`), file);
    const look = read(`../components/web/${css}.module.css`);
    assert.match(look, /\.frameBox:not\(\[data-ready\]\) \.frame \{ visibility:hidden; opacity:0; \}/, css);
    assert.match(look, /\.frameBox\[data-ready\] \.frame \{ transition:opacity 140ms ease-out; \}/, css);
    assert.match(look, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.frameBox\[data-ready\] \.frame[^}]*\{ transition:none; \}/, css);
  }
  assert.match(read("../components/web/WebFrameSkeleton.module.css"), /@media \(prefers-reduced-motion: reduce\) \{ \.skeleton \{ transition:none; \} \}/);
});

// Owner, 25 Dec 2026: Send, Add money, Withdraw and Receive "should just be a popup, don't move to a page".
test("the money popup takes the four screens' own links, stays with their flow, and knows when money moved", () => {
  const here = "https://salapi.app/activity?tab=me";
  for (const [href, to] of [["/send", "/send"], ["/send?to=rina", "/send?to=rina"], ["https://salapi.app/topup?cur=php", "/topup?cur=php"], ["/withdraw", "/withdraw"], ["/receive#qr", "/receive"]]) assert.equal(moneyPopupPath(href, here), to, href);
  // Another flow's Add money comes back on its own page; an order, another site and the screen itself are not for the popup.
  for (const href of ["/topup?next=%2Fdonate%2Fv2-1", "/topup/order/1", "/sender", "/username?next=/receive", "https://example.com/send", "mailto:a@b.c", "javascript:void 0", "http://"]) assert.equal(moneyPopupPath(href, here), null, href);
  assert.equal(moneyPopupPath("/send?to=rina", "https://salapi.app/send"), null);
  for (const [path, step] of [["/send", "stay"], ["/topup/order/1", "stay"], ["/", "close"], ["/app", "close"], ["/activity", "leave"], ["/signin", "leave"], ["/sender", "leave"]]) assert.equal(moneyPopupStep(path), step, path);

  const frame = (found: Record<string, string | null>) => ({ contentDocument: { querySelector: (selector: string) => selector in found ? { getAttribute: () => found[selector] } : null } }) as never;
  assert.equal(frameMoneyMoved(frame({ '[data-wallet-receipt="success"]': null })), "receipt");
  for (const [stage, moved] of [["done", "done"], ["sending", "sending"], ["sent", "sent"], ["review", null], ["processing", null], ["loading", null], ["cancelled", null]]) assert.equal(frameMoneyMoved(frame({ "[data-ramp-order]": stage })), moved, String(stage));
  assert.equal(frameMoneyMoved(null), null);
  assert.equal(frameMoneyMoved({ get contentDocument(): never { throw new Error("cross-origin"); } }), null);

  assert.match(read("../components/WebView.tsx"), /\{web \? <WebMoneyPopupHost \/> : null\}/);
  const popup = read("../components/web/WebMoneyPopup.tsx");
  // Never inside a popup's own frame, never over a guest's way through sign-in.
  assert.match(popup, /if \(window\.parent !== window\) return;/);
  assert.match(popup, /if \(!to \|\| supabaseConfigured\(\) && !hasAuthCookie\(\)\) return;/);
  assert.match(popup, /onCancel=\{event => \{ if \(locked\(\)\) event\.preventDefault\(\); \}\}/);
});

// Owner, 16 Dec 2026 (21:35 WIB): the story bars were "terlalu samar ga keliatan". The web version's three sets (WebStory:
// Home hero, Quick donate, Causes cards; the cause page; the Vault hero) share one firmer look over a dark scrim.
test("the web story bars are firm and alike: 4 px, a 60% white track, a dark hairline, a scrim behind them", () => {
  const look = /height: ?4px; [^}]*background: ?rgb\(255 255 255 \/ \.6\); box-shadow: ?0 0 0 1px rgb\(14 18 27 \/ \.18\), 0 1px 3px rgb\(14 18 27 \/ \.4\);/;
  const scrim = /::before \{ content: ?""; position: ?absolute; z-index: ?-1; inset: ?-\d+px -\d+px auto; height: ?\d+px; background: ?linear-gradient\(rgb\(14 18 27 \/ \.34\), rgb\(14 18 27 \/ 0\)\); \}/;
  const story = read("../components/web/WebStory.module.css");
  assert.match(story, new RegExp("\\.bars > span \\{[^}]*" + look.source));
  assert.match(story, new RegExp("\\.bars" + scrim.source));
  assert.doesNotMatch(story, /rgb\(255 255 255 \/ \.35\)/);
  const cause = read("../components/cause/CauseSource.module.css");
  const web = ":global\\(html\\[data-view=\"web\"\\]\\) \\.screen\\[data-web-cause\\] \\.storyBars";
  assert.match(cause, new RegExp(web + " > span \\{ " + look.source));
  assert.match(cause, new RegExp(web + scrim.source));
  // The phone keeps the source's bars.
  assert.match(cause, /^\.storyBars > span \{ flex: 1; height: 3px; overflow: hidden; border-radius: 2px; background: rgb\(255 255 255 \/ 0\.35\); \}$/m);
  const vault = read("../components/web/WebVault.module.css");
  assert.match(vault, new RegExp("\\.bars > span \\{[^}]*" + look.source));
  assert.match(vault, /\.shade \{ position: absolute; inset: 0; background: linear-gradient\(180deg, #00000080 0%/, "the Vault photo's own top scrim");
  for (const css of [story, cause, vault]) assert.match(css, /prefers-reduced-motion: reduce/);
});

// Owner's QA, 16 Dec 2026: Esc did nothing once focus was inside the frame (after typing an amount): the keydown stays in
// the frame's document. It is passed up, after any sheet open inside the frame has taken its own Esc.
test("Esc inside a popup's frame closes the popup, unless a sheet in the frame is open", () => {
  const frame = (sheetOpen = false) => {
    let onKey: ((event: { key: string; defaultPrevented: boolean }) => void) | null = null;
    const doc = { addEventListener: (type: string, fn: typeof onKey) => { assert.equal(type, "keydown"); onKey = fn; },
      querySelector: (selector: string) => { assert.equal(selector, 'dialog[open], [aria-modal="true"]'); return sheetOpen ? {} : null; } };
    return { frame: { contentDocument: doc as never }, press: (key: string, defaultPrevented = false) => onKey?.({ key, defaultPrevented }) };
  };
  let closes = 0;
  const idle = frame();
  forwardFrameEscape(idle.frame, () => { closes += 1; });
  idle.press("Enter"); assert.equal(closes, 0);
  idle.press("Escape"); assert.equal(closes, 1);
  idle.press("Escape", true); assert.equal(closes, 1, "an Esc the frame used itself");
  const sheet = frame(true);
  forwardFrameEscape(sheet.frame, () => { closes += 1; });
  sheet.press("Escape"); assert.equal(closes, 1, "the frame's own sheet takes it");
  forwardFrameEscape(null, () => { closes += 1; });
  forwardFrameEscape({ get contentDocument(): null { throw new Error("cross-origin"); } }, () => { closes += 1; });
  assert.equal(closes, 1);
});

// Owner pick, 23 Dec 2026 (canvas 89sDHKzHYaJCg5EbU2T8JV, option 1): no Vault card and no Phone version on the web Home;
// every cause has one place; the disaster in the news is a public, running cause with its dated source.
test("web Home: every cause once, the news card only for a running illustrated disaster, no Vault", async () => {
  const { webHomeCauses } = appRequire()<typeof import("../components/web/WebHome.tsx")>("@/components/web/WebHome");
  const now = "1800000000";
  const make = (id: string, extra: Partial<HomeCause> = {}): HomeCause => ({ id, title: `Cause ${id}`, category: "Community", coverSrc: `/${id}.jpg`, morePhotos: [],
    organizer: null, createdAt: "1790000000", fundingDeadline: "1900000000", goal: "1000000000", total: extra.netTotal ?? String(id.length * 1_000_000), netTotal: String(id.length * 1_000_000), recentDonorCount: 0, ...extra }) as HomeCause;
  const haze = DISASTER_SHOWCASES.find(item => item.routeId === "v4-2")!;
  const places = (result: ReturnType<typeof webHomeCauses>) => {
    const listed = [result.lead, result.news, ...result.week, ...result.more].filter(cause => cause !== null).map(cause => cause.id);
    assert.equal(new Set(listed).size, listed.length, "a cause has one place");
    for (const tab of result.tabs) for (const cause of tab.causes)
      assert.ok(cause.id === result.lead?.id || !listed.includes(cause.id), `${cause.id} is in the hero and in a list`);
    return listed;
  };
  const many = Array.from({ length: 11 }, (_, index) => make(`v3-${index + 10}`, { netTotal: String((index + 1) * 60_000_000) }));
  const full = webHomeCauses([...many, make("v4-2", { coverSrc: haze.photos[0].src })], now);
  assert.equal(places(full).length, 8);
  assert.equal(full.news?.id, "v4-2");
  assert.ok(full.tabs.length > 0 && full.tabs.every(tab => tab.causes.length > 0), "no empty tab");
  // Another cause under the same id (another network's catalog) has its own cover: never the illustrated disaster.
  assert.equal(webHomeCauses([...many, make("v4-2")], now).news, null);
  // A short window, or an organizer's own causes over the week: two rows, and the third cause goes to another place.
  const short = webHomeCauses([...many, make("v4-2", { coverSrc: haze.photos[0].src })], now, 2);
  assert.equal(places(short).length, 7);
  assert.equal(short.week.length, 2);
  // A few causes: the lead first, then the week; no row with a gap in it, and nothing said twice.
  for (let count = 0; count <= 7; count++) {
    const few = webHomeCauses(many.slice(0, count), now);
    places(few);
    assert.equal(few.lead === null, count === 0);
    assert.equal(few.week.length, Math.min(3, Math.max(0, count - 1)));
    assert.equal(few.more.length, count >= 7 ? 3 : 0);
  }
  const home = read("../components/web/WebHome.tsx");
  assert.match(home, /<IllustrationChip copy=\{disasterVaultCopy\(locale\)\} /);
  // The logo is only the source's attribution: beside the outlet's name, and a link to the article (Orchestrator, 17 Dec).
  assert.match(home, /<a className=\{styles\.newsSource\} href=\{source\.url\} target="_blank" rel="noopener noreferrer">\n\s+<NewsMark news=\{source\} size=\{20\} \/><b>\{source\.outlet\}<\/b>/);
  assert.doesNotMatch(home, /Vault(?:Piggy|Go)|"\/vault|version=phone|Phone version|v5-|Breaking|just now/);
  assert.match(read("../components/vault/DisasterShowcase.tsx"), /if \(news\.logo\) return <img className=\{styles\.markLogo\} src=\{news\.logo\}/);
});

// Owner, 23 Dec 2026: from the landing page the web Home settles into place once, within 0.9 s, transform and opacity
// only, never under reduced motion, a direct visit, a reload or a tab.
test("web Home: the entrance plays only for a page load that follows the landing's own link", () => {
  const run = (path: string, referrer: string, type = "navigate") => {
    const attributes = new Map<string, string>();
    runInNewContext(WEB_ENTER_BOOT_SCRIPT, { URL, location: { pathname: path, origin: "https://salapi.app" }, setTimeout() {},
      performance: { getEntriesByType: () => [{ type }] },
      document: { referrer, documentElement: { setAttribute: (name: string, value: string) => attributes.set(name, value), removeAttribute() {} } } });
    return attributes.get("data-enter") ?? null;
  };
  assert.equal(run("/app", "https://salapi.app/"), "landing");
  assert.equal(run("/app", "https://salapi.app/landing"), "landing");
  assert.equal(run("/app", ""), null, "a direct visit");
  assert.equal(run("/app", "https://salapi.app/causes"), null, "another page of the app");
  assert.equal(run("/app", "https://example.com/"), null, "another site");
  assert.equal(run("/causes", "https://salapi.app/"), null, "another screen");
  for (const type of ["reload", "back_forward"]) assert.equal(run("/app", "https://salapi.app/", type), null, type);
  const css = read("../components/screens/PrototypeHomeScreen.module.css");
  const enter = css.slice(css.indexOf("@media (min-width:1024px) and (pointer:fine) and (prefers-reduced-motion:no-preference)"));
  for (const [, ms, delay] of enter.matchAll(/animation:enter-[a-z]+ (\d+)ms [^;]*? (\d+)ms backwards/g)) assert.ok(Number(ms) + Number(delay) <= 900, `${ms} + ${delay}`);
  for (const [, body] of enter.matchAll(/@keyframes enter-[a-z]+ \{ from \{([^}]*)\}/g)) assert.match(body, /^(?: (?:opacity|transform):[^;]+;)+ $/);
  assert.match(read("../app/layout.tsx"), /\{webView && <script nonce=\{nonce\}[^>]*__html: WEB_ENTER_BOOT_SCRIPT \}\} \/>\}/);
});

// Owner, 17 Dec 2026: the web Home has a way back to the landing beside the logo and a Light/Dark switch beside the bell,
// both only in the computer layout. The switch keeps the choice You › Appearance keeps, so the two stay in step and the
// server renders a reload in that theme (the theme cookie), with no flash.
test("web Home: Back to the landing and a Light/Dark switch, web layout only", () => {
  const screen = read("../components/screens/PrototypeHomeScreen.tsx");
  const header = screen.slice(screen.indexOf("<header className={styles.greeting}>"), screen.indexOf("</header>"));
  assert.match(header, /\{web && <a href="\/landing" className=\{`\$\{styles\.webBack\} \$\{styles\.webOnly\}`\} aria-label=\{copy\("Back to Salapi’s home page"\)\}>/);
  assert.ok(header.indexOf('href="/landing"') < header.indexOf("styles.mark"), "Back comes before the Salapi mark");
  assert.ok(header.indexOf("<WebThemeToggle") < header.indexOf('href="/notifications"'), "the switch sits right before the bell");
  assert.match(screen, /const \{ theme \} = useThemeChoice\(\);\n {2}const dark = theme === "dark";/);
  assert.match(screen, /aria-label=\{label\} aria-pressed=\{dark\}\n {4}onClick=\{\(\) => setThemeChoice\(dark \? "light" : "dark"\)\}>/);
  const css = read("../components/screens/PrototypeHomeScreen.module.css");
  assert.match(css, /\n\.webOnly \{ display:none; \}/);
  assert.match(css, /:global\(html\[data-view="web"\]\) \.liveHome:has\(\[data-web-wide\]\) > \.greeting > \.webOnly \{ display:grid; \}/);
});
// Owner, 17 Dec 2026 ("home, activity, dan you itu ... belum ada motion dari react-bits jadi ga kerasa konsisten, dan untuk di
// donate motion nya ketika scroll kebawah itu harus smooth mengikuti"): one motion for every web page, as Donate's cards.
test("web pages bring their blocks in as Donate's cards do: as a moved-to page draws them, further down with the scroll", () => {
  const globals = read("../app/globals.css");
  const enter = 'html[data-view="web"] .sl-route[data-enter]';
  // As a page moved to draws them (what comes after the loading frame too), 70 ms apart up to the sixth; the header stays.
  assert.ok(globals.includes(`${enter} .sl-stagger > :not(.sl-stagger, header){animation:sl-reveal 800ms cubic-bezier(.16,1,.3,1) backwards}`));
  assert.ok(globals.includes(`${enter} [data-reveal]{animation:sl-reveal 800ms cubic-bezier(.16,1,.3,1) backwards}`));
  for (const [nth, delay] of [[2, 70], [3, 140], [4, 210], [5, 280], ["n+6", 350]]) assert.ok(globals.includes(`${enter} :is(.sl-stagger > *, [data-reveal]):nth-child(${nth}){animation-delay:${delay}ms,0s}`));
  assert.ok(globals.includes(`${enter} :is(.sl-stagger > *, [data-reveal], [data-rise]):has([aria-modal="true"]),${enter} header[data-rise]{animation:none}`));
  // Further down: tied to the scroll and settled 160 px in, only where scroll timelines exist; a moved-to page keeps both.
  const scroll = globals.slice(globals.indexOf("@supports (animation-timeline:view()) {"), globals.indexOf("} }", globals.indexOf("@supports (animation-timeline:view()) {")));
  assert.match(scroll, /@media \(min-width:1024px\) and \(pointer:fine\)/);
  assert.ok(scroll.includes('html[data-view="web"] [data-reveal]{animation:sl-reveal cubic-bezier(.16,1,.3,1) backwards;animation-timeline:view(0px);animation-range:entry 0px entry 160px}'));
  assert.ok(scroll.includes(`${enter} [data-reveal]{animation:sl-reveal 800ms cubic-bezier(.16,1,.3,1) backwards,sl-reveal cubic-bezier(.16,1,.3,1) backwards;animation-timeline:auto,view(0px);animation-range:normal,entry 0px entry 160px}`));
  // AnimatedContent for a card, AnimatedList for a row; transform, opacity and blur only, never a fill that outlives it.
  const frames = globals.match(/@keyframes sl-reveal\{from\{([^}]+)\}\}/)?.[1];
  assert.equal(frames, "opacity:0;translate:0 var(--reveal-y,28px);scale:var(--reveal-scale,1);filter:blur(var(--reveal-blur,8px))");
  assert.ok(globals.includes('html[data-view="web"] [data-reveal="row"]{--reveal-y:12px;--reveal-scale:.97;--reveal-blur:0px}'));
  assert.doesNotMatch(globals.slice(globals.indexOf("/* Owner, 17 Dec 2026 (\"home, activity"), globals.indexOf("@keyframes sl-reveal")), /forwards|\bboth\b|will-change/);
  // The rows that take part: Activity's table and History; RouteMotion lets a web rise's mark go at its end.
  const activity = read("../components/screens/ActivityScreen.tsx");
  assert.match(activity, /const row = <li key=\{receipt\.id\} data-activity-purpose=\{context\?\.type \?\? "transfer"\} data-reveal="row">/);
  assert.match(activity, /<li key=\{`day:\$\{at\.toDateString\(\)\}`\} className=\{styles\.webDay\} data-reveal="row">/);
  assert.match(read("../components/web/WebActivity.tsx"), /\{items\.map\(item => <li key=\{item\.id\} data-reveal="row">/);
  assert.match(read("../components/RouteMotion.tsx"), /event\.animationName !== "sl-rise-in" && event\.animationName !== "sl-reveal"/);
  // Donate: with scroll timelines nothing waits on the observer.
  const causesCss = read("../components/web/WebCauses.module.css");
  assert.match(causesCss, /@supports \(animation-timeline: view\(\)\) \{\s*@media \(min-width: 1024px\) and \(pointer: fine\) \{\s*\.page \[data-reveal\] \{ opacity: 1; translate: none; filter: none;/);
});

// Owner's Donate, 17 Dec 2026: on Production "Loading Testnet causes…" stood alone for 1.1 to 1.4 s, then the numbers
// panel, the rail and the cards came and pushed the columns 135 px down. While the catalog loads the page keeps its shape.
test("web Donate keeps its shape while the causes load: numbers, rail and Highlights shimmer in place", () => {
  const causes = read("../components/web/WebCauses.tsx");
  const causesCss = read("../components/web/WebCauses.module.css");
  // The catalog, and a signed-in donor's For you picks (scripts/donate-catalog.test.mts webCausesWaiting).
  assert.match(causes, /const waiting = webCausesWaiting\(\{ loading, causes: causes\.length, error, forYou, waitedOut: forYouWaitedOut \}\);/);
  assert.match(causes, /waiting \? <div className=\{styles\.waiting\} role="status" data-testid="web-causes-loading">\s*<span className="sr-only">\{causesCopy\(locale, "Loading Testnet causes…"\)\}<\/span>/);
  assert.match(causes, /\{waiting \? <section className=\{styles\.stats\} aria-hidden="true">/);
  assert.match(causes, /\{waiting \? <div className=\{styles\.rail\} aria-hidden="true">.*Array\.from\(\{ length: 11 \}/s);
  // The panel's own blue under the shimmer, and the global .sl-skel shimmer (reduced motion stops it there).
  assert.match(causesCss, /\.statSkel \{ --sl-skel: rgb\(255 255 255 \/ \.12\); --sl-skel-shine: rgb\(255 255 255 \/ \.26\);/);
  assert.equal((causes.match(/ sl-skel`\}/g) ?? []).length, 5, "the loading shape's four, and a landing figure still on its way");
  // A landing figure that comes after the causes fills its shimmering cell instead of sliding the others.
  assert.match(causes, /value === undefined \? <i className=\{`\$\{styles\.statSkel\} sl-skel`\} aria-hidden="true" \/>/);
});

// Header option A (owner, 17 Dec 2026: "A dan si salapi dan logo nya juga sama besar nya"): every web page shares one
// column (1296 px at most, a 32-72 px gutter) and one title, 48 px in a 56 px row 24 px from the top; Home's "Salapi" is
// that size and its mark as tall; Back hangs in the gutter once it has room. The phone layout keeps its own header.
test("web header option A: one column and one 48 px title on Home, Donate, Activity, You and the Vault", () => {
  assert.match(read("../app/globals.css"), /\n  html\[data-view="web"\] \{ --web-col:min\(1296px, 100% - 2 \* clamp\(32px, 4vw, 72px\)\); \}\n\}/);
  const home = read("../components/screens/PrototypeHomeScreen.module.css");
  assert.match(home, /\.liveHome:has\(\[data-web-wide\]\) \{\n\s+zoom:1; display:grid; width:var\(--web-col\); height:auto; min-height:0; margin:0 auto; padding:24px 0 0;/);
  assert.match(home, /> \.greeting \{ position:relative; grid-area:head; gap:14px; height:56px; min-height:0; margin:0 0 24px; \}/);
  assert.match(home, /> \.greeting > \.mark \{ width:48px; height:48px;/);
  assert.match(home, /> \.greeting > \.wordmark \{ font-size:48px; font-weight:500; line-height:56px;/);
  assert.match(home, /@media \(min-width:1416px\) and \(pointer:fine\) \{\n {2}:global\(html\[data-view="web"\]\) \.liveHome:has\(\[data-web-wide\]\) > \.greeting > \.webBack \{ position:absolute; top:8px; left:-52px; \}/);
  // The phone keeps its 28 px mark and 22 px wordmark.
  assert.match(home, /^\.mark \{ display:grid; flex:none; width:28px; height:28px;/m);
  assert.match(home, /^\.wordmark \{[^}]*font-size:22px;/m);
  const causes = read("../components/web/WebCauses.module.css");
  assert.match(causes, /^\.head \{[^}]*height: 56px; margin-bottom: 24px; \}/m);
  assert.doesNotMatch(causes, /calc\(100% - 64px\)/);
  const activity = read("../components/screens/ActivityRevamp.module.css");
  assert.match(activity, /\.screen\[data-web-activity\] \{[^}]*row-gap: 24px; width: var\(--web-col\); height: 100dvh; margin: 0 auto; padding: 24px 0 20px;/);
  assert.match(activity, /\.screen\[data-web-activity\] > \.header \{[^}]*height: 56px; padding: 0;/);
  assert.match(activity, /\.screen\[data-web-activity\] > \.header h1 \{ font-size: 48px; font-weight: 500; line-height: 56px;/);
  const you = read("../components/screens/SettingsRevamp.module.css");
  assert.match(you, /\.screen\[data-web-you\] \{[^}]*width: var\(--web-col\); margin: 0 auto; padding: 24px 0 0; \}/);
  assert.match(you, /\.screen\[data-web-you\] > header \{ height: 56px; margin: 0 0 24px; \}/);
  assert.match(you, /\.screen\[data-web-you\] > header h1 \{ font-size: 48px; font-weight: 500; line-height: 56px;/);
  const vault = read("../components/web/WebVault.module.css");
  assert.match(vault, /width: var\(--web-col\); margin: 0 auto; padding: 24px 0 0;/);
  assert.match(vault, /^\.title \{ position: relative;[^}]*height: 56px; margin: 0 0 24px; \}/m);
  assert.match(vault, /^\.title h1 \{ margin: 0; font-size: 48px; font-weight: 500; line-height: 56px;/m);
  assert.match(vault, /@media \(min-width: 1416px\) \{ \.title > \.back \{ position: absolute; top: 8px; left: -52px; \} \}/);
});

test("Sign in in the web version on a computer is the welcome itself; the email form there is a card on its stage", () => {
  const screen = readFileSync(new URL("../components/screens/SignInScreen.tsx", import.meta.url), "utf8");
  const stage = readFileSync(new URL("../components/web/WebSignInStage.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/screens/SignInPreview.module.css", import.meta.url), "utf8");
  assert.match(screen, /const web = useWebLayoutShown\(\);/);
  // Ariq, 23 Dec 2026: Welcome A v2, the same component, also on the admin host since 26 Dec. The email form and a build without sign-in keep the card.
  assert.match(screen, /if \(web && !emailMode && \(configured \|\| googleHarness\)\) return <WebSignIn first=\{catalog\} atSignIn=\{\{/);
  const web = readFileSync(new URL("../components/web/WebSignIn.tsx", import.meta.url), "utf8");
  assert.match(web, /return <Welcome catalog=\{catalog\} atSignIn=\{atSignIn\} \/>;/);
  // Read by the server once; the browser asks again only without it, or after a gift.
  assert.match(web, /if \(had && !giftAt\) return;/);
  assert.match(readFileSync(new URL("../app/signin/page.tsx", import.meta.url), "utf8"), /catalog=\{web \? catalog : null\}/, "a phone is not sent the catalog");
  // Neither the welcome nor the stage is in the phone's download.
  for (const part of ["WebSignIn", "WebSignInStage"]) {
    assert.ok(screen.includes(`const ${part} = dynamic(() => orReload(import("@/components/web/${part}")));`), part);
    assert.ok(!screen.includes(`from "@/components/web/${part}"`), part);
  }
  assert.doesNotMatch(screen, /from "@\/components\/welcome\//);
  assert.match(screen, /return web \? <div className=\{styles\.web\} data-web-wide="" data-one-page="" data-testid="signin-web">\s*<WebSignInStage \/>\s*<div className=\{styles\.webCard\}>\{screen\}<\/div>\s*<\/div> : screen;/);
  // Only the live catalog's own cause (the welcome's first), never a made-up one; its place is kept so the card never moves.
  assert.match(stage, /welcomeCauses\(catalog\)\[0\]/);
  assert.match(stage, /<figure className=\{styles\.cause\} data-shown=/);
  // The card's frame is drawn only on a computer.
  assert.match(css, /@media \(min-width:1024px\) and \(pointer:fine\) \{\s*\.web \{/);
});

// Owner, 20 Dec 2026 ("kalau yg tampilan dekstop ya harus di adjust juga jangan seperti tampilan hp!"): the settings pages,
// Learn and the legal pages have a web layout; each draws it before its phone screen, which the rule hides behind it.
test("web Settings, Learn and the legal pages draw their web layout first and hide the phone screen behind it", () => {
  const rule = /html\[data-view="web"\] :is\(([^)]*)\) ~ \* \{ display:none; \}/.exec(read("../app/globals.css"))?.[1] ?? "";
  for (const name of ["settings", "learn", "legal"]) assert.ok(rule.includes(`[data-web-${name}]`), name);
  assert.match(read("../components/web/WebSettings.tsx"), /data-web-only data-web-wide data-web-settings>/);
  assert.match(read("../components/web/WebReader.tsx"), /data-web-only data-web-wide \{\.\.\.\{ \[`data-web-\$\{name\}`\]: "" \}\}>/);
  const screens: [string, string][] = [["CurrencyPickerScreen", 'WebSettings current="currency"'], ["LanguagePickerScreen", 'WebSettings current="language"'],
    ["AppearancePickerScreen", 'WebSettings current="appearance"'], ["SecurityScreen", 'WebSettings current="security"'], ["AccountDetailsScreen", 'WebSettings current="account"'],
    ["LimitsScreen", 'WebSettings current="limits"'], ["DeleteAccountScreen", 'WebSettings current="delete"'],
    ["PrototypeReferralsScreen", 'WebSettings current="invite"'], ["PrototypeLearnScreen", 'WebReader name="learn"'], ["LegalScreen", 'WebReader name="legal"']];
  for (const [file, web] of screens) {
    const source = read(`../components/screens/${file}.tsx`);
    assert.match(source, /const webView = useWebView\(\);/, file);
    assert.match(source, new RegExp(`if \\(!webView\\) return phone;[\\s\\S]*?return <><${web}[\\s\\S]*\\{phone\\}</>;\\n\\}`), file);
  }
  // A picker keeps its radio group and applies on tap, as the phone rows do.
  assert.match(read("../components/web/WebSettings.tsx"), /role="radiogroup" aria-label=\{label\}>[\s\S]*role="radio" aria-checked=\{option\.active\}[^>]*onClick=\{option\.onPick\}/);
});

// Owner, 20 Dec 2026 ("jangan seperti tampilan hp"): Notifications and Saved causes have their own web layout
// and hide their phone screen behind it, only in the web view.
test("web Notifications and Saved causes hide the phone screen behind them, only in the web view", () => {
  const css = read("../app/globals.css");
  for (const name of ["notifications", "saved"])
    assert.match(css, new RegExp(`html\\[data-view="web"\\] :is\\([^)]*\\[data-web-${name}\\][^)]*\\) ~ \\* \\{ display:none; \\}`), name);
  assert.match(read("../components/screens/NotificationsScreen.tsx"), /data-web-only data-web-wide data-web-notifications/);
  assert.match(read("../components/web/WebSavedCauses.tsx"), /data-web-only data-web-wide data-web-saved/);
  // Saved's web cards come only on the /saved page.
  assert.match(read("../components/screens/PrototypeCausesScreen.tsx"), /return web && initialSavedOnly \? <>/);
});

// Owner's canvas, 24 Dec 2026: the blue card slid under the menu while the page scrolled (20 px from the top; the menu ends at 60).
test("the profile card that stays in view on a computer stops below the menu, on You and on an organizer's page", () => {
  for (const file of ["SettingsRevamp", "OrganizerProfileScreen"]) {
    const tops = [...read(`../components/screens/${file}.module.css`).matchAll(/position: ?sticky; top: ?(\d+)px/g)].map(match => Number(match[1]));
    assert.ok(tops.length > 0 && tops.every(top => top >= 76), `${file}: ${tops}`);
  }
});

test("web Docs hides the phone Docs behind it, only in the web view", () => {
  assert.match(read("../app/globals.css"), /html\[data-view="web"\] :is\([^)]*\[data-web-docs\][^)]*\) ~ \* \{ display:none; \}/);
  assert.match(read("../components/screens/DocsScreen.tsx"), /data-web-only data-web-wide data-web-docs/);
});

// Owner, 20 Dec 2026 ("currency kalau bisa pake bendera nya"): each web currency card shows its country's flag.
test("web Currency cards show each currency's flag, served from public/flags", () => {
  const src = read("../components/screens/CurrencyPickerScreen.tsx");
  assert.match(src, /const FLAG: Record<Locale, string> = \{ en: "us", tl: "ph", id: "id", vi: "vn" \};/);
  assert.match(src, /<img className=\{web\.flag\} src=\{`\/flags\/\$\{FLAG\[code\]\}\.svg`\} alt=""/);
  for (const flag of ["us", "ph", "id", "vn"]) assert.match(read(`../public/flags/${flag}.svg`), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 60 40">/, flag);
});

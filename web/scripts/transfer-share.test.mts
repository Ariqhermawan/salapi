import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SHARE_SITE, TRANSFER_POSTER_NETWORK, transferPosterDate, transferShareInitials, transferShareLink, transferShareName,
  transferShareText, transferShareWords,
} from "../lib/transfer-share.ts";
import { LOCALES } from "../lib/i18n/config.ts";

// The shared transfer receipt: the poster's words, the message and the link. Nothing here reads a wallet, a
// session or the network; the poster is drawn on a recording stand-in for the browser canvas.
const address = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND";
const hash = "c".repeat(64);
const leaks = new RegExp(`${address}|[GC][A-Z2-7]{55}|[a-f0-9]{64}|stellar\\.expert|/tx/|/activity/|/send/success`, "i");
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the link is the sender's own invite link when they have a code, and the app's address otherwise", () => {
  assert.equal(SHARE_SITE, "https://salapi.app");
  assert.equal(transferShareLink("C0FFEE42"), "https://salapi.app/r/C0FFEE42");
  assert.equal(transferShareLink(" c0ff ee42 "), "https://salapi.app/r/C0FFEE42");
  for (const missing of [null, undefined, "", "C0FFEE4", "C0FFEE421", "ZZZZZZZZ", 42, {}, address, hash, "../../tx"])
    assert.equal(transferShareLink(missing), "https://salapi.app", String(missing));
  // Never a receipt page, an address or a hash, whatever the code says.
  for (const code of ["C0FFEE42", null, address, hash]) assert.doesNotMatch(transferShareLink(code), leaks);
});

test("only a registered @username is a name; an address, a shortened one or a label leaves the sentence unnamed", () => {
  assert.equal(transferShareName("@imam"), "@imam");
  assert.equal(transferShareName("maria_s"), "@maria_s");
  for (const other of [address, "gcgz…isznd", "GCGZ…SZND", "Your wallet", "Stellar wallet · gcgz…sznd", "@ab", "@Imam", "", null, undefined])
    assert.equal(transferShareName(other), null, String(other));
  assert.equal(transferShareInitials("@imam"), "IM");
  assert.equal(transferShareInitials("@maria_santos"), "MS");
});

test("the poster headline and the shared message say who sent what, in every language", () => {
  const sent = transferShareWords("en", { direction: "sent", amount: "$10.00", name: "@imam" });
  assert.deepEqual(sent, { headline: "You sent $10.00 to @imam", message: "You sent $10.00 to @imam on Salapi", name: "@imam", initials: "IM" });
  const received = transferShareWords("en", { direction: "received", amount: "$10.00", name: "@x_y" });
  assert.equal(received.headline, "@x_y sent you $10.00");
  assert.equal(received.message, "@x_y sent you $10.00 on Salapi");
  assert.equal(transferShareText(sent.message, transferShareLink("C0FFEE42")), "You sent $10.00 to @imam on Salapi\nhttps://salapi.app/r/C0FFEE42");

  const expected = {
    tl: ["Nagpadala ka ng $10.00 kay @imam sa Salapi", "Pinadalhan ka ni @imam ng $10.00 sa Salapi", "Nagpadala ka ng $10.00 kay @imam"],
    id: ["Kamu mengirim $10.00 ke @imam di Salapi", "@imam mengirimimu $10.00 di Salapi", "Kamu mengirim $10.00 ke @imam"],
    vi: ["Bạn đã gửi $10.00 cho @imam trên Salapi", "@imam đã gửi bạn $10.00 trên Salapi", "Bạn đã gửi $10.00 cho @imam"],
  } as const;
  for (const locale of ["tl", "id", "vi"] as const) {
    const out = transferShareWords(locale, { direction: "sent", amount: "$10.00", name: "@imam" });
    const back = transferShareWords(locale, { direction: "received", amount: "$10.00", name: "@imam" });
    assert.deepEqual([out.message, back.message, out.headline], expected[locale], locale);
  }
  // Every language has every sentence, with the amount and the name filled and no placeholder left.
  for (const locale of LOCALES) for (const direction of ["sent", "received"] as const) for (const name of ["@imam", null]) {
    const words = transferShareWords(locale, { direction, amount: "$10.00", name });
    for (const line of [words.headline, words.message]) {
      assert.match(line, /\$10\.00/);
      assert.doesNotMatch(line, /[{}]/);
      if (name) assert.match(line, /@imam/);
    }
    assert.match(words.message, /Salapi/);
  }
});

test("no wallet address or hash reaches the words, even when the receipt only knows the address", () => {
  for (const direction of ["sent", "received"] as const) {
    const words = transferShareWords("en", { direction, amount: "≈ $10.00", name: address });
    assert.equal(words.name, null);
    assert.equal(words.initials, "");
    assert.equal(words.headline, direction === "sent" ? "You sent ≈ $10.00" : "You received ≈ $10.00");
    assert.equal(words.message, direction === "sent" ? "You sent ≈ $10.00 on Salapi" : "You received ≈ $10.00 on Salapi");
    assert.doesNotMatch(transferShareText(words.message, transferShareLink(null)), leaks);
  }
});

test("the date line follows the reader's language and an unreadable time draws no date", () => {
  assert.equal(transferPosterDate("2026-12-04T09:41:00Z", "en"), "Dec 4, 2026");
  assert.match(transferPosterDate("2026-12-04T09:41:00Z", "id"), /4 Des 2026/);
  assert.match(transferPosterDate(Date.UTC(2026, 11, 4, 9), "vi"), /2026/);
  assert.equal(transferPosterDate("not a date", "en"), "");
  assert.equal(TRANSFER_POSTER_NETWORK, "Stellar Testnet");
});

/** The written texts with the headline's wrapped lines (after the first `lead` texts, before the last `tail`) joined. */
function lines(texts: string[], lead: number, tail = 2) {
  return [...texts.slice(0, lead), texts.slice(lead, texts.length - tail).join(" "), ...texts.slice(texts.length - tail)];
}

// A stand-in for the browser canvas that records what is written and drawn.
type Drawn = { texts: string[]; images: string[]; paths: string[]; size: [number, number]; /** The last image's width and height. */ box: number[] };
function browser(options: { photo?: "ok" | "blocked" } = {}) {
  const drawn: Drawn = { texts: [], images: [], paths: [], size: [0, 0], box: [] };
  const context = {
    font: "16px sans-serif", fillStyle: "", textAlign: "left", textBaseline: "top", globalAlpha: 1,
    shadowColor: "", shadowBlur: 0, shadowOffsetY: 0,
    measureText(text: string) { const size = Number(/(\d+)px/.exec(this.font)?.[1] ?? 16); return { width: text.length * size * 0.55 }; },
    fillText(text: string) { drawn.texts.push(text); },
    drawImage(image: { src: string }, ...at: number[]) { drawn.images.push(image.src); drawn.box = at.slice(-2); },
    createLinearGradient: () => ({ addColorStop() {} }),
    scale() {}, save() {}, restore() {}, beginPath() {}, roundRect() {}, arc() {}, clip() {}, fillRect() {}, rect() {}, translate() {},
    fill(path?: { d: string }) { if (path) drawn.paths.push(path.d); },
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, stroke() {},
  };
  const canvas = {
    width: 0, height: 0,
    getContext: () => context,
    toBlob(done: (blob: Blob) => void) { drawn.size = [canvas.width, canvas.height]; done(new Blob(["poster"], { type: "image/png" })); },
  };
  class FakeImage {
    width = 720; height = 720; crossOrigin = ""; onload?: () => void; onerror?: () => void; #src = "";
    get src() { return this.#src; }
    set src(value: string) {
      this.#src = value;
      const blocked = value.startsWith("https://photos.example") && options.photo !== "ok";
      queueMicrotask(() => blocked ? this.onerror?.() : this.onload?.());
    }
  }
  Object.assign(globalThis, {
    document: { fonts: { ready: Promise.resolve() }, createElement: () => canvas },
    window: { location: { href: "https://salapi.app/send", origin: "https://salapi.app" } },
    Image: FakeImage, Path2D: class { d: string; constructor(d: string) { this.d = d; } },
  });
  return drawn;
}

test("the story poster draws the brand, the doodle, the avatar, the headline, the date and the Testnet note, and nothing else", async () => {
  const { drawTransferPoster } = await import("../lib/transfer-poster.ts");
  const words = transferShareWords("en", { direction: "sent", amount: "$10.00", name: "@imam" });
  const drawn = browser();
  const blob = await drawTransferPoster({ headline: words.headline, date: "Dec 4, 2026", network: TRANSFER_POSTER_NETWORK, initials: words.initials, layout: "story" });
  assert.ok(blob);
  assert.deepEqual(drawn.size, [1080, 1920]);
  assert.deepEqual(lines(drawn.texts, 2), ["Salapi", "IM", "You sent $10.00 to @imam", "Dec 4, 2026", "Stellar Testnet"]);
  assert.deepEqual(drawn.images, ["/illustrations/home-card-pattern.png", "/salapi-mark-prototype.svg", "/prototype-ui/doodle-coins.png"]);
  for (const text of drawn.texts) assert.doesNotMatch(text, leaks);
});

test("a received poster names the sender; a consented photo replaces the initials, and a blocked one falls back to them", async () => {
  const { drawTransferPoster } = await import("../lib/transfer-poster.ts");
  const words = transferShareWords("en", { direction: "received", amount: "$10.00", name: "@x_y" });
  const input = { headline: words.headline, date: "Dec 4, 2026", network: TRANSFER_POSTER_NETWORK, initials: words.initials, photoUrl: "https://photos.example/x.png", layout: "story" as const };
  let drawn = browser({ photo: "ok" });
  await drawTransferPoster(input);
  assert.ok(drawn.images.includes("https://photos.example/x.png"));
  assert.ok(!drawn.texts.includes("XY"));
  assert.match(drawn.texts.join(" "), /@x_y sent you \$10\.00/);
  drawn = browser({ photo: "blocked" });
  await drawTransferPoster(input);
  assert.ok(!drawn.images.includes("https://photos.example/x.png"));
  assert.ok(drawn.texts.includes("XY"));
  // No name: no avatar at all, and the photo is not even asked for.
  drawn = browser({ photo: "ok" });
  const anonymous = transferShareWords("en", { direction: "sent", amount: "$10.00", name: address });
  await drawTransferPoster({ ...input, headline: anonymous.headline, initials: anonymous.initials });
  assert.ok(!drawn.images.includes("https://photos.example/x.png"));
  assert.deepEqual(lines(drawn.texts, 1), ["Salapi", "You sent $10.00", "Dec 4, 2026", "Stellar Testnet"]);
});

test("the compact poster is the card: full width, its own height, the date and network on one line", async () => {
  const { drawTransferPoster } = await import("../lib/transfer-poster.ts");
  const drawn = browser();
  await drawTransferPoster({ headline: "You sent $10.00 to @imam", date: "Dec 4, 2026", network: TRANSFER_POSTER_NETWORK, initials: "IM", layout: "compact" });
  assert.equal(drawn.size[0], 1080);
  assert.ok(drawn.size[1] > 300 && drawn.size[1] < 1920, String(drawn.size[1]));
  assert.deepEqual(lines(drawn.texts, 2, 1), ["Salapi", "IM", "You sent $10.00 to @imam", "Dec 4, 2026 · Stellar Testnet"]);
  assert.ok(!drawn.images.includes("/prototype-ui/doodle-coins.png"));
});

// The Cause gift poster (lib/cause-gift-poster.ts) shares the canvas helpers, so it is drawn on the same stand-in.
const gift = {
  cover: "https://photos.example/cover.png", title: "Clean water", amount: "$1", amountLine: "gave $1", destinationLine: "to Clean water",
  donor: { name: "@rina_p", photoUrl: "https://photos.example/me.png" },
  organizer: { label: "Organized by", name: "@maria_s", photoUrl: "https://photos.example/host.png" },
  fee: "Gets 2% of this gift",
};

test("the gift poster is 9:16 with the cause photo, the donor's and the organizer's photos, the amount, the cause and Salapi's one fee of 2%", async () => {
  const { drawGiftPoster } = await import("../lib/cause-gift-poster.ts");
  const drawn = browser({ photo: "ok" });
  assert.ok(await drawGiftPoster(gift));
  assert.deepEqual(drawn.size, [1080, 1920]);
  assert.deepEqual(drawn.texts, ["Salapi", "@rina_p", "gave", "$1", "to Clean water", "Organized by", "@maria_s", "Salapi", "Gets 2% of", "this gift"]);
  assert.deepEqual(drawn.images, ["/illustrations/home-card-pattern.png", "/salapi-mark-prototype.svg", gift.cover, gift.donor.photoUrl, gift.organizer.photoUrl,
    "/salapi-mark-prototype.svg"], "Salapi's mark sits beside its fee, as on the Thank you card");
  assert.equal(drawn.box[0], drawn.box[1], "and keeps its square shape");
});

test("a gift poster photo that cannot be read falls back to the initial; a donor without a username draws no name and no photo", async () => {
  const { drawGiftPoster } = await import("../lib/cause-gift-poster.ts");
  let drawn = browser({ photo: "blocked" });
  assert.ok(await drawGiftPoster(gift));
  assert.deepEqual(drawn.texts, ["Salapi", "R", "@rina_p", "gave", "$1", "to Clean water", "Organized by", "M", "@maria_s", "Salapi", "Gets 2% of", "this gift"]);
  assert.deepEqual(drawn.images, ["/illustrations/home-card-pattern.png", "/salapi-mark-prototype.svg", "/salapi-mark-prototype.svg"]);
  drawn = browser({ photo: "ok" });
  await drawGiftPoster({ ...gift, donor: null, amountLine: "I gave $1" });
  assert.deepEqual(drawn.texts.slice(0, 4), ["Salapi", "I gave", "$1", "to Clean water"]);
  assert.ok(!drawn.images.includes(gift.donor.photoUrl), "the donor's photo is not even asked for");
});

// K15 (Ariq, 20 Dec 2026): a gift given anonymously reads "Anonymous" with the heart, and the donor's photo is never loaded.
test("an anonymous gift poster says Anonymous with the heart and never asks for the donor's photo", async () => {
  const { drawGiftPoster } = await import("../lib/cause-gift-poster.ts");
  const drawn = browser({ photo: "ok" });
  assert.ok(await drawGiftPoster({ ...gift, donor: { name: "Anonymous", anonymous: true } }));
  assert.deepEqual(drawn.texts.slice(0, 4), ["Salapi", "Anonymous", "gave", "$1"]);
  assert.ok(!drawn.images.includes(gift.donor.photoUrl), "no donor photo");
  assert.equal(drawn.paths.length, 1, "the heart is drawn");
  assert.match(drawn.paths[0], /^M16\.5 3C19/);
});

test("Send success, its receipt link and Activity transfer receipts open the poster sheet, never a text-only share or a receipt link", () => {
  const send = source("../components/screens/SendScreen.tsx");
  assert.match(send, /<TransferShareSheet open=\{sharing\}[\s\S]{0,80}direction="sent"/);
  assert.match(send, /posterAmount: reviewAmount\(recipient\.input\)/);
  assert.match(send, /name=\{`@\$\{recipientHandle\}`\} photoUrl=\{recipientPhoto\} at=\{done\.confirmedAt\}/);
  const success = source("../components/screens/WalletSuccessScreen.tsx");
  assert.match(success, /if \(kind === "send"\) \{ setSharing\(true\); return; \}/);
  assert.match(success, /<TransferShareSheet open=\{sharing\}/);
  const detail = source("../components/screens/TransferActivityDetail.tsx");
  // Salapi's sign-up grant is not a person-to-person transfer, so it never gets the transfer poster.
  assert.match(detail, /const plainTransfer = kind === "transfer" && !context && !receipt\.grant;/);
  assert.match(detail, /direction=\{incoming \? "received" : "sent"\}/);
  const sheet = source("../components/wallet/TransferShareSheet.tsx");
  assert.match(sheet, /ownInviteCode\(\)/);
  assert.match(sheet, /transferShareLink\(code\)/);
  // The sheet is handed words, an @username, a consented photo and a date; no hash, address or explorer link.
  const code = sheet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /hash|counterparty|address|stellar\.expert|\/tx\//i);
});

test("the poster sheet shares the picture with the words, then the words and link alone, then the clipboard", () => {
  const sheet = source("../components/screens/ReceiptPosterSheet.tsx");
  assert.match(sheet, /navigator\.canShare\?\.\(\{ files: \[picture\] \}\)/);
  assert.match(sheet, /navigator\.share\(\{ files: \[picture\], text: words \}\)/);
  assert.match(sheet, /navigator\.share\(\{ text: message, url: link \}\)/);
  assert.match(sheet, /navigator\.clipboard\.writeText\(words\)/);
  // From the home screen the picture goes to the phone's sheet ("Save Image"), not a download link.
  assert.match(sheet, /display-mode: standalone/);
  // The invite code is read only: the server never creates one for a share.
  const server = source("../lib/server/referrals.ts");
  const read = server.slice(server.indexOf("export async function readOwnReferralCode"), server.indexOf("export async function readOwnReferral()"));
  assert.match(read, /\.from\("referral_codes"\)\.select\("code"\)\.eq\("owner_id", user\.id\)/);
  assert.doesNotMatch(read, /upsert|insert|update|delete/);
});

// The tip poster a tipper shares (owner pick A4, 14 Dec 2026): for friends, so they tip too; no tipper, no cause.
test("a tip's words thank the organizer in general, ask friends to tip too and link the organizer's profile, in every language", async () => {
  const { tipShareLink, tipShareWords } = await import("../lib/transfer-share.ts");
  assert.equal(tipShareLink("@yogapratama"), "https://salapi.app/organizer/yogapratama");
  assert.deepEqual(tipShareWords("en", { amount: " $1.00 ", name: "@yogapratama" }), {
    headline: "I tipped @yogapratama $1.00",
    body: "A thank-you for the causes they open on Salapi. Small tips keep organizers going.",
    action: "Tip @yogapratama too",
    message: "I just tipped @yogapratama on Salapi to thank them for organizing. Small tips keep organizers going. Tip them too:",
    link: "https://salapi.app/organizer/yogapratama",
    initials: "YO",
  });
  assert.equal(tipShareWords("id", { amount: "$1.00", name: "@yogapratama" })?.headline, "Aku memberi tip $1.00 ke @yogapratama");
  for (const locale of LOCALES) {
    const words = tipShareWords(locale, { amount: "$1.00", name: "@imam" })!;
    assert.match(words.headline, /\$1\.00/, locale);
    for (const line of [words.headline, words.action, words.message]) assert.match(line, /@imam/, locale);
    for (const line of Object.values(words)) { assert.doesNotMatch(line, /[{}]/, locale); assert.doesNotMatch(line, leaks, locale); }
  }
  // Without a registered @username there is no tip poster: the caller keeps the transfer poster.
  for (const name of [address, "Your wallet", null]) assert.equal(tipShareWords("en", { amount: "$1.00", name }), null, String(name));
});

test("the tip poster draws the tip doodle, the organizer in gold, the words, the button, the profile and the Testnet pill", async () => {
  const { drawTipPoster } = await import("../lib/tip-poster.ts");
  const { tipShareWords } = await import("../lib/transfer-share.ts");
  const words = tipShareWords("en", { amount: "$1.00", name: "@yogapratama" })!;
  const input = { headline: words.headline, body: words.body, action: words.action, link: words.link, network: TRANSFER_POSTER_NETWORK, initials: words.initials };
  let drawn = browser();
  assert.ok(await drawTipPoster(input));
  assert.deepEqual(drawn.size, [1080, 1920]);
  const text = drawn.texts.join(" ");
  assert.equal(drawn.texts[0], "Salapi");
  assert.equal(drawn.texts[1], "YO", "no photo: the organizer's initials");
  for (const part of ["I tipped @yogapratama $1.00", "Small tips keep organizers going.", "Tip @yogapratama too", "salapi.app/organizer/yogapratama"])
    assert.ok(text.replace(/\s+/g, " ").includes(part), part);
  assert.equal(drawn.texts.at(-1), "Stellar Testnet");
  assert.deepEqual(drawn.images, ["/illustrations/home-card-pattern.png", "/salapi-mark-prototype.svg", "/prototype-causes/doodle-tip-thanks.png"]);
  drawn = browser({ photo: "ok" });
  await drawTipPoster({ ...input, photoUrl: "https://photos.example/organizer.png" });
  assert.ok(drawn.images.includes("https://photos.example/organizer.png"));
  assert.ok(!drawn.texts.includes("YO"));
});

test("tip Thank you and the tipper's tip receipt share the tip poster; a received tip keeps the transfer poster", () => {
  assert.match(source("../components/screens/TipScreen.tsx"), /direction="sent" amount=\{shown\} name=\{`@\$\{handle\}`\} tip\s+photoUrl=\{organizerPhoto\}/);
  assert.match(source("../components/screens/TransferActivityDetail.tsx"), /at=\{receipt\.createdAt\} tip=\{!incoming && Boolean\(receipt\.tip\)\} \/>/);
  const sheet = source("../components/wallet/TransferShareSheet.tsx");
  assert.match(sheet, /const tipWords = tip && direction === "sent" \? tipShareWords\(locale, \{ amount, name \}\) : null;/);
  assert.match(sheet, /link=\{tipWords\?\.link \?\? invite\}/);
  assert.match(sheet, /if \(!open \|\| invite !== null \|\| tipped\) return;/);
});

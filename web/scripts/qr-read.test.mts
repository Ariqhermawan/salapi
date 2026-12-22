import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QRCodeSVG } from "qrcode.react";
import sharp, { type Sharp } from "sharp";
import { Keypair } from "@stellar/stellar-sdk";
import { addressFromQr, otherNetwork, qrInPixels } from "../lib/qr-read.ts";
import { classifyExchangeAddress } from "../lib/cause-v5-money.ts";

// Real QR pictures: drawn by the app's own `qrcode.react` (Receive), rasterised, and read back from the pixels.
const G = Keypair.random().publicKey();
const EVM = "0x8f3a4be19d07c6a2f53e8b1d940c77a1e2b3c4d5";
const TRON = "TJRyWwFs9wTFGZg3JbrVriFbNfCug5tDeC";

const svg = (value: string, size = 480) => Buffer.from(renderToStaticMarkup(createElement(QRCodeSVG, { value, size, level: "M", marginSize: 4 })));

async function pixels(image: Sharp) {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}

/** A phone screenshot, 1080 x 2340: the QR in the upper half, a dark page around it, rows of text under it. */
function screenshot(qr: Buffer, top = 500) {
  const rows = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="700"><g fill="#fff" font-size="44" font-family="sans-serif">
    <text x="60" y="80">Network</text><text x="760" y="80">Stellar</text><text x="60" y="200">Address</text><text x="60" y="260">${G.slice(0, 28)}</text>
    <text x="60" y="380">Memo</text><text x="60" y="440">48217730</text></g></svg>`);
  return sharp({ create: { width: 1080, height: 2340, channels: 3, background: "#181a20" } })
    .composite([{ input: qr, left: 300, top }, { input: rows, left: 0, top: top + 560 }]);
}

test("a Stellar deposit QR reads back as the exact address", async () => {
  const hit = await qrInPixels(await pixels(sharp(svg(G))));
  assert.equal(hit?.text, G);
  assert.equal(classifyExchangeAddress(addressFromQr(hit!.text)), "stellar");
});

test("a whole phone screenshot reads, and says where the memo rows start", async () => {
  const hit = await qrInPixels(await pixels(screenshot(svg(G))));
  assert.equal(hit?.text, G);
  // The QR's drawn modules end about 40 px above its 480 px box (the quiet zone): 980 / 2340 less a little.
  assert.ok(hit!.bottom > 0.38 && hit!.bottom < 0.43, String(hit!.bottom));
});

test("a photo of another screen reads: tilted, soft, darker and compressed", async () => {
  const photo = await sharp(await screenshot(svg(G)).png().toBuffer())
    .rotate(7, { background: "#777" }).blur(1.6).modulate({ brightness: 0.7 }).jpeg({ quality: 55 }).toBuffer();
  assert.equal((await qrInPixels(await pixels(sharp(photo))))?.text, G);
});

test("a QR from another network is read, then refused by the same check as Paste", async () => {
  for (const [value, network] of [[EVM, "evm"], [`ethereum:${EVM}@1`, "evm"], [TRON, "tron"]] as const) {
    const hit = await qrInPixels(await pixels(sharp(svg(value))));
    assert.equal(hit?.text, value);
    const address = addressFromQr(hit!.text);
    assert.equal(classifyExchangeAddress(address), "not_stellar");
    assert.equal(otherNetwork(address), network);
  }
});

test("a picture without a QR answers null, never a guess", async () => {
  assert.equal(await qrInPixels(await pixels(sharp({ create: { width: 900, height: 1600, channels: 3, background: "#20242c" } }))), null);
  assert.equal(await qrInPixels(await pixels(sharp("public/icon-512.png"))), null);
  // Half a QR: the address cannot be known, so nothing is filled in.
  assert.equal(await qrInPixels(await pixels(sharp(await sharp(svg(G)).png().toBuffer()).extract({ left: 0, top: 0, width: 480, height: 230 }))), null);
});

test("a payment link gives its address only; a typo in an address is caught", () => {
  assert.equal(addressFromQr(`web+stellar:pay?destination=${G}&memo=48217730&memo_type=MEMO_ID`), G);
  assert.equal(addressFromQr(`stellar:${G}?amount=5`), G);
  assert.equal(addressFromQr(`  ${G}\n`), G);
  assert.equal(classifyExchangeAddress(`${G.slice(0, 20)}${G[20] === "A" ? "B" : "A"}${G.slice(21)}`), "not_stellar");
  assert.equal(otherNetwork(G), null);
  assert.equal(otherNetwork("hello"), null);
});

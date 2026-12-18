import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as media from "../lib/campaign-media.ts";

const compiled = ts.transpileModule(readFileSync(new URL("../lib/ui/campaign-photo-preparation.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const utility = {} as typeof import("../lib/ui/campaign-photo-preparation");
runInNewContext(compiled, { exports: utility, File, Blob, Uint8Array, DataView, Set, Error, globalThis, require(dependency: string) {
  if (dependency === "../campaign-media") return media;
  throw new Error(`Unexpected dependency ${dependency}`);
} });

function png(width = 1600, height = 900, marker = 0) {
  const bytes = new Uint8Array(45), view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]); view.setUint32(8, 13); bytes.set(Buffer.from("IHDR"), 12);
  view.setUint32(16, width); view.setUint32(20, height); bytes[24] = 8; bytes[25] = 2; bytes[32] = marker;
  bytes.set(Buffer.from("IEND"), 37); return bytes;
}
function jpeg(width = 1600, height = 900) {
  const bytes = new Uint8Array(23), view = new DataView(bytes.buffer);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8]); view.setUint16(7, height); view.setUint16(9, width); bytes[11] = 3;
  return bytes;
}
function webp(width = 1600, height = 900, animated = false) {
  const bytes = new Uint8Array(30), view = new DataView(bytes.buffer);
  bytes.set(Buffer.from("RIFF")); view.setUint32(4, 22, true); bytes.set(Buffer.from("WEBPVP8X"), 8); view.setUint32(16, 10, true); bytes[20] = animated ? 2 : 0;
  const set24 = (offset: number, value: number) => { for (let index = 0; index < 3; index++) bytes[offset + index] = value >> (index * 8) & 255; };
  set24(24, width - 1); set24(27, height - 1); return bytes;
}
const files = (count = 3) => Array.from({ length: count }, (_, index) => new File([png(1600, 900, index)], `fixture-${index}.png`, { type: "image/png" }));
function environment({ alwaysLarge = false, outputDuplicate = false, decodedWidth = 1600, decodedHeight = 900, failDecode = false, needsResize = false } = {}) {
  const calls = { decode: 0, close: 0, encode: [] as { width: number; height: number; quality: number }[], active: 0, maxActive: 0,
    decoded: [] as { type: string; resizeWidth?: number }[] };
  const boundary: import("../lib/ui/campaign-photo-preparation").CampaignPhotoPreparationEnvironment = {
    async digest(bytes) { return createHash("sha256").update(bytes).digest("hex"); },
    async decode(file, resizeWidth) {
      calls.decoded.push({ type: file.type, resizeWidth });
      calls.decode++; calls.active++; calls.maxActive = Math.max(calls.active, calls.maxActive);
      if (failDecode) throw new Error("fixture decoder failure");
      const identity = calls.decode;
      return { width: decodedWidth, height: decodedHeight, source: { identity } as unknown as CanvasImageSource, close() { calls.close++; calls.active--; } };
    },
    async encode(image, width, height, quality) {
      calls.encode.push({ width, height, quality });
      const bytes = new Uint8Array(alwaysLarge || (needsResize && width > 1000) || (!needsResize && quality > .7) ? media.CAMPAIGN_MEDIA_MAX_FILE_BYTES + 1 : 9000);
      bytes[0] = outputDuplicate ? 42 : (image.source as unknown as { identity: number }).identity;
      return new Blob([bytes], { type: "image/jpeg" });
    },
  };
  return { calls, boundary };
}
const code = (expected: string) => (error: unknown) => error instanceof utility.CampaignPhotoPreparationError && error.code === expected;

for (const [mime, source] of [["image/png", png()], ["image/jpeg", jpeg()], ["image/webp", webp()]] as const) {
  test(`${mime}: actual header parser reads bounded image dimensions`, () => {
    const result = utility.campaignPhotoDimensions(source, mime); assert.equal(result.width, 1600); assert.equal(result.height, 900);
  });
}
test("header parser rejects animated WebP and APNG, malformed/mismatched signatures and zero dimensions", () => {
  assert.throws(() => utility.campaignPhotoDimensions(webp(100, 100, true), "image/webp"), code("animated"));
  const animated = new Uint8Array(65); animated.set(png()); const view = new DataView(animated.buffer); view.setUint32(33, 8); animated.set(Buffer.from("acTL"), 37);
  assert.throws(() => utility.campaignPhotoDimensions(animated, "image/png"), code("animated"));
  assert.throws(() => utility.campaignPhotoDimensions(jpeg(), "image/png"), code("invalid_image"));
  assert.throws(() => utility.campaignPhotoDimensions(png(0, 1), "image/png"), code("invalid_image"));
  const malformed = png(); new DataView(malformed.buffer).setUint32(8, 0xffffffff);
  assert.throws(() => utility.campaignPhotoDimensions(malformed, "image/png"), code("invalid_image"));
});
test("pixel-bomb headers are rejected before browser image decode", async () => {
  const h = environment(); const source = files(); source[0] = new File([png(20_000, 20_000)], "bomb.png", { type: "image/png" });
  await assert.rejects(utility.prepareCampaignPhotos(source, h.boundary), code("too_large")); assert.equal(h.calls.decode, 0);
});
for (const count of [0, 1, 2, 7]) test(`gallery requires3..6 files, rejects${count} without decoding`, async () => {
  const h = environment(); await assert.rejects(utility.prepareCampaignPhotos(files(count), h.boundary), code("invalid_count")); assert.equal(h.calls.decode, 0);
});
test("SVG and oversized source files are rejected before reading/decode", async () => {
  const h = environment(), svg = files(); svg[0] = new File(["<svg/>"], "fixture.svg", { type: "image/svg+xml" });
  await assert.rejects(utility.prepareCampaignPhotos(svg, h.boundary), code("invalid_type"));
  const large = files(); large[0] = new File([new Uint8Array(utility.CAMPAIGN_PHOTO_MAX_INPUT_BYTES + 1)], "large.png", { type: "image/png" });
  await assert.rejects(utility.prepareCampaignPhotos(large, h.boundary), code("too_large")); assert.equal(h.calls.decode, 0);
});
test("actual algorithm sequentially resizes and JPEG-reencodes6photos below default1MB multipart limit", async () => {
  const h = environment(); const result = await utility.prepareCampaignPhotos(files(6), h.boundary);
  assert.equal(result.length, 6); assert.equal(h.calls.decode, 6); assert.equal(h.calls.close, 6); assert.equal(h.calls.maxActive, 1);
  assert.ok(result.every((file, index) => file.type === "image/jpeg" && file.name === `campaign-photo-${index + 1}.jpg` && file.size <= media.CAMPAIGN_MEDIA_MAX_FILE_BYTES));
  assert.ok(h.calls.encode.every(call => call.width <= 1280 && call.height <= 1280));
  assert.equal(h.calls.encode[0].width, 1280); assert.equal(h.calls.encode[0].height, 720);
  assert.equal(h.calls.encode[0].quality, .84); assert.equal(h.calls.encode[1].quality, .7);
  const data = new FormData(); for (const file of result) data.append("photos", file); data.set("publicAcknowledged", "true");
  const request = new Request("https://fixture.invalid/upload", { method: "POST", body: data });
  assert.ok((await request.arrayBuffer()).byteLength < 1024 * 1024);
});
test("high entropy photos trigger smaller dimensions rather than oversize uploads", async () => {
  const h = environment({ needsResize: true }); const result = await utility.prepareCampaignPhotos(files(), h.boundary);
  assert.equal(result.length, 3); assert.ok(h.calls.encode.some(call => call.width === 960)); assert.equal(h.calls.close, 3);
});
test("identical bytes with different filenames cannot create multiple galleryphotos", async () => {
  const h = environment(), source = files(); source[1] = new File([await source[0].arrayBuffer()], "renamed.png", { type: "image/png" });
  await assert.rejects(utility.prepareCampaignPhotos(source, h.boundary), code("duplicate_photos")); assert.equal(h.calls.decode, 1); assert.equal(h.calls.close, 1);
});
test("different encoded inputs that reencode to same photo are rejected too", async () => {
  const h = environment({ outputDuplicate: true }); await assert.rejects(utility.prepareCampaignPhotos(files(), h.boundary), code("duplicate_photos")); assert.equal(h.calls.decode, 2); assert.equal(h.calls.close, 2);
});
test("decoder dimension mismatch/oversize is checked again and bitmap always closed", async () => {
  const h = environment({ decodedWidth: 40_000, decodedHeight: 1000 }); await assert.rejects(utility.prepareCampaignPhotos(files(), h.boundary), code("too_large")); assert.equal(h.calls.close, 1); assert.equal(h.calls.encode.length, 0);
});
test("compression/decode errors fail honestly without leaking decoded image resources", async () => {
  const large = environment({ alwaysLarge: true }); await assert.rejects(utility.prepareCampaignPhotos(files(), large.boundary), code("preparation_failed")); assert.equal(large.calls.close, 1); assert.equal(large.calls.encode.length, 20);
  const failure = environment({ failDecode: true }); await assert.rejects(utility.prepareCampaignPhotos(files(), failure.boundary), code("invalid_image")); assert.equal(failure.calls.encode.length, 0);
});

// shrinkPhoto: every other photo upload (account photo, reports, covers, receipts, Create cause) takes any size.
test("phone photos of 24 and 48 MP are accepted and shrunk to the upload size", async () => {
  for (const [width, height] of [[5712, 4284], [8064, 6048]]) {
    const h = environment({ decodedWidth: width, decodedHeight: height });
    const photo = await utility.shrinkPhoto(new File([png(width, height)], "IMG_0001.PNG", { type: "image/png" }), utility.PHOTO_UPLOAD, h.boundary);
    assert.equal(photo.type, "image/jpeg"); assert.equal(photo.name, "IMG_0001.jpg"); assert.ok(photo.size <= utility.PHOTO_UPLOAD.maxBytes);
    assert.equal(Math.max(h.calls.encode[0].width, h.calls.encode[0].height), 2048); assert.equal(h.calls.close, 1);
  }
});
test("shrinkPhoto keeps stepping down until the photo fits its size", async () => {
  const h = environment({ decodedWidth: 4000, decodedHeight: 3000 });
  const photo = await utility.shrinkPhoto(new File([jpeg(4000, 3000)], "receipt.jpeg", { type: "image/jpeg" }), { maxEdge: 2048, maxBytes: 5000 }, h.boundary)
    .catch(error => error);
  assert.ok(code("preparation_failed")(photo)); assert.equal(h.calls.encode.length, 20); assert.equal(h.calls.close, 1);
  const fits = environment({ decodedWidth: 4000, decodedHeight: 3000 });
  const small = await utility.shrinkPhoto(new File([jpeg(4000, 3000)], "receipt.jpeg", { type: "image/jpeg" }), { maxEdge: 1024, maxBytes: 9000 }, fits.boundary);
  assert.equal(small.size, 9000); assert.deepEqual(fits.calls.encode[0], { width: 1024, height: 768, quality: .84 });
});
test("shrinkPhoto refuses photos over 210 MP, other types and unreadable photos, each with its own copy", async () => {
  const h = environment();
  const huge = await utility.shrinkPhoto(new File([jpeg(20000, 12000)], "240mp.jpg", { type: "image/jpeg" }), undefined, h.boundary).catch(error => error);
  assert.ok(code("too_large")(huge)); assert.equal(h.calls.decode, 0);
  assert.equal(utility.photoProblemText(huge), "This photo is too large to open. Choose another one.");
  const heic = await utility.shrinkPhoto(new File(["x"], "a.heic", { type: "image/heic" }), undefined, h.boundary).catch(error => error);
  assert.equal(utility.photoProblemText(heic), "Choose a JPG, PNG, WebP or HEIC photo.");
  const broken = await utility.shrinkPhoto(new File([png()], "a.png", { type: "image/png" }), undefined, environment({ failDecode: true }).boundary).catch(error => error);
  assert.equal(utility.photoProblemText(broken), "This photo could not be read. Try another one.");
  const failed = await utility.shrinkPhoto(new File([png()], "a.png", { type: "image/png" }), { maxEdge: 2048, maxBytes: 10 }, environment({ alwaysLarge: true }).boundary).catch(error => error);
  assert.equal(utility.photoProblemText(failed), "This photo could not be used. Try another one.");
  const gif = await utility.shrinkPhoto(new File(["GIF89a\x01\x00\x01\x00"], "a.gif", { type: "image/gif" }), undefined, h.boundary).catch(error => error);
  assert.ok(code("invalid_type")(gif)); assert.equal(h.calls.decode, 0);
});
test("a browser that cannot re-encode keeps a photo that already fits, and refuses one that does not", async () => {
  const unsupported = { ...environment().boundary, async decode(): Promise<never> { throw new utility.CampaignPhotoPreparationError("unsupported"); } };
  const small = new File([png()], "small.png", { type: "image/png" });
  assert.equal(await utility.shrinkPhoto(small, utility.PHOTO_UPLOAD, unsupported), small);
  await assert.rejects(utility.shrinkPhoto(small, { maxEdge: 2048, maxBytes: 10 }, unsupported), code("unsupported"));
});

// Issue #27: photos straight from iPhone and Android pickers.
function heif(width: number, height: number, major = "heic", compatible = ["mif1", "heic"]) {
  const ftyp = 16 + compatible.length * 4, bytes = new Uint8Array(ftyp + 60), view = new DataView(bytes.buffer);
  view.setUint32(0, ftyp); bytes.set(Buffer.from("ftyp"), 4); bytes.set(Buffer.from(major), 8);
  compatible.forEach((brand, index) => bytes.set(Buffer.from(brand), 16 + index * 4));
  // A 512 × 512 tile and the full grid, as an iPhone HEIC carries them.
  for (const [at, w, h] of [[ftyp + 8, 512, 512], [ftyp + 32, width, height]]) {
    view.setUint32(at, 20); bytes.set(Buffer.from("ispe"), at + 4); view.setUint32(at + 12, w); view.setUint32(at + 16, h);
  }
  return bytes;
}
test("a photo with no file type, or a generic one, is read by its bytes and labelled for the decoder", async () => {
  for (const type of ["", "application/octet-stream"]) {
    const h = environment({ decodedWidth: 4032, decodedHeight: 3024 });
    const photo = await utility.shrinkPhoto(new File([jpeg(4032, 3024)], "IMG_0042", { type }), utility.PHOTO_UPLOAD, h.boundary);
    assert.equal(photo.type, "image/jpeg"); assert.equal(photo.name, "IMG_0042.jpg"); assert.deepEqual(h.calls.decoded, [{ type: "image/jpeg", resizeWidth: undefined }]);
  }
});
test("HEIC is sized from its largest ispe box, decoded where the browser can, and named honestly where it cannot", async () => {
  assert.equal(JSON.stringify(utility.inspectPhoto(heif(8064, 6048))), JSON.stringify({ type: "image/heic", size: { width: 8064, height: 6048 } }));
  assert.equal(utility.inspectPhoto(heif(4000, 3000, "avif", ["avif", "mif1"])).type, "image/avif");
  const h = environment({ decodedWidth: 4096, decodedHeight: 3072 });
  const photo = await utility.shrinkPhoto(new File([heif(8064, 6048)], "IMG_0001.HEIC", { type: "image/heic" }), { maxEdge: 1024, maxBytes: 9000 }, h.boundary);
  assert.equal(photo.type, "image/jpeg"); assert.equal(photo.name, "IMG_0001.jpg");
  assert.deepEqual(h.calls.decoded, [{ type: "image/heic", resizeWidth: 3072 }]); assert.deepEqual(h.calls.encode[0], { width: 1024, height: 768, quality: .84 });
  const chrome = await utility.shrinkPhoto(new File([heif(4032, 3024)], "IMG_0002.HEIC", { type: "" }), undefined, environment({ failDecode: true }).boundary).catch(error => error);
  assert.ok(code("unsupported_format")(chrome));
  assert.equal(utility.photoProblemText(chrome), "This browser can't open this photo format. Choose a JPG, PNG or WebP photo.");
  const sequence = await utility.shrinkPhoto(new File([heif(1000, 1000, "msf1", ["msf1", "heic"])], "burst.heic"), undefined, h.boundary).catch(error => error);
  assert.ok(code("animated")(sequence)); assert.equal(utility.photoProblemText(sequence), "Choose a still photo, not an animation.");
  assert.throws(() => utility.inspectPhoto(heif(20000, 20000)), code("too_large"));
});
test("24 MP to 200 MP photos and panoramas are downscaled while decoding instead of refused", async () => {
  for (const [width, height, resizeWidth] of [[5712, 4284, 3072], [9000, 7000, 3186], [16320, 12240, 3072], [18000, 3500, 796], [4284, 5712, 3072]]) {
    const h = environment({ decodedWidth: Math.round(4096 * Math.min(1, width / height)), decodedHeight: 3000 });
    const photo = await utility.shrinkPhoto(new File([jpeg(width, height)], "big.jpg", { type: "image/jpeg" }), utility.PHOTO_UPLOAD, h.boundary);
    assert.equal(photo.type, "image/jpeg"); assert.equal(h.calls.decoded[0].resizeWidth, resizeWidth, `${width}x${height}`); assert.equal(h.calls.close, 1);
  }
  const small = environment(); await utility.shrinkPhoto(new File([jpeg(4032, 3024)], "12mp.jpg", { type: "image/jpeg" }), utility.PHOTO_UPLOAD, small.boundary);
  assert.equal(small.calls.decoded[0].resizeWidth, undefined, "a 12 MP photo decodes as it always did");
  const gallery = environment(); const big = files(); big[0] = new File([png(9000, 7000)], "big.png", { type: "" });
  await utility.prepareCampaignPhotos(big, gallery.boundary); assert.deepEqual(gallery.calls.decoded[0], { type: "image/png", resizeWidth: 3186 });
});
test("a browser that cannot re-encode keeps a small photo under its real type, never a HEIC it cannot open", async () => {
  const unsupported = { ...environment().boundary, async decode(): Promise<never> { throw new utility.CampaignPhotoPreparationError("unsupported"); } };
  const kept = await utility.shrinkPhoto(new File([png()], "small", { type: "" }), utility.PHOTO_UPLOAD, unsupported);
  assert.equal(kept.type, "image/png");
  await assert.rejects(utility.shrinkPhoto(new File([heif(1000, 800)], "a.heic", { type: "image/heic" }), utility.PHOTO_UPLOAD, unsupported), code("unsupported_format"));
});

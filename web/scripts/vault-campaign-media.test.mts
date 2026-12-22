import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { PREVIEW_CAMPAIGNS } from "../lib/local-preview.ts";
import type { Campaign } from "../lib/campaign.ts";
import type { Circle } from "../lib/circles/types.ts";

type Media = { coverSrc: string; gallery: { src: string; alt: string; caption: string }[]; organizerName: string; organizerPhotoSrc: string; organizerHref: string };
function transpile(path: string) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
const media = {} as { vaultCampaignMedia(campaign: Campaign, preview: boolean): Media | null };
runInNewContext(transpile("../lib/vault-campaign-media.ts"), { exports: media, require(name: string) {
  assert.equal(name, "./local-preview"); return { PREVIEW_CAMPAIGNS };
} });
const organizers: Record<string, unknown> = {};
runInNewContext(transpile("../lib/circles/organizers.ts"), { exports: organizers });
const catalog = {} as { SEED_CIRCLES: Circle[]; COMPLETED_CIRCLES: Circle[] };
runInNewContext(transpile("../lib/circles/seed.ts"), { exports: catalog, require(name: string) {
  assert.equal(name, "./organizers"); return organizers;
} });
const covers = {} as { vaultCircleCover(circleId: string | undefined): string | null };
runInNewContext(transpile("../lib/vault-campaign-cover.ts"), { exports: covers, require(name: string) {
  assert.equal(name, "./circles/seed"); return catalog;
} });

const mapping = [
  { id: "101", cause: "tino-relief", organizer: "Maria S." },
  { id: "102", cause: "ate-mei-dialysis", organizer: "Mei's family" },
  { id: "103", cause: "barangay-library", organizer: "Teachers' Circle, Tubigon" },
];

test("media resolves only the three canonical explicit local campaign fixtures without mutation", () => {
  const before = JSON.stringify(PREVIEW_CAMPAIGNS);
  for (const example of mapping) {
    const campaign = PREVIEW_CAMPAIGNS.find(campaign => campaign.id === example.id)!;
    const result = media.vaultCampaignMedia(campaign, true); assert.ok(result);
    assert.equal(result.coverSrc, `/circles/generated/${example.cause}.png`);
    assert.equal(result.organizerName, example.organizer);
    assert.equal(result.organizerHref, `/circles/${example.cause}/organizer`);
  }
  assert.equal(JSON.stringify(PREVIEW_CAMPAIGNS), before);
});

test("flag0 never binds fictional media even when live ID and title exactly match a demo", () => {
  for (const campaign of PREVIEW_CAMPAIGNS) assert.equal(media.vaultCampaignMedia(campaign, false), null);
});

test("every canonical local D4 fixture has three distinct, existing, explicitly illustrative gallery scenes", () => {
  for (const campaign of PREVIEW_CAMPAIGNS) {
    const result = media.vaultCampaignMedia(campaign, true)!;
    assert.equal(result.gallery.length, 3);
    assert.equal(new Set(result.gallery.map(photo => photo.src)).size, 3);
    assert.equal(result.gallery[0].src, result.coverSrc);
    for (const photo of result.gallery) {
      assert.match(photo.alt, /AI.*not verified campaign evidence/);
      assert.match(photo.caption, /not documentary evidence|Not a photo of this cause/);
      const bytes = readFileSync(new URL(`../public${photo.src}`, import.meta.url));
      assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    }
  }
});

test("unknown local ID and changed title or creator cannot rebind canonical portraits and profiles", () => {
  const original = PREVIEW_CAMPAIGNS[0];
  const changed = [
    { ...original, id: "900001" },
    { ...original, title: "A custom local campaign" },
    { ...original, config: { ...original.config, creator: PREVIEW_CAMPAIGNS[1].config.creator } },
  ];
  for (const campaign of changed) assert.equal(media.vaultCampaignMedia(campaign, true), null);
});

test("all 29 active catalog associations resolve existing covers without mutating catalog data", () => {
  const before = JSON.stringify(catalog);
  assert.equal(catalog.SEED_CIRCLES.length, 29);
  for (const circle of catalog.SEED_CIRCLES) {
    const src = covers.vaultCircleCover(circle.id);
    assert.equal(src, circle.coverImage);
    assert.match(src!, /^\/circles\/generated\/[a-z0-9-]+\.png$/);
    const bytes = readFileSync(new URL(`../public${src}`, import.meta.url));
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(bytes.readUInt32BE(16) >= 44 && bytes.readUInt32BE(20) >= 44);
  }
  for (const slug of [undefined, "", "unknown-cause", "__proto__", "constructor", "../cats-recovery", ...catalog.COMPLETED_CIRCLES.map(circle => circle.id)])
    assert.equal(covers.vaultCircleCover(slug), null);
  assert.equal(JSON.stringify(catalog), before);
});

test("all referenced campaign images and organizer portraits or logos exist with usable dimensions", () => {
  const covers = new Set<string>();
  for (const campaign of PREVIEW_CAMPAIGNS) {
    const result = media.vaultCampaignMedia(campaign, true)!;
    covers.add(result.coverSrc);
    for (const path of [result.coverSrc, result.organizerPhotoSrc]) {
      assert.match(path, /^\/circles\/((generated\/)?[a-z0-9-]+\.png|organizers\/[a-z0-9-]+\.svg)$/);
      const bytes = readFileSync(new URL(`../public${path}`, import.meta.url));
      if (path.endsWith(".svg")) {
        assert.match(bytes.toString(), /viewBox="0 0 96 96"/);
        assert.match(bytes.toString(), /Fictional.*logo/);
        continue;
      }
      assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
      assert.ok(width >= 44 && height >= 44);
      if (path === result.coverSrc) { assert.equal(width, 1536); assert.equal(height, 1024); }
    }
  }
  assert.equal(covers.size, 3);
});

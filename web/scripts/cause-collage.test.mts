import test from "node:test";
import assert from "node:assert/strict";
import { causeMorePhotos, causeVideo, collageCount } from "../lib/cause-collage.ts";

// Opsi 3 Kolase (owner, 16 Dec 2026): how many of a cause's photos stand side by side in a card, and which.
test("a frame takes as many photos as fill it in about their own shape, one to three", () => {
  assert.equal(collageCount(361 / 140, 3 / 4, 3), 3); // Home's wide Trending pick, a portrait phone photo
  assert.equal(collageCount(361 / 140, 1, 3), 3); // square
  assert.equal(collageCount(361 / 140, 4 / 3, 3), 2); // landscape 4:3
  assert.equal(collageCount(361 / 140, 16 / 9, 3), 1); // 16:9 already fills it
  assert.equal(collageCount(176 / 110, 3 / 4, 3), 2); // a half-width pick (New, Almost there)
  assert.equal(collageCount(176 / 110, 4 / 3, 3), 1);
  assert.equal(collageCount(361 / 140, 9 / 16, 2), 2, "never more than the cause has");
  assert.equal(collageCount(361 / 140, 9 / 16, 1), 1);
  assert.equal(collageCount(0, 1, 3), 1, "an unmeasured frame keeps the cover alone");
  assert.equal(collageCount(2, 0, 3), 1, "an unloaded photo keeps the cover alone");
});

// All of them since the phone's popup swipes through them (Ariq, 27 Dec 2026); a card's collage still takes two (collageCount).
test("the other photos are the still images after the cover, public and distinct, and the video is kept apart", () => {
  const cover = "https://cdn.example/cover.jpg";
  const media = [
    { url: cover, type: "image", cover: true },
    { url: "https://cdn.example/clip.mp4", type: "video" },
    { url: "https://cdn.example/b.jpg", type: "image" },
    { url: "https://cdn.example/b.jpg", type: "image" },
    { url: "http://cdn.example/plain.jpg", type: "image" },
    { url: "https://user:pass@cdn.example/secret.jpg", type: "image" },
    { url: "//elsewhere.example/c.jpg", type: "image" },
    null,
    { url: "/prototype-causes/c.jpg", type: "image" },
    { url: "https://cdn.example/d.jpg", type: "image" },
  ];
  assert.deepEqual(causeMorePhotos(cover, media), ["https://cdn.example/b.jpg", "/prototype-causes/c.jpg", "https://cdn.example/d.jpg"]);
  assert.equal(causeVideo(cover, media), "https://cdn.example/clip.mp4");
  assert.equal(causeVideo(null, media), undefined);
  assert.equal(causeVideo(cover, [{ url: "javascript:alert(1)", type: "video" }]), undefined);
  assert.deepEqual(causeMorePhotos(null, media), [], "no cover, no collage");
  assert.deepEqual(causeMorePhotos(cover, "not a list"), []);
});

test("Home keeps a catalog row's other photos for its picks, and none for a cause with only a cover", async () => {
  const { readHomeCausePages } = await import("../lib/home-campaigns.ts");
  const row = (id: string, media: unknown[]) => ({ id, title: `Cause ${id}`, category: "Medical", coverSrc: `https://cdn.example/${id}.jpg`,
    media, createdAt: "1", fundingDeadline: "9999999999", goal: "100", total: "1", netTotal: "1", recentDonorCount: 0 });
  const catalog = await readHomeCausePages(async () => ({ ok: true, page: { contractId: "C" + "A".repeat(55), now: "2", nextBefore: null,
    causes: [row("1", [{ url: "https://cdn.example/1.jpg", type: "image" }, { url: "https://cdn.example/1b.jpg", type: "image" }]), row("2", [])] } }));
  assert.deepEqual(catalog.causes.map(cause => cause.morePhotos), [["https://cdn.example/1b.jpg"], undefined]);
});

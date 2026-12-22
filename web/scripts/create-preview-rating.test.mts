import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";

// Ariq, 23 Dec 2026: beside Create cause, the card said "No ratings yet" for an organizer rated 4.7.
test("the Create preview shows the organizer's own rating, and says nobody rated them only when that was read", () => {
  const wallet = "G" + "A".repeat(55);
  const draw = (ratings: Map<string, unknown>, from: string | null = wallet) => {
    const load = appRequire({ stubs: {
      "@/components/I18nProvider": { useT: () => ({ locale: "en", currency: "en", t: (key: string) => key }) },
      "@/lib/ui/usePublicOrganizerRatings": { usePublicOrganizerRatings: () => ratings } } });
    const { default: Preview } = load<typeof import("../components/web/WebCreatePreview.tsx")>("@/components/web/WebCreatePreview");
    return renderToStaticMarkup(React.createElement(Preview, { eyebrow: "Preview", title: "Clean water", category: "Community", categoryArt: null, photos: [],
      goalCents: 5_000, daysLeft: 30, organizer: "@rina_p", wallet: from, place: "Indonesia" }));
  };
  assert.match(draw(new Map([[wallet, { figure: "4.7", count: 3 }]])), /4\.7 \(3\)/);
  assert.match(draw(new Map([[wallet, { figure: null, count: 0 }]])), /No ratings yet/);
  for (const html of [draw(new Map()), draw(new Map([[wallet, null]])), draw(new Map(), null)]) {
    assert.match(html, /Organizer/);
    assert.doesNotMatch(html, /No ratings yet/);
  }
});

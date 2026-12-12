import type { Page } from "@playwright/test";

/** Create's Continue bar, which the screen portals into the app frame. */
export const createCta = ".sl-app-frame > [class*='cta']";

export type Unfinished = { draftId: string; title: string };
export const UNFINISHED: Unfinished = { draftId: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", title: "Rice and school fees for Nek Ijah's grandchildren in Bandung" };

/**
 * Create reads the session, its empty draft and the account's started draft in one Server Action. The CI server has no
 * Supabase, so that action answers that the wallet could not be verified. To measure what a signed-in organizer sees,
 * the action's result (row 1 of its flight response) is replaced with an open empty form, with or without a started
 * draft to offer.
 */
export async function signedInCreate(page: Page, unfinished: Unfinished | null = null, hold?: Promise<void>) {
  await page.route(url => url.pathname === "/create", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    await hold;
    const response = await route.fetch();
    const result = { session: { ok: true, ownerId: "e2e-owner", walletAddress: "GAOSAZ6EU2JPRNIEU4J24J4EDYVJ5RCS4QRQVE4TEUW4AUEUFMQW45AX",
      username: "e2e_organizer" }, latest: { ok: true, draft: null }, created: { ok: true, draftId: "e2e-empty-draft" }, unfinished };
    await route.fulfill({ response, body: (await response.text()).replace(/^1:\{"session":.*$/m, `1:${JSON.stringify(result)}`) });
  });
}

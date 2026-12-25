import { causeV2LinkId } from "./cause-deployment.ts";
import { readTypedTag } from "./local-amount.ts";

/** The v4.2 donate routes for a Cause v2-WASM record: Amount, Review and Success each on its own URL (prototype
 *  `/donate/:id`, `/donate/:id/review`, `/donate/:id/success`). `id` is the cause's route id (`v2-4`, `v3-4`); a bare
 *  id is Cause v2, as it was before v3 existed. */
export type CauseV2DonateStep = "amount" | "review" | "success";

const AMOUNT = /^\d{1,9}(?:\.\d{1,2})?$/;
const HASH = /^[a-f0-9]{64}$/;

/** What a donate amount field takes while it is typed: up to nine whole dollars and two cents ("", "12.", "12.5"). */
export const DONATE_AMOUNT_DRAFT = /^\d{0,9}(?:\.\d{0,2})?$/;
/** A gift starts at $1 (Donate's "Enter $1 or more."), in cents. */
export const DONATE_MIN_CENTS = 100;
/** A typed amount in whole cents, or null while it is not an amount yet. Signed in and guest Donate read it alike. */
export const donateAmountCents = (text: string) => AMOUNT.test(text) ? Math.round(Number(text) * 100) : null;

/** `amount` is always exact dollars. `typed` (lib/local-amount.ts typedTag) says beside it what was typed in a local
 *  currency, so Donate comes back as it was left; without it, or where it cannot be used, the dollars are the amount.
 *  `anonymous` keeps a ticked "Donate anonymously" through a reload and through Sign in: a link can only make a gift
 *  more private. */
export function causeV2DonatePath(id: string, step: CauseV2DonateStep = "amount", query: { amount?: string; typed?: string; tx?: string; anonymous?: boolean } = {}) {
  const params = new URLSearchParams();
  if (step !== "success" && query.amount && AMOUNT.test(query.amount)) params.set("amount", query.amount);
  if (step !== "success" && causeV2DonateTyped(query.typed)) params.set("typed", query.typed!);
  if (step !== "success" && query.anonymous) params.set("anon", "1");
  if (step === "success" && query.tx && HASH.test(query.tx)) params.set("tx", query.tx);
  const base = `/donate/${causeV2LinkId(id)}${step === "amount" ? "" : `/${step}`}`;
  const search = params.toString();
  return search ? `${base}?${search}` : base;
}

/**
 * Where a guest returns after signing in. Review holds a prepared intent that only its own session can confirm, so a
 * guest who opens a Review link comes back to Amount with the amount kept; Success keeps its transaction to check.
 */
export function causeV2DonateGatePath(id: string, step: CauseV2DonateStep, query: { amount?: string; typed?: string; tx?: string; anonymous?: boolean } = {}) {
  return causeV2DonatePath(id, step === "success" ? "success" : "amount", query);
}

/** "Donate anonymously" from a link's `anon`; of a repeated one the first counts, as the screen itself reads it. */
export const causeV2DonateAnonymous = (value: unknown) => [value].flat()[0] === "1";

/** What was typed in a local currency, from a link ("id-200000"), kept only when it is one. */
export const causeV2DonateTyped = (value: unknown) => readTypedTag(value) ? value as string : undefined;

/** A donate amount from a link, kept only when it is a plain USD figure. */
export function causeV2DonateAmount(value: unknown) {
  return typeof value === "string" && AMOUNT.test(value) ? value : undefined;
}

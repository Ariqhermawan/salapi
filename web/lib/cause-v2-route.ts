import { causeV2LinkId } from "./cause-deployment.ts";

/** The v4.2 donate routes for a Cause v2-WASM record: Amount, Review and Success each on its own URL (prototype
 *  `/donate/:id`, `/donate/:id/review`, `/donate/:id/success`). `id` is the cause's route id (`v2-4`, `v3-4`); a bare
 *  id is Cause v2, as it was before v3 existed. */
export type CauseV2DonateStep = "amount" | "review" | "success";

const AMOUNT = /^\d{1,9}(?:\.\d{1,2})?$/;
const HASH = /^[a-f0-9]{64}$/;

export function causeV2DonatePath(id: string, step: CauseV2DonateStep = "amount", query: { amount?: string; tx?: string } = {}) {
  const params = new URLSearchParams();
  if (step !== "success" && query.amount && AMOUNT.test(query.amount)) params.set("amount", query.amount);
  if (step === "success" && query.tx && HASH.test(query.tx)) params.set("tx", query.tx);
  const base = `/donate/${causeV2LinkId(id)}${step === "amount" ? "" : `/${step}`}`;
  const search = params.toString();
  return search ? `${base}?${search}` : base;
}

/**
 * Where a guest returns after signing in. Review holds a prepared intent that only its own session can confirm, so a
 * guest who opens a Review link comes back to Amount with the amount kept; Success keeps its transaction to check.
 */
export function causeV2DonateGatePath(id: string, step: CauseV2DonateStep, query: { amount?: string; tx?: string } = {}) {
  return step === "success" ? causeV2DonatePath(id, "success", { tx: query.tx }) : causeV2DonatePath(id, "amount", { amount: query.amount });
}

/** A donate amount from a link, kept only when it is a plain USD figure. */
export function causeV2DonateAmount(value: unknown) {
  return typeof value === "string" && AMOUNT.test(value) ? value : undefined;
}

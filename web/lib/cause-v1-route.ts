export const CAUSE_V1_MAX_ID = (1n << 64n) - 1n;

export function parseCauseV1Id(value: unknown, allowZero = false): bigint | null {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(value)) return null;
  const id = BigInt(value);
  return id < (allowZero ? 0n : 1n) || id > CAUSE_V1_MAX_ID ? null : id;
}

export type CauseV1DetailQuery = { tab?: string | string[]; donate?: string | string[]; rate?: string | string[]; report?: string | string[] };
export type CauseV1DonationStep = "amount" | "review" | "success";

export function causeV1DetailTab(value: CauseV1DetailQuery["tab"]) {
  switch (value) {
    case "activity": return "Activity";
    case "proof": return "Proof";
    case "reviews": return "Reviews";
    default: return "Story";
  }
}

export function causeV1DetailPath(id: string, query: CauseV1DetailQuery = {}) {
  const params = new URLSearchParams();
  const tab = causeV1DetailTab(query.tab);
  if (tab !== "Story") params.set("tab", tab.toLowerCase());
  if (query.donate === "1") params.set("donate", "1");
  if (query.rate === "1") params.set("rate", "1");
  if (query.report === "1") params.set("report", "1");
  const search = params.toString();
  // D4 and Cause v1 can have the same numeric ID.
  return `/cause/v1-${encodeURIComponent(id)}${search ? `?${search}` : ""}`;
}

/** Cause v1 keeps the explicit alias because legacy D4 causes can share its numeric ID. */
export function causeV1DonationPath(id: string, step: CauseV1DonationStep = "amount", query: { amount?: string; tx?: string } = {}) {
  const params = new URLSearchParams();
  if (query.amount) params.set("amount", query.amount);
  if (query.tx) params.set("tx", query.tx);
  const base = `${causeV1DetailPath(id)}/donate${step === "amount" ? "" : `/${step}`}`;
  const search = params.toString();
  return search ? `${base}?${search}` : base;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function causeV1DraftPath(draftId: string, step: number) {
  if (!UUID.test(draftId) || !Number.isInteger(step) || step < 1 || step > 5) return "/create";
  return `/create?draft=${encodeURIComponent(draftId)}&step=${step}`;
}

export function causeV1DraftReturnPath(value: string | null) {
  if (!value?.startsWith("/create?")) return null;
  const query = new URLSearchParams(value.slice(value.indexOf("?") + 1));
  const step = Number(query.get("step"));
  const draftId = query.get("draft");
  if (!draftId || !Number.isInteger(step)) return null;
  const path = causeV1DraftPath(draftId, step);
  if (path === "/create") return null;
  return query.get("version") === "v1" ? `${path}&version=v1` : path;
}

import "server-only";

import { Keypair, Networks, StrKey, WebAuth } from "@stellar/stellar-sdk";
import type { RampKind } from "@/lib/ramp";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact } from "@/lib/usdc";

/*
 * The payment partner behind Add money and Withdraw (lib/ramp.ts): the Stellar Development Foundation's public test
 * anchor. Testnet only. It moves real Testnet USDC, and its bank side is simulated. Everything about this partner stays in
 * this file (SEP-10 sign in, SEP-24 orders), so another partner takes its place by answering the same four calls.
 *
 * The partner's own page is a developer form that asks for a name and an email. Nobody sees it: completeOrder() fills it in
 * from here with made-up details. The partner learns a wallet address and an amount, nothing about the person.
 *
 * It moves no money and signs only the partner's sign-in challenge. What it answers is checked here and is never shown as
 * text; the sign-in token stays in this process's memory.
 */

const HOME_DOMAIN = "testanchor.stellar.org";
const ANCHOR = `https://${HOME_DOMAIN}`;
const FORM = "https://anchor-reference-server-testanchor.stellar.org";
/** Its SIGNING_KEY in /.well-known/stellar.toml, pinned: only this key may ask a wallet to sign in. */
const ANCHOR_KEY = "GCHLHDBOKG2JWMJQBTLSL5XG6NO7ESXI2TAQKZXCXWXB5WI2X6W233PR";
const USDC_ASSET = `stellar:${STELLAR_TESTNET_USDC.code}:${STELLAR_TESTNET_USDC.issuer}`;
const DOLLARS = "iso4217:USD";
const SAMPLE_PERSON = { name: "Sample", surname: "Person", email: "sample@example.com" };
const SAMPLE_BANK = { bank: "Sample Bank", account: "0000000000" };

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 64_000;
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[\w-]{1,1000}\.[\w-]{1,3000}\.[\w-]{1,1000}$/;
const HASH = /^[a-f0-9]{64}$/;
/** An unsigned 64-bit number, the only memo this partner uses. */
const MEMO_ID = /^(?:0|[1-9]\d{0,19})$/;
const MAX_U64 = 18_446_744_073_709_551_615n;

/** `refused`: the partner answered no, so the step did not happen. Otherwise nobody can say whether it did. */
export class RampPartnerError extends Error {
  constructor(readonly refused: boolean, step: string) { super(`The payment partner failed at: ${step}`); }
}

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

async function limitedJson(response: Response): Promise<unknown> {
  if (!response.body) return null;
  const reader = response.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("The answer is too large."); }
    text += decoder.decode(part.value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

/** One call to a fixed host. Null for an answer in the 400s; throws `refused: false` when there is no usable answer. */
async function ask(step: string, url: string, options: { token?: string; body?: unknown } = {}): Promise<{ status: number; body: Record<string, unknown> | null }> {
  try {
    const response = await fetch(url, {
      method: options.body === undefined ? "GET" : "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json", ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    if (response.status >= 500) throw new Error("The partner is down.");
    const body = await limitedJson(response);
    return { status: response.status, body: response.ok && object(body) ? body : null };
  } catch { throw new RampPartnerError(false, step); }
}

// ── Sign in (SEP-10) ─────────────────────────────────────────────────────────────────────────────────────────────

type Token = { value: string; until: number };
/** Per server instance: wallet address → its sign-in token. Never stored, logged or sent to a browser. */
const tokens = new Map<string, Token>();
const MAX_TOKENS = 500;
const TOKEN_MARGIN_MS = 60_000;

function expiryOf(token: string): number {
  try {
    const claims: unknown = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return object(claims) && typeof claims.exp === "number" ? claims.exp * 1000 : 0;
  } catch { return 0; }
}

/** The key of the wallet that signs in, opened only when there is no token yet. */
export type RampSigner = { address: string; secret: () => Promise<string> };

async function signIn({ address, secret }: RampSigner): Promise<string> {
  const asked = await ask("sign in", `${ANCHOR}/auth?account=${address}`);
  const challenge = asked.body?.transaction;
  if (typeof challenge !== "string" || challenge.length > 10_000 || asked.body?.network_passphrase !== Networks.TESTNET)
    throw new RampPartnerError(true, "sign in");
  let signed: string;
  try {
    // Sequence 0, only manageData, the partner's own signature, this network and these domains, not expired.
    const read = WebAuth.readChallengeTx(challenge, ANCHOR_KEY, Networks.TESTNET, HOME_DOMAIN, HOME_DOMAIN);
    if (read.clientAccountID !== address || read.memo !== null) throw new Error("This challenge is for another account.");
    const key = Keypair.fromSecret(await secret());
    if (key.publicKey() !== address) throw new Error("This key is another wallet's.");
    read.tx.sign(key);
    signed = read.tx.toXDR();
  } catch { throw new RampPartnerError(true, "sign in"); }
  const answer = await ask("sign in", `${ANCHOR}/auth`, { body: { transaction: signed } });
  const token = answer.body?.token;
  if (typeof token !== "string" || !TOKEN.test(token)) throw new RampPartnerError(true, "sign in");
  if (tokens.size >= MAX_TOKENS) tokens.delete(tokens.keys().next().value as string);
  tokens.set(address, { value: token, until: expiryOf(token) - TOKEN_MARGIN_MS });
  return token;
}

/** Asks as this wallet, signing in when needed, and once more when the partner no longer knows the token. */
async function askAs(signer: RampSigner, step: string, url: string, body?: unknown) {
  const kept = tokens.get(signer.address);
  if (kept && kept.until > Date.now()) {
    const answer = await ask(step, url, { token: kept.value, body });
    if (answer.status !== 401 && answer.status !== 403) return answer;
    tokens.delete(signer.address);
  }
  return ask(step, url, { token: await signIn(signer), body });
}

// ── Orders (SEP-24) ──────────────────────────────────────────────────────────────────────────────────────────────

/** "2.50": always two decimals. The partner rounds its fee to the number of decimals it is given. */
export function dollarsOf(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}

/** Makes an order. Nothing happens with it until completeOrder(): until then it never pays and can never be paid. */
export async function openOrder(signer: RampSigner, order: { kind: RampKind; cents: bigint; memo: string | null }): Promise<{ id: string; form: string }> {
  const answer = await askAs(signer, "new order", `${ANCHOR}/sep24/transactions/${order.kind}/interactive`, {
    asset_code: STELLAR_TESTNET_USDC.code, asset_issuer: STELLAR_TESTNET_USDC.issuer, account: signer.address,
    amount: dollarsOf(order.cents), lang: "en", ...(order.memo === null ? {} : { memo: order.memo, memo_type: "id" }),
  });
  const { id, url } = answer.body ?? {};
  if (typeof id !== "string" || !ORDER_ID.test(id) || typeof url !== "string") throw new RampPartnerError(true, "new order");
  let form: string | null = null;
  try {
    const query = new URL(url).searchParams;
    form = query.get("transaction_id") === id ? query.get("token") : null;
  } catch { /* Not an address: refused below. */ }
  if (form === null || !TOKEN.test(form)) throw new RampPartnerError(true, "new order");
  return { id, form };
}

/**
 * Fills in the partner's form for this order: from here on a deposit is on its way and a withdrawal can be paid. It is sent
 * once. `refused: false` means the form may have arrived: readOrder() tells.
 */
export async function completeOrder(form: string, order: { kind: RampKind; cents: bigint }): Promise<void> {
  const started = await ask("form", `${FORM}/start`, { token: form, body: {} }).catch(() => null);
  const session = started?.body?.sessionId;
  // Opening the form does nothing yet, so whatever went wrong there, the order was not filled in.
  if (typeof session !== "string" || !TOKEN.test(session)) throw new RampPartnerError(true, "form");
  const sent = await ask("form", `${FORM}/submit`, { token: session,
    body: { amount: dollarsOf(order.cents), ...SAMPLE_PERSON, ...(order.kind === "withdraw" ? SAMPLE_BANK : {}) } });
  // It answers 200 with a message for some refusals too.
  if (typeof sent.body?.sessionId !== "string") throw new RampPartnerError(true, "form");
}

/** What the partner says about an order. `waiting`: it has not said anything a person needs to act on. `unusable`: it asks
 *  for the USDC of a withdrawal in a way nobody should pay. `returned`: it says it sent that USDC back, all or a part, with
 *  the payment it names; that is its word only, and Stellar has to show it (lib/server/rampOrders.ts). */
export type PartnerAnswer =
  | { state: "incomplete" }
  | { state: "waiting" | "refused"; figures: PartnerFigures | null }
  | { state: "unusable"; figures: null }
  | { state: "returned"; figures: null; payment: PartnerReturn | null }
  | { state: "payable"; figures: PartnerFigures; account: string; memo: string }
  | { state: "completed"; figures: PartnerFigures | null; hash: string | null };
export type PartnerFigures = { payUnits: bigint; feeUnits: bigint; getUnits: bigint };
export type PartnerReturn = { hash: string; units: bigint };

const REFUSED = ["error", "expired", "refunded", "no_market", "too_small", "too_large"];

/** The figures, only when they add up and are in the assets this order is about. */
function figuresOf(row: Record<string, unknown>, kind: RampKind): PartnerFigures | null {
  const [payAsset, getAsset] = kind === "deposit" ? [DOLLARS, USDC_ASSET] : [USDC_ASSET, DOLLARS];
  const fee = object(row.fee_details) ? row.fee_details : {};
  const payUnits = usdcToUnitsExact(row.amount_in), feeUnits = usdcToUnitsExact(fee.total), getUnits = usdcToUnitsExact(row.amount_out);
  if (payUnits === null || feeUnits === null || getUnits === null || getUnits <= 0n || payUnits !== feeUnits + getUnits
    || row.amount_in_asset !== payAsset || row.amount_out_asset !== getAsset || fee.asset !== payAsset) return null;
  return { payUnits, feeUnits, getUnits };
}

/** The payments back that the partner names (SEP-24, the `refunds` object). */
const refundsOf = (row: Record<string, unknown>): unknown[] => object(row.refunds) && Array.isArray(row.refunds.payments) ? row.refunds.payments : [];

/** Whether it says USDC went back, also when it names an amount and no payment. */
const sentBack = (row: Record<string, unknown>) => refundsOf(row).length > 0
  || object(row.refunds) && (usdcToUnitsExact(row.refunds.amount_refunded) ?? 0n) > 0n;

/** The one Stellar payment that an order with USDC sent back names.
 *  ponytail: a return in several payments is left to the team; read every payment once a partner works that way. Today's test
 *  anchor never sends anything back. */
function returnOf(row: Record<string, unknown>): PartnerReturn | null {
  const payments = refundsOf(row);
  if (payments.length !== 1 || !object(payments[0])) return null;
  const { id, amount } = payments[0], units = usdcToUnitsExact(amount);
  return typeof id === "string" && HASH.test(id) && units !== null && units > 0n ? { hash: id, units } : null;
}

/** Reads one order as this wallet. Null when the partner does not know it, or answers something this app cannot read. */
export async function readOrder(signer: RampSigner, kind: RampKind, id: string): Promise<PartnerAnswer | null> {
  if (!ORDER_ID.test(id)) return null;
  const { body } = await askAs(signer, "order", `${ANCHOR}/sep24/transaction?id=${id}`);
  const row = body?.transaction;
  if (!object(row) || row.id !== id || row.kind !== (kind === "deposit" ? "deposit" : "withdrawal") || typeof row.status !== "string") return null;
  if (row.status === "incomplete") return { state: "incomplete" };
  const figures = figuresOf(row, kind);
  // SEP-24 also ends an order as `completed` when it paid out a part and sent the rest back: never a plain payout.
  if (kind === "withdraw" && (row.status === "refunded" || row.status === "completed" && sentBack(row))) return { state: "returned", figures: null, payment: returnOf(row) };
  if (REFUSED.includes(row.status)) return { state: "refused", figures };
  if (row.status === "completed") {
    const hash = row.stellar_transaction_id;
    return { state: "completed", figures, hash: typeof hash === "string" && HASH.test(hash) ? hash : null };
  }
  if (kind === "deposit" || row.status !== "pending_user_transfer_start") return { state: "waiting", figures };
  const { withdraw_anchor_account: account, withdraw_memo: memo, withdraw_memo_type: memoType } = row;
  if (account === undefined && memo === undefined) return { state: "waiting", figures };
  // Money goes only where this partner can match it: a plain account, a numeric memo and figures that add up.
  if (figures === null || typeof account !== "string" || !StrKey.isValidEd25519PublicKey(account) || account === signer.address
    || memoType !== "id" || typeof memo !== "string" || !MEMO_ID.test(memo) || BigInt(memo) > MAX_U64) return { state: "unusable", figures: null };
  return { state: "payable", figures, account, memo };
}

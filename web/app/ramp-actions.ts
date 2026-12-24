"use server";

import { randomBytes } from "node:crypto";
import { RAMP_CURRENCIES, RAMP_MAX_CENTS, RAMP_METHODS, RAMP_MIN_CENTS, type RampKind, type RampProblem, type RampRequest, type RampResult } from "@/lib/ramp";
import { noteActionFailure } from "@/lib/server/actionErrors";
import { completeOrder, openOrder, RampPartnerError, readOrder } from "@/lib/server/rampAnchor";
import {
  advanceRampOrder, canCancel, isOpen, isOrderId, moveRampOrder, PAY_WITHIN_MS, payable, payRampOrder, rampOrderOf, RampTableMissing, rampViewer,
  readOpenRampOrders, readRampOrder, readRampOrders, saveRampOrder, settleRampOrder, type RampRow,
} from "@/lib/server/rampOrders";
import { networkFeeSponsored } from "@/lib/server/stellar";
import { assertStellarTestnet, hasNetworkFeeBalance, readTestnetAccount, readTestnetFeeParameters, testnetUsdcBalance, usdcLineHeadroomUnits } from "@/lib/server/usdcWallet";
import { getAuthenticatedSigner, PASSKEY_WALLET_ONLY } from "@/lib/server/userWallet";

/*
 * Add money and Withdraw with local money (lib/ramp.ts). Prepare, Confirm, Reconcile: a withdrawal is prepared with the
 * partner's exact figures and paid only when the person approves those same figures; the order row carries it from there
 * (lib/server/rampOrders.ts). A deposit is approved on its review sheet before startRampDeposit() is called: it takes nothing
 * from the wallet. The bank side is simulated by the test partner.
 */

const DAY_MS = 24 * 60 * 60_000;
/** Orders the partner took on, per person in 24 hours. Every look at a withdrawal's exact figures is one. */
const DAILY: Record<RampKind, number> = { deposit: 5, withdraw: 20 };
/** Every row counts here, also the ones the partner never answered: nobody fills the table by tapping. */
const DAILY_ROWS = 50;
/** One US cent in seven-decimal units. */
const UNITS_PER_CENT = 100_000n;
const TRIES = 8;
const PAUSE_MS = 400;
const pause = () => new Promise(resolve => setTimeout(resolve, PAUSE_MS));

const no = (problem: RampProblem, row?: RampRow | null): RampResult => row ? { ok: false, problem, order: rampOrderOf(row) } : { ok: false, problem };
const yes = (row: RampRow): RampResult => ({ ok: true, order: rampOrderOf(row) });

function failure(action: string, error: unknown): RampResult {
  if (error instanceof RampTableMissing) return no("off");
  noteActionFailure(action, error);
  return no(error instanceof RampPartnerError ? "partner" : "unavailable");
}

/** The key that signs for this person, or why there is none. */
async function signerFor(ownerId: string, address: string): Promise<{ secret: string } | { problem: RampProblem }> {
  try {
    const signer = await getAuthenticatedSigner(ownerId);
    return signer.publicKey === address && !signer.demo ? { secret: signer.secret } : { problem: "unavailable" };
  } catch (error) { return { problem: error instanceof Error && error.message === PASSKEY_WALLET_ONLY ? "passkey" : "unavailable" }; }
}

/** Why this wallet can't take in (deposit) or pay (withdraw) this many units right now. */
async function walletProblem(kind: RampKind, address: string, units: bigint): Promise<RampProblem | null> {
  const [account] = await Promise.all([readTestnetAccount(address), assertStellarTestnet()]);
  if (!account) return "trustline";
  const line = testnetUsdcBalance(account);
  if (!line.trustline || !line.authorized) return "trustline";
  if (kind === "deposit") return (usdcLineHeadroomUnits(line) ?? 0n) >= units ? null : "trustline";
  if (BigInt(line.balanceUnits) < units) return "balance";
  return networkFeeSponsored() || hasNetworkFeeBalance(account, await readTestnetFeeParameters(), 1) ? null : "fee";
}

const openOrderOf = async (ownerId: string, kind: RampKind) => (await readOpenRampOrders(ownerId)).find(row => row.kind === kind) ?? null;

/** This request already made its order (the answer got lost, or it came twice): that one, as it stands now. */
const sameOrder = async (row: RampRow) => yes(await settleRampOrder(row).catch(() => row));

/** The order was given up or replaced on another device meanwhile: the one that is open now, or else this one as it ended. */
async function overtaken(row: RampRow): Promise<RampResult> {
  const open = await openOrderOf(row.ownerId, row.kind);
  return open ? no("open_order", open) : no("expired", await readRampOrder(row.id, row.ownerId));
}

async function newOrder(kind: RampKind, input: RampRequest): Promise<RampResult> {
  const viewer = await rampViewer();
  if (!viewer.ok) return no(viewer.problem);
  const { ownerId, address } = viewer;
  const currency = RAMP_CURRENCIES.find(known => known === input?.currency), method = input?.method;
  if (!currency || typeof method !== "string" || !RAMP_METHODS[kind][currency].includes(method)) return no("method");
  const cents = typeof input.cents === "string" && /^[1-9]\d{0,5}$/.test(input.cents) ? BigInt(input.cents) : 0n;
  if (cents < RAMP_MIN_CENTS || cents > RAMP_MAX_CENTS) return no("amount");
  const payUnits = cents * UNITS_PER_CENT, id = input.requestId;
  if (!isOrderId(id)) return no("unavailable");
  const before = await readRampOrder(id, ownerId);
  if (before) return sameOrder(before);

  const [key, problem] = await Promise.all([signerFor(ownerId, address), walletProblem(kind, address, payUnits)]);
  if ("problem" in key) return no(key.problem);
  if (problem) return no(problem);
  let open = await openOrderOf(ownerId, kind);
  if (open?.id === id) return sameOrder(open);
  if (open && !canCancel(open)) open = await settleRampOrder(open);
  if (open && isOpen(open) && !canCancel(open)) return no("open_order", open);
  // Read after the open one, so an order that ended a moment ago is counted, and so is one the partner is being asked for now.
  const today = (await readRampOrders(ownerId)).filter(row => Date.parse(row.createdAt) > Date.now() - DAY_MS);
  if (today.length >= DAILY_ROWS || today.filter(row => row.kind === kind && (row.partnerOrderId !== null || isOpen(row))).length >= DAILY[kind]) return no("daily_limit");
  // A new order replaces one that no money can move for yet.
  if (open && isOpen(open)) open = await moveRampOrder(open, { status: "cancelled" });
  if (open && isOpen(open)) return no("open_order", open);

  // Our own number goes with a deposit: at most 62 bits, because the partner reads it as a signed 64-bit number.
  const memo = kind === "deposit" ? ((randomBytes(8).readBigUInt64BE() >> 2n) + 1n).toString() : null;
  const row = await saveRampOrder({ id, ownerId, walletAddress: address, kind, currency, method, payUnits, memo });
  if (!row) {
    // This same request, another tap or another device was first. An id that is not free for any other reason says nothing.
    const mine = await readRampOrder(id, ownerId);
    if (mine) return sameOrder(mine);
    const other = await openOrderOf(ownerId, kind);
    return other ? no("open_order", other) : no("unavailable");
  }

  const signer = { address, secret: async () => key.secret };
  let order: Awaited<ReturnType<typeof openOrder>>;
  try { order = await openOrder(signer, { kind, cents, memo }); }
  catch (error) {
    // Without its form an order never moves money, so this one is over whatever the partner made of it.
    await moveRampOrder(row, { status: "failed" });
    return failure(`ramp ${kind}`, error);
  }
  // The partner's id is saved before the form is sent: from then on the order can always be asked about.
  const saved = await advanceRampOrder(row, { partner_order_id: order.id,
    ...(kind === "withdraw" ? { pay_by: new Date(Date.now() + PAY_WITHIN_MS).toISOString() } : {}) });
  if (!saved) return overtaken(row);
  try { await completeOrder(order.form, { kind, cents }); }
  catch (error) {
    // Nobody knows whether a deposit's form arrived: its own screen asks on. An unpaid withdrawal is simply over.
    if (kind === "deposit" && error instanceof RampPartnerError && !error.refused) return yes(saved);
    await moveRampOrder(saved, { status: "failed" });
    return failure(`ramp ${kind}`, error);
  }
  if (kind === "deposit") return yes(await settleRampOrder(saved).catch(() => saved));

  let current = saved;
  for (let tries = TRIES; tries > 0 && current.status === "started"; tries--) {
    current = await settleRampOrder(current).catch(() => current);
    if (current.status === "started" && tries > 1) await pause();
  }
  if (current.status === "review") return yes(current);
  if (current.status === "cancelled") return overtaken(current);
  if (current.status === "started") await moveRampOrder(current, { status: "cancelled" });
  return no("partner");
}

/** Add money: starts an order of `cents` US cents with the partner. The person already approved the review sheet. */
export async function startRampDeposit(input: RampRequest): Promise<RampResult> {
  try { return await newOrder("deposit", input); } catch (error) { return failure("ramp deposit", error); }
}

/** Withdraw, first half: the partner makes the order and answers its exact figures (stage `review`). No money moves. */
export async function prepareRampWithdraw(input: RampRequest): Promise<RampResult> {
  try { return await newOrder("withdraw", input); } catch (error) { return failure("ramp withdraw", error); }
}

/** Withdraw, second half: sends exactly the figures the person saw. `changed` when they are not the order's figures. */
export async function confirmRampWithdraw(input: { orderId: string; payUnits: string; getUnits: string }): Promise<RampResult> {
  let row: RampRow | null = null, paying = false;
  try {
    const viewer = await rampViewer();
    if (!viewer.ok) return no(viewer.problem);
    if (typeof input?.orderId !== "string") return no("expired");
    row = await readRampOrder(input.orderId, viewer.ownerId);
    if (!row || row.kind !== "withdraw" || row.walletAddress !== viewer.address) return no("expired");
    // Approved before (a second tap, another device, a lost answer): that payment is the one that counts.
    if (["sending", "sent", "done"].includes(row.status)) return yes(await settleRampOrder(row).catch(() => row!));
    if (row.status === "review" && !payable(row)) row = await moveRampOrder(row, { status: "expired" });
    if (row.status !== "review" || row.partnerOrderId === null) return no("expired", row);
    if (row.payUnits.toString() !== input.payUnits || row.getUnits?.toString() !== input.getUnits) return no("changed", row);

    const [key, problem] = await Promise.all([signerFor(viewer.ownerId, viewer.address), walletProblem("withdraw", viewer.address, row.payUnits)]);
    if ("problem" in key) return no(key.problem, row);
    if (problem) return no(problem, row);
    // The partner is asked once more, right before paying: it must still wait for this payment, at the same place.
    const { secret } = key, answer = await readOrder({ address: viewer.address, secret: async () => secret }, "withdraw", row.partnerOrderId);
    if (answer?.state !== "payable" || answer.account !== row.partnerAccount || answer.memo !== row.memo
      || answer.figures.payUnits !== row.payUnits || answer.figures.getUnits !== row.getUnits)
      return no("partner", await moveRampOrder(row, { status: "failed" }));
    paying = true;
    const paid = await payRampOrder(row, secret);
    if (paid.refused) return no(paid.refused, paid.row);
    // It was refused on Stellar, so nothing left the wallet: the same order can be approved again while there is time.
    if (paid.row.status === "review") return no("unavailable", paid.row);
    return isOpen(paid.row) || paid.row.status === "done" ? yes(paid.row) : no("expired", paid.row);
  } catch (error) {
    const result = failure("ramp withdraw", error);
    if (!paying || !row) return result;
    // The payment's hash is saved before it leaves, so an order that still waits for approval sent nothing. In any other case
    // nobody can say from here whether it left: the order's own screen finds out.
    const now = await readRampOrder(row.id, row.ownerId).catch(() => null);
    return now?.status === "review" ? no("unavailable", now) : no("unknown", now ?? row);
  }
}

/** Gives up an order that no money has moved for yet. */
export async function cancelRampOrder(orderId: string): Promise<RampResult> {
  try {
    const viewer = await rampViewer();
    if (!viewer.ok) return no(viewer.problem);
    const row = typeof orderId === "string" ? await readRampOrder(orderId, viewer.ownerId) : null;
    if (!row) return no("expired");
    const now = canCancel(row) ? await moveRampOrder(row, { status: "cancelled" }) : row;
    return isOpen(now) ? no("open_order", now) : yes(now);
  } catch (error) { return failure("ramp cancel", error); }
}

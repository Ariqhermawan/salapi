import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import type { PasskeyIssue } from "@/lib/i18n/passkey-wallet";
import { isLocalPreview } from "@/lib/local-preview";
import { passkeyLinkMessage, passkeyWalletOrigins } from "@/lib/passkey-wallet";
import { launchedCauseCount } from "@/lib/server/accountDeletion";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { noteActionFailure } from "@/lib/server/actionErrors";
import { arisanGatheringContract } from "@/lib/server/arisanGatherings";
import { rampOrderUnderWay } from "@/lib/server/rampOrders";
import { getAuthenticatedSigner } from "@/lib/server/userWallet";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import {
  addPasskeySignerAs, arisanRoomsV42Id, donationCampaignId, prepareMasterKeyOff, readContract, readPasskeyCustody, recurringCampaignId,
  removePasskeySignerAs, sc, smartSavingsId, submitMasterKeyOff,
} from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

// Moving a Salapi wallet to its owner's passkey (docs/noncustodial-wallet/DESIGN.md §4 and §7), allowlist only:
//   start   a link challenge bound to the owner, the wallet address, a nonce and an expiry;
//   link    the owner's new Turnkey key K signs the challenge on wallet.salapi.app, proving the owner holds K;
//   signer  step 1 on chain: K becomes the account's signer (signed with the key Salapi holds, at the owner's request);
//   master  step 2 on chain: K itself sets the master key's weight to 0;
//   done    once Horizon shows master weight 0 and K as the only signer above every threshold, custody becomes 'turnkey';
//   undo    any time before step 2: K leaves the account and the setup is forgotten.
// The address, balances, @username and history stay: the account is the same G. Every step can be asked again after a
// lost answer: it reads the saved row and the chain first, and writes only what is missing. A refusal is a code
// (lib/i18n/passkey-wallet.ts), which the page puts in the reader's language.

const LINK_TTL_MS = 15 * 60_000;
/** An add-signer transaction lives 120 seconds: only after this can one that never showed up no longer land. */
const SENT_MS = 150_000;
const SUB_ORG = /^[A-Za-z0-9-]{8,64}$/;
const SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;

export type PasskeyStage = "none" | "started" | "linked" | "signer_added" | "done";
export type PasskeyWalletStatus = {
  allowed: boolean; custody: "server" | "turnkey"; walletAddress: string; stage: PasskeyStage;
};
type Refused = { ok: false; issue: PasskeyIssue };
export type PasskeyStepResult = { ok: true; stage: PasskeyStage } | Refused;
const refuse = (issue: PasskeyIssue): Refused => ({ ok: false, issue });
/** A transaction that did not land: its own reason goes to the team's error log, the page gets a code. */
function unsent(step: string, result: { pending?: boolean; error?: string }): Refused {
  if (!result.pending) noteActionFailure(`passkey.${step}`, result.error);
  return refuse(result.pending ? "pending" : "failed");
}

/** NONCUSTODIAL_WALLET_MODE=allowlist and the owner's id in NONCUSTODIAL_WALLET_OWNERS (comma separated). Anything
 *  else, including unset, is off: no one sees or reaches the move. */
export function passkeyWalletAllowed(ownerId: string | null, env: Record<string, string | undefined> = process.env): boolean {
  if (!ownerId || (env.NONCUSTODIAL_WALLET_MODE ?? "").trim() !== "allowlist") return false;
  return (env.NONCUSTODIAL_WALLET_OWNERS ?? "").split(",").map(value => value.trim()).filter(Boolean).includes(ownerId);
}

type Owner = { ownerId: string; address: string };
type WalletRow = { custody: string; signer_public_key: string | null; username: string | null };
type SetupRow = { wallet_address: string; link_nonce: string; link_expires_at: string; signer_public_key: string | null;
  turnkey_sub_org_id: string | null; stage: Exclude<PasskeyStage, "none">; updated_at: string };
type State = { owner: Owner; wallet: WalletRow; setup: SetupRow | null };

const setups = () => createSupabaseAdmin().from("passkey_wallet_setups");
const now = () => new Date().toISOString();

/** The signed-in owner, their wallet and how far its move is, or why it can't be read. */
async function readState(): Promise<State | Refused> {
  if (isLocalPreview || !supabaseAdminConfigured()) return refuse("unavailable");
  const account = await readAccountWallet();
  if (!account.ok) return refuse(account.code === "guest" ? "signin" : "unavailable");
  const owner = { ownerId: account.ownerId, address: account.address };
  const [wallet, setup] = await Promise.all([
    createSupabaseAdmin().from("wallets").select("custody, signer_public_key, public_key, username").eq("user_id", owner.ownerId).maybeSingle(),
    setups().select("wallet_address, link_nonce, link_expires_at, signer_public_key, turnkey_sub_org_id, stage, updated_at")
      .eq("owner_id", owner.ownerId).maybeSingle(),
  ]);
  if (wallet.error || setup.error || wallet.data?.public_key !== owner.address) return refuse("unavailable");
  return { owner, wallet: wallet.data as WalletRow,
    setup: setup.data && setup.data.wallet_address === owner.address ? setup.data as SetupRow : null };
}

/** The end of the move, read from Horizon and saved: "done", or why it is not. Asked by the last step and by every status
 *  read of a wallet that is one step away, so a step 2 whose answer was lost finishes by itself. */
async function settle({ owner, setup }: State): Promise<"done" | "open" | PasskeyIssue> {
  if (!setup?.signer_public_key || !setup.turnkey_sub_org_id || (setup.stage !== "signer_added" && setup.stage !== "done")) return "open";
  const custody = await readPasskeyCustody(owner.address, setup.signer_public_key);
  if (!custody) return "account_unread";
  if (custody.masterWeight !== 0) return "open";
  if (custody.signerWeight < 1 || custody.signerWeight < custody.maxThreshold || custody.otherSigners !== 0) return "other_signer";
  const moved = await createSupabaseAdmin().from("wallets")
    .update({ custody: "turnkey", signer_public_key: setup.signer_public_key, turnkey_sub_org_id: setup.turnkey_sub_org_id })
    .eq("user_id", owner.ownerId).eq("public_key", owner.address).select("user_id").maybeSingle();
  if (moved.error || !moved.data) return "unavailable";
  await setups().update({ stage: "done", updated_at: now() }).eq("owner_id", owner.ownerId).eq("signer_public_key", setup.signer_public_key);
  return "done";
}

export async function passkeyWalletStatus(): Promise<({ ok: true } & PasskeyWalletStatus) | Refused> {
  const state = await readState();
  if ("ok" in state) return state;
  const { owner, wallet, setup } = state;
  const moved = wallet.custody === "turnkey" || await settle(state) === "done";
  return { ok: true, allowed: passkeyWalletAllowed(owner.ownerId), custody: moved ? "turnkey" : "server", walletAddress: owner.address,
    stage: moved ? "done" : setup?.stage ?? "none" };
}

/** Whether the wallet's own page answers, so Security never offers a door that leads nowhere. Asked for an account that
 *  may use it, and kept for a while on this server. */
let page: { up: boolean; until: number } | null = null;
export async function passkeyPageReachable(): Promise<boolean> {
  if (page && page.until > Date.now()) return page.up;
  let up = false;
  try {
    const answer = await fetch(`${passkeyWalletOrigins().wallet}/sign`, { method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(2_000) });
    // Our own page and no parking page: only proxy.ts sends this policy.
    up = answer.status === 200 && (answer.headers.get("permissions-policy") ?? "").includes("publickey-credentials-get");
  } catch { up = false; }
  page = { up, until: Date.now() + (up ? 5 : 1) * 60_000 };
  return up;
}

const held = (units: unknown): boolean => {
  if (typeof units !== "bigint") throw new Error("An amount on Stellar could not be read.");
  return units > 0n;
};

/** Money in a contract that only Salapi's key can move for this wallet today: a savings goal, an Arisan room, or an old
 *  campaign (D4 and recurring) they run and can still pay out. Throws when any of it can't be read.
 *  ponytail: reads every Arisan room and every old campaign, a few dozen and none added; index them by wallet if that grows. */
async function moneyElsewhere(address: string): Promise<PasskeyIssue | null> {
  const read = (contract: string, method: string, ...args: Array<ReturnType<typeof sc.addr>>) => readContract(contract, method, args, 8_000);
  const savings = async () => {
    const contract = smartSavingsId();
    if (!contract) return false;
    try { return held((await read(contract, "goal_of", sc.addr(address)) as { saved?: unknown } | null)?.saved); }
    catch (error) {
      // Contract Error #5 is this contract's NoGoal; anything else is a read that failed.
      if (error instanceof Error && /Error\(Contract,\s*#?5\)/i.test(error.message)) return false;
      throw error;
    }
  };
  const arisan = async (contract: string) => {
    const count = await read(contract, "room_count");
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) throw new Error("The Arisan rooms could not be read.");
    return (await Promise.all(Array.from({ length: count }, async (_, index) => {
      const room = sc.u32(index + 1);
      if (!held(await read(contract, "locked_of", room, sc.addr(address)))) return false;
      const status = (await read(contract, "get_room", room) as { status?: unknown } | null)?.status;
      return !["Done", "Dissolved"].includes(String(status)); // over: the contract has already paid its members
    }))).includes(true);
  };
  const campaigns = async (contract: string | null) => {
    if (!contract) throw new Error("An old campaign contract is not configured.");
    const now = BigInt(Math.floor(Date.now() / 1000));
    for (let before = 0n; ;) {
      const page = await read(contract, "campaigns", sc.u64(before), sc.u32(10));
      if (!Array.isArray(page)) throw new Error("The old campaigns could not be read.");
      for (const campaign of page as Array<{ id?: unknown; escrow?: unknown; approvals?: unknown; config?: { creator?: unknown; review_deadline?: unknown } }>) {
        const { id, escrow, approvals, config } = campaign ?? {};
        if (typeof id !== "bigint" || id < 1n || (before > 0n && id >= before) || typeof config?.creator !== "string"
          || typeof config.review_deadline !== "bigint" || !Array.isArray(approvals)) throw new Error("An old campaign could not be read.");
        before = id;
        // Past its review date without two approvals, only its donors can take the money back.
        if (held(escrow) && config.creator === address && (now < config.review_deadline || approvals.length >= 2)) return true;
      }
      if (page.length < 10) return false;
    }
  };
  const rooms = [...new Set([arisanGatheringContract("upfront"), arisanGatheringContract("installments"), arisanGatheringContract("scheduled"), arisanRoomsV42Id()])];
  const [saved, joined, ran] = await Promise.all([savings(),
    Promise.all(rooms.map(contract => contract ? arisan(contract) : false)),
    Promise.all([donationCampaignId(), recurringCampaignId()].map(campaigns))]);
  return saved ? "savings" : joined.includes(true) ? "arisan" : ran.includes(true) ? "old_campaign" : null;
}

/** Allowed owner with a server wallet that can live without Salapi's key: the move may go on. Asked again before each
 *  step, the last one above all. */
async function movable(): Promise<State | Refused> {
  const state = await readState();
  if ("ok" in state) return state;
  const { owner, wallet } = state;
  if (!passkeyWalletAllowed(owner.ownerId)) return refuse("not_allowed");
  if (wallet.custody === "turnkey") return refuse("changed");
  // Every organizer step (launch, proof, claim, withdraw) is signed on the server with the key the move switches off.
  // ponytail: a cause that is closed and paid out blocks the move too; ask its contract if that ever matters.
  if (await launchedCauseCount(createSupabaseAdmin(), owner.ownerId) > 0) return refuse("organizer");
  // Turning USDC on needs that key as well.
  try {
    const account = await readTestnetAccount(owner.address);
    if (!account || !testnetUsdcBalance(account).authorized) return refuse("usdc_off");
    const elsewhere = await moneyElsewhere(owner.address);
    if (elsewhere) return refuse(elsewhere);
    // Last, because the reads above take a while: such an order is finished with the key Salapi holds.
    if (await rampOrderUnderWay(owner.ownerId)) return refuse("local_order");
  } catch { return refuse("account_unread"); }
  return state;
}

/** start: the link challenge for K to sign. A passkey already linked is kept: it may be on chain, so only undo drops it. */
export async function startPasskeySetup(): Promise<{ ok: true; stage: PasskeyStage; userId: string; walletAddress: string; nonce: string; expiresAt: string; handle: string | null } | Refused> {
  const state = await movable();
  if ("ok" in state) return state;
  const { owner, wallet, setup } = state;
  const answer = (stage: PasskeyStage, nonce: string, expiresAt: string) => ({ ok: true as const, stage, userId: owner.ownerId,
    walletAddress: owner.address, nonce, expiresAt, handle: wallet.username });
  if (setup && setup.stage !== "started") return answer(setup.stage, setup.link_nonce, setup.link_expires_at);
  const nonce = randomBytes(32).toString("hex"), expiresAt = new Date(Date.now() + LINK_TTL_MS).toISOString();
  const fresh = { link_nonce: nonce, link_expires_at: expiresAt, updated_at: now() };
  // Never over a row another window has just linked: the update asks for the stage, the insert for no row at all.
  const { data, error } = setup
    ? await setups().update(fresh).eq("owner_id", owner.ownerId).eq("stage", "started").select("owner_id").maybeSingle()
    : await setups().insert({ owner_id: owner.ownerId, wallet_address: owner.address, stage: "started", ...fresh }).select("owner_id").maybeSingle();
  if (error?.code === "23505" || (!error && !data)) return refuse("changed");
  return error ? refuse("unavailable") : answer("started", nonce, expiresAt);
}

/** link: K's signature over the challenge's sha256, made on wallet.salapi.app. */
export async function linkPasskeySetup(input: { signer: unknown; subOrgId: unknown; signature: unknown }): Promise<PasskeyStepResult> {
  const state = await movable();
  if ("ok" in state) return state;
  const { owner, setup } = state;
  if (!setup || setup.stage !== "started") return refuse("changed");
  if (Date.parse(setup.link_expires_at) <= Date.now()) return refuse("expired");
  const { signer, subOrgId, signature } = input;
  if (typeof signer !== "string" || !StrKey.isValidEd25519PublicKey(signer) || signer === owner.address
    || typeof subOrgId !== "string" || !SUB_ORG.test(subOrgId) || typeof signature !== "string" || !SIGNATURE.test(signature))
    return refuse("wrong_passkey");
  const digest = createHash("sha256").update(passkeyLinkMessage({ userId: owner.ownerId, walletAddress: owner.address,
    nonce: setup.link_nonce, expiresAt: setup.link_expires_at })).digest();
  let verified = false;
  try { verified = Keypair.fromPublicKey(signer).verify(digest, Buffer.from(signature, "base64")); } catch { verified = false; }
  // The other likely reason than a wrong key: another window asked for a newer challenge after this one was signed.
  if (!verified) return refuse("expired");
  // updated_at is when the signer step was last sent (undo waits for that one): never yet.
  const { data, error } = await setups()
    .update({ signer_public_key: signer, turnkey_sub_org_id: subOrgId, stage: "linked", updated_at: new Date(0).toISOString() })
    .eq("owner_id", owner.ownerId).eq("wallet_address", owner.address).eq("stage", "started").eq("link_nonce", setup.link_nonce)
    .select("owner_id").maybeSingle();
  if (error) return refuse("unavailable");
  return data ? { ok: true, stage: "linked" } : refuse("changed");
}

/** signer: step 1 on chain. Idempotent: an account that already lists K with weight 1 moves on without a write. */
export async function addPasskeySigner(): Promise<PasskeyStepResult> {
  const state = await movable();
  if ("ok" in state) return state;
  const { owner, setup } = state;
  const key = setup?.signer_public_key;
  if (!key || (setup.stage !== "linked" && setup.stage !== "signer_added")) return refuse("changed");
  const custody = await readPasskeyCustody(owner.address, key);
  if (!custody) return refuse("account_unread");
  if (custody.otherSigners !== 0) return refuse("other_signer");
  const row = () => setups().update({ updated_at: now() }).eq("owner_id", owner.ownerId).eq("signer_public_key", key);
  let hash: string | undefined;
  if (custody.signerWeight < 1) {
    // Marked before it is sent, on this very key: undo waits for it, and a setup undone meanwhile sends nothing.
    const marked = await row().in("stage", ["linked", "signer_added"]).select("owner_id").maybeSingle();
    if (marked.error) return refuse("unavailable");
    if (!marked.data) return refuse("changed");
    const signer = await getAuthenticatedSigner(owner.ownerId);
    if (signer.demo || signer.publicKey !== owner.address) return refuse("unavailable");
    const result = await addPasskeySignerAs(signer.secret, key);
    if (!result.ok) return unsent("signer", result);
    hash = result.hash;
  }
  const { data, error } = await setups()
    .update({ stage: "signer_added", ...(hash ? { signer_transaction_hash: hash } : {}), updated_at: now() })
    .eq("owner_id", owner.ownerId).eq("signer_public_key", key).select("owner_id").maybeSingle();
  // On chain either way: asking again reads it there and only saves.
  return error || !data ? refuse("unavailable") : { ok: true, stage: "signer_added" };
}

/** master (prepare): the master-off transaction for K to sign on wallet.salapi.app, only while the account lists K and no
 *  other key beside Salapi's: after it, whatever is listed is all there is. */
export async function preparePasskeyMasterOff(): Promise<{ ok: true; transactionXdr: string; signer: string; subOrgId: string } | Refused> {
  const state = await movable();
  if ("ok" in state) return state;
  const { owner, setup } = state;
  if (setup?.stage !== "signer_added" || !setup.signer_public_key || !setup.turnkey_sub_org_id) return refuse("changed");
  const custody = await readPasskeyCustody(owner.address, setup.signer_public_key);
  if (!custody) return refuse("account_unread");
  if (custody.masterWeight === 0) return refuse(await settle(state) === "done" ? "changed" : "account_unread");
  if (custody.otherSigners !== 0) return refuse("other_signer");
  if (custody.signerWeight < 1 || custody.signerWeight < custody.maxThreshold) {
    // Horizon a moment behind the step just sent, or a passkey taken off the account again: back to step 1 for that one.
    if (Date.now() - Date.parse(setup.updated_at) < SENT_MS) return refuse("pending");
    await setups().update({ stage: "linked", updated_at: now() }).eq("owner_id", owner.ownerId)
      .eq("signer_public_key", setup.signer_public_key).eq("stage", "signer_added");
    return refuse("changed");
  }
  const prepared = await prepareMasterKeyOff(owner.address);
  return prepared.ok ? { ok: true, transactionXdr: prepared.transactionXdr, signer: setup.signer_public_key, subOrgId: setup.turnkey_sub_org_id }
    : refuse("account_unread");
}

/** master (submit) and done: sends step 2 with K's signature, then reads Horizon before custody changes. A step 2
 *  already on chain (a lost answer) finishes on the read alone, without sending anything again. */
export async function finishPasskeyMasterOff(input: { transactionXdr: unknown; signature: unknown }): Promise<PasskeyStepResult> {
  const read = await readState();
  if ("ok" in read) return read;
  if (read.wallet.custody === "turnkey" || await settle(read) === "done") return { ok: true, stage: "done" };
  const state = await movable();
  if ("ok" in state) return state;
  const { owner, setup } = state;
  if (setup?.stage !== "signer_added" || !setup.signer_public_key) return refuse("changed");
  if (typeof input.transactionXdr !== "string" || typeof input.signature !== "string" || !SIGNATURE.test(input.signature)) return refuse("wrong_passkey");
  const result = await submitMasterKeyOff(input.transactionXdr, { account: owner.address, signer: setup.signer_public_key, signature: input.signature });
  if (!result.ok) return unsent("master", result);
  await setups().update({ master_transaction_hash: result.hash }).eq("owner_id", owner.ownerId).eq("signer_public_key", setup.signer_public_key);
  // Horizon can be a moment behind: the status read finishes it then.
  return await settle(state) === "done" ? { ok: true, stage: "done" } : refuse("pending");
}

/** undo: before step 2 the owner may stop. K leaves the account first, then the setup is forgotten; also for an owner no
 *  longer on the allowlist, who could otherwise neither finish nor go back. */
export async function undoPasskeySetup(): Promise<PasskeyStepResult> {
  const state = await readState();
  if ("ok" in state) return state;
  const { owner, wallet, setup } = state;
  if (wallet.custody === "turnkey" || await settle(state) === "done") return refuse("too_late");
  if (!setup) return { ok: true, stage: "none" };
  const key = setup.signer_public_key;
  if (key) {
    const custody = await readPasskeyCustody(owner.address, key);
    if (!custody) return refuse("account_unread");
    if (custody.masterWeight === 0) return refuse("too_late");
    if (custody.signerWeight > 0) {
      const signer = await getAuthenticatedSigner(owner.ownerId);
      if (signer.demo || signer.publicKey !== owner.address) return refuse("unavailable");
      const result = await removePasskeySignerAs(signer.secret, key);
      if (!result.ok) return unsent("undo", result);
    } else if (Date.now() - Date.parse(setup.updated_at) < SENT_MS) return refuse("pending");
  }
  // Only the row as it was read: a step sent from another window since then has marked it.
  const { data, error } = await setups().delete().eq("owner_id", owner.ownerId).eq("updated_at", setup.updated_at).select("owner_id").maybeSingle();
  if (error) return refuse("unavailable");
  return data ? { ok: true, stage: "none" } : refuse("changed");
}

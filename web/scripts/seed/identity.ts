// The request-bound identity modules, replaced for a script run. In the app these read the signed-in account from the
// Supabase cookie session; here each account is resolved once (registry username → custodial wallet row) and every
// pipeline step sees that owner. Intents keep the app's single-use, wallet-bound, expiring semantics but live in this
// process: a script prepares and confirms in one run, so no browser can replay them.
//
// Two shapes share one implementation:
// - createSeedIdentity(organizer, signer): one fixed account for the whole run (the pack runner's organizer).
// - createSwitchableSeedIdentity(): one module set whose current actor is chosen per action with withActor(actor, fn),
//   so a single loader can act as any synthetic account (organizer, donor, rater, follower). Switching is refused while
//   another actor's action is running, an intent is bound to the actor that prepared it, and an intent left unconsumed
//   when withActor returns is discarded (nothing was signed for it), so it can never be confirmed by the next actor.
import { randomUUID } from "node:crypto";

export type SeedOrganizer = { ownerId: string; address: string; username: string };
export type SeedSigner = { publicKey: string; secret: string; demo: false };
export type SeedActor = SeedOrganizer & { signer: () => Promise<SeedSigner> };

type Intent = {
  id: string; action: string; ownerId: string; walletAddress: string; payload: unknown;
  transactionXdr: string; feeStroops: string; expiresAt: string; summaryWallet: string;
};

const INTENT_TTL_MS = 10 * 60 * 1000;

/** The three replaced modules, reading whichever actor `current()` returns. */
function identityModules(current: () => SeedActor | null, intents: Map<string, Intent>) {
  const wallet = () => {
    const actor = current();
    if (!actor) throw new Error("No seed actor is set for this action.");
    return { ok: true as const, ownerId: actor.ownerId, address: actor.address };
  };

  const confirmationIntent = {
    async getConfirmationWallet() { return wallet(); },
    async createConfirmationIntent(input: { action: string; payload: unknown; transactionXdr: string; feeStroops: string;
      expectedWallet?: { ownerId: string; address: string } }) {
      const owner = wallet();
      if (input.expectedWallet && (input.expectedWallet.ownerId !== owner.ownerId || input.expectedWallet.address !== owner.address))
        throw new Error("Your account wallet changed. Review the action again.");
      if (typeof input.transactionXdr !== "string" || input.transactionXdr.length > 128_000 || !/^[1-9]\d{0,15}$/.test(input.feeStroops))
        throw new Error("The transaction could not be prepared safely. Review it again.");
      const payloadJson = JSON.stringify(input.payload);
      if (payloadJson === undefined || payloadJson.length > 24_000) throw new Error("The action is too large to confirm safely.");
      const intent: Intent = { id: randomUUID(), action: input.action, ownerId: owner.ownerId, walletAddress: owner.address,
        payload: JSON.parse(payloadJson), transactionXdr: input.transactionXdr, feeStroops: input.feeStroops,
        expiresAt: new Date(Date.now() + INTENT_TTL_MS).toISOString(), summaryWallet: owner.address };
      intents.set(intent.id, intent);
      return intent;
    },
    async consumeConfirmationIntent(id: string, action: string) {
      const owner = wallet();
      const intent = intents.get(id);
      intents.delete(id);
      if (!intent || intent.action !== action || Date.parse(intent.expiresAt) <= Date.now()
        || intent.ownerId !== owner.ownerId || intent.walletAddress !== owner.address)
        throw new Error("This confirmation expired or was already used. Review the action again.");
      return intent;
    },
    async cancelConfirmationIntent(id: unknown, action: string) {
      const actor = current();
      const intent = typeof id === "string" ? intents.get(id) : undefined;
      if (!actor || !intent || intent.action !== action || intent.ownerId !== actor.ownerId) return false;
      intents.delete(intent.id);
      return true;
    },
  };

  const userWallet = {
    async getAuthenticatedSigner(expectedOwnerId?: string) {
      const actor = current();
      if (!actor) throw new Error("No seed actor is set for this action.");
      if (expectedOwnerId !== undefined && expectedOwnerId !== actor.ownerId)
        throw new Error("Your authenticated account changed. Review the transaction again.");
      const resolved = await actor.signer();
      if (resolved.publicKey !== actor.address) throw new Error("Saved wallet identity mismatch. Signer actions are blocked.");
      return resolved;
    },
  };

  const accountWallet = {
    async readAccountWallet() {
      const actor = current();
      return actor ? { ok: true as const, ownerId: actor.ownerId, address: actor.address } : { ok: false as const, code: "guest" as const };
    },
  };

  return {
    "lib/server/confirmationIntent": confirmationIntent,
    "lib/server/userWallet": userWallet,
    "lib/server/accountWallet": accountWallet,
  };
}

export type SeedIdentity = { overrides: Record<string, unknown>; pendingIntents: () => number };

/** One fixed account for every action of the run. */
export function createSeedIdentity(organizer: SeedOrganizer, signer: () => Promise<SeedSigner>): SeedIdentity {
  const intents = new Map<string, Intent>();
  const actor: SeedActor = { ...organizer, signer };
  return { overrides: identityModules(() => actor, intents), pendingIntents: () => intents.size };
}

export type SwitchableSeedIdentity = SeedIdentity & {
  /** Run `fn` as `actor`: every app module sees this account until `fn` settles. */
  withActor<T>(actor: SeedActor, fn: () => Promise<T>): Promise<T>;
  current(): SeedOrganizer | null;
};

/** One module set for many accounts; the actor is chosen per action and never changes while an action runs. */
export function createSwitchableSeedIdentity(): SwitchableSeedIdentity {
  const intents = new Map<string, Intent>();
  let actor: SeedActor | null = null;
  return {
    overrides: identityModules(() => actor, intents),
    pendingIntents: () => intents.size,
    current: () => actor ? { ownerId: actor.ownerId, address: actor.address, username: actor.username } : null,
    async withActor<T>(next: SeedActor, fn: () => Promise<T>): Promise<T> {
      if (actor) throw new Error(`@${actor.username} is still acting; refusing to switch to @${next.username}.`);
      if (intents.size) throw new Error("A confirmation intent is still open; refusing to switch accounts.");
      if (!next || typeof next.ownerId !== "string" || typeof next.address !== "string" || typeof next.signer !== "function")
        throw new Error("The seed actor is incomplete.");
      actor = next;
      try { return await fn(); }
      finally {
        // An intent prepared but never confirmed signed nothing; dropping it keeps it from reaching the next actor.
        intents.clear();
        actor = null;
      }
    },
  };
}

// The request-bound identity modules, replaced for a script run. In the app these read the organizer from the
// Supabase cookie session; here the organizer is resolved once (registry username → custodial wallet row) and
// every pipeline step sees that single owner. Intents keep the app's single-use, wallet-bound, expiring
// semantics but live in this process: a script prepares and confirms in one run, so no browser can replay them.
import { randomUUID } from "node:crypto";

export type SeedOrganizer = { ownerId: string; address: string; username: string };
export type SeedSigner = { publicKey: string; secret: string; demo: false };

type Intent = {
  id: string; action: string; ownerId: string; walletAddress: string; payload: unknown;
  transactionXdr: string; feeStroops: string; expiresAt: string; summaryWallet: string;
};

const INTENT_TTL_MS = 10 * 60 * 1000;

export function createSeedIdentity(organizer: SeedOrganizer, signer: () => Promise<SeedSigner>) {
  const intents = new Map<string, Intent>();
  const wallet = { ok: true as const, ownerId: organizer.ownerId, address: organizer.address };

  const confirmationIntent = {
    async getConfirmationWallet() { return wallet; },
    async createConfirmationIntent(input: { action: string; payload: unknown; transactionXdr: string; feeStroops: string;
      expectedWallet?: { ownerId: string; address: string } }) {
      if (input.expectedWallet && (input.expectedWallet.ownerId !== wallet.ownerId || input.expectedWallet.address !== wallet.address))
        throw new Error("Your account wallet changed. Review the action again.");
      if (typeof input.transactionXdr !== "string" || input.transactionXdr.length > 128_000 || !/^[1-9]\d{0,15}$/.test(input.feeStroops))
        throw new Error("The transaction could not be prepared safely. Review it again.");
      const payloadJson = JSON.stringify(input.payload);
      if (payloadJson === undefined || payloadJson.length > 24_000) throw new Error("The action is too large to confirm safely.");
      const intent: Intent = { id: randomUUID(), action: input.action, ownerId: wallet.ownerId, walletAddress: wallet.address,
        payload: JSON.parse(payloadJson), transactionXdr: input.transactionXdr, feeStroops: input.feeStroops,
        expiresAt: new Date(Date.now() + INTENT_TTL_MS).toISOString(), summaryWallet: wallet.address };
      intents.set(intent.id, intent);
      return intent;
    },
    async consumeConfirmationIntent(id: string, action: string) {
      const intent = intents.get(id);
      intents.delete(id);
      if (!intent || intent.action !== action || Date.parse(intent.expiresAt) <= Date.now())
        throw new Error("This confirmation expired or was already used. Review the action again.");
      return intent;
    },
    async cancelConfirmationIntent(id: unknown, action: string) {
      const intent = typeof id === "string" ? intents.get(id) : undefined;
      if (!intent || intent.action !== action) return false;
      intents.delete(intent.id);
      return true;
    },
  };

  const userWallet = {
    async getAuthenticatedSigner(expectedOwnerId?: string) {
      if (expectedOwnerId !== undefined && expectedOwnerId !== organizer.ownerId)
        throw new Error("Your authenticated account changed. Review the transaction again.");
      const resolved = await signer();
      if (resolved.publicKey !== organizer.address) throw new Error("Saved wallet identity mismatch. Signer actions are blocked.");
      return resolved;
    },
  };

  const accountWallet = { async readAccountWallet() { return wallet; } };

  return {
    overrides: {
      "lib/server/confirmationIntent": confirmationIntent,
      "lib/server/userWallet": userWallet,
      "lib/server/accountWallet": accountWallet,
      // The shared copies of the public lists belong to the running app, which reads them again within 60 s by itself.
      "lib/server/publicCatalogSnapshot": { dropCatalogSnapshots() {}, publicCatalogSnapshot: (_key: string[], read: unknown) => read },
      // Nor is the shared answer about people's photos read here: the seed shows nobody's face.
      "lib/server/sharedAccountPhoto": { sharedAccountPhotoVersion: async () => null },
      // No cookies here: a module that asks who is signed in some other way stops instead of acting as nobody.
      "lib/supabase/server": { async createSupabaseServer() { throw new Error("The seed has no browser session; override the module that reads it."); } },
    },
    pendingIntents: () => intents.size,
  };
}

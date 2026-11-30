import "server-only";
import { randomBytes } from "node:crypto";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { createArisanCommitment } from "./arisanCommitment";
import { decryptSecret, encryptSecret } from "./walletCrypto";

export type V42DrawSecret = { commitment: Buffer; secret: Buffer };
type SecretScope = { contractId: string; roomId: number; round: number; signer: string };
const TABLE = "arisan_v42_draw_secrets";
function associatedData(scope: SecretScope): string {
  return `salapi:arisan:v42:draw-secret:v1:${scope.contractId}:${scope.roomId}:${scope.round}:${scope.signer}`;
}

function safeScope(value: SecretScope) {
  return /^[C][A-Z2-7]{55}$/.test(value.contractId)
    && Number.isSafeInteger(value.roomId) && value.roomId >= 1 && value.roomId <= 0xffff_ffff
    && Number.isSafeInteger(value.round) && value.round >= 1 && value.round <= 20
    && /^[G][A-Z2-7]{55}$/.test(value.signer);
}

/**
 * Create or recover the one commitment for this signer and round. The secret
 * never leaves this server module; retries reuse the original ciphertext so
 * a visible on-chain commitment can never be replaced with a reroll.
 */
export async function getOrCreateV42DrawSecret(
  scope: SecretScope,
): Promise<V42DrawSecret | null> {
  if (!safeScope(scope) || !supabaseAdminConfigured()) return null;
  try {
    const candidate = randomBytes(32);
    const candidateCommitment = createArisanCommitment({
      contractId: scope.contractId,
      roomId: scope.roomId,
      round: scope.round,
      participant: scope.signer,
      secret: candidate,
    });
    const saved = await createSupabaseAdmin().rpc("arisan_v42_draw_secret_get_or_create", {
      p_contract: scope.contractId,
      p_room: scope.roomId,
      p_round: scope.round,
      p_signer: scope.signer,
      p_commitment: candidateCommitment.toString("hex"),
      p_secret_cipher: encryptSecret(candidate.toString("base64"), associatedData(scope)),
    });
    const row = saved.data as { commitment?: unknown; secret_cipher?: unknown } | null;
    if (saved.error || !row || typeof row.commitment !== "string" || !/^[0-9a-f]{64}$/.test(row.commitment)
      || typeof row.secret_cipher !== "string") return null;
    const secret = Buffer.from(decryptSecret(row.secret_cipher, associatedData(scope)), "base64");
    if (secret.length !== 32) return null;
    const commitment = createArisanCommitment({
      contractId: scope.contractId,
      roomId: scope.roomId,
      round: scope.round,
      participant: scope.signer,
      secret,
    });
    if (commitment.toString("hex") !== row.commitment) return null;
    return { commitment, secret };
  } catch {
    return null;
  }
}

/** Read a previously pinned secret for the atomic on-chain draw reveal. */
export async function readV42DrawSecret(scope: SecretScope): Promise<V42DrawSecret | null> {
  if (!safeScope(scope) || !supabaseAdminConfigured()) return null;
  try {
    const { data, error } = await createSupabaseAdmin().from(TABLE)
      .select("commitment,secret_cipher")
      .eq("contract_id", scope.contractId)
      .eq("room_id", scope.roomId)
      .eq("round", scope.round)
      .eq("signer_wallet", scope.signer)
      .maybeSingle();
    if (error || !data || typeof data.commitment !== "string" || !/^[0-9a-f]{64}$/.test(data.commitment)
      || typeof data.secret_cipher !== "string") return null;
    const secret = Buffer.from(decryptSecret(data.secret_cipher, associatedData(scope)), "base64");
    if (secret.length !== 32) return null;
    const commitment = createArisanCommitment({
      contractId: scope.contractId, roomId: scope.roomId, round: scope.round,
      participant: scope.signer, secret,
    });
    if (commitment.toString("hex") !== data.commitment) return null;
    return { commitment, secret };
  } catch {
    return null;
  }
}

/** Remove revealed preimages after the contract confirms the held result. */
export async function clearV42DrawSecrets(scope: Omit<SecretScope, "signer">): Promise<void> {
  if (!/^[C][A-Z2-7]{55}$/.test(scope.contractId)
    || !Number.isSafeInteger(scope.roomId) || scope.roomId < 1 || scope.roomId > 0xffff_ffff
    || !Number.isSafeInteger(scope.round) || scope.round < 1 || scope.round > 20
    || !supabaseAdminConfigured()) return;
  try {
    await createSupabaseAdmin().from(TABLE)
      .delete()
      .eq("contract_id", scope.contractId)
      .eq("room_id", scope.roomId)
      .eq("round", scope.round);
  } catch {
    // The confirmed result is already on chain. Retained ciphertext remains
    // encrypted and inaccessible to clients; cleanup can be retried later.
  }
}

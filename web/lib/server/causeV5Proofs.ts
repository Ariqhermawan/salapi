import "server-only";

import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { campaignMediaSignatureAllowed } from "@/lib/campaign-media";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import type { CauseV5PublicProof } from "@/lib/cause-v5-view";
import { ledgerMs } from "@/lib/ledger-time";
import { readCauseV5, verifiedCauseV5 } from "@/lib/server/causeCampaignV5";
import { memoizeSuccessByKey } from "@/lib/server/memoize-success";
import { readContract, sc } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * What the organizer posts after a withdrawal: 1 to 5 photos, and the P2P receipt on Mainnet. The contract keeps only
 * the SHA-256 of a small JSON that names each photo's own SHA-256; the JSON and the photos are private until the
 * contract holds that hash, and are checked against it every time they are served. A photo removed from the bucket (the
 * team's way to hide one) is simply gone from the page: each proof keeps its photos in a folder named by its own hash and
 * nothing there is ever written twice, so a later proof cannot bring it back.
 */

const TABLE = "cause_campaign_v2_proofs";
const BUCKET = "cause-campaign-v2-proof";
const SCHEMA = "salapi:cause:v5:proof:1";
const MAX_PHOTOS = 5;
const MAX_PIXELS = 16_777_216;
const MAX_EDGE = 2048;
/** The contract's page limit. ponytail: the page shows the newest 20 proofs; a "more" button when a cause has more. */
const PAGE = 20;
/** Proofs one organizer may prepare a day: every one keeps its photos, posted or not. */
const PREPARED_A_DAY = 20;
const HASH = /^[a-f0-9]{64}$/;
const timeout = () => AbortSignal.timeout(4_000);
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const photoPath = (campaignId: bigint, proof: string, photo: string) => `v5/${campaignId}/${proof}/${photo}.jpg`;

/** The photos of the form as clean JPEGs, the receipt first; null when any of them is not a photo we take. Encoding them
 *  again removes the location and other metadata, and anything appended to the file. */
export async function proofPhotos(form: FormData): Promise<Buffer[] | null> {
  const photos = form.getAll("photos"), receipt = form.getAll("receipt");
  if (photos.length < 1 || photos.length > MAX_PHOTOS || receipt.length > 1) return null;
  const clean: Buffer[] = [];
  try {
    for (const file of [...receipt, ...photos]) {
      const bytes = file instanceof File ? Buffer.from(await file.arrayBuffer()) : null;
      if (!bytes || !campaignMediaSignatureAllowed(bytes)) return null;
      const image = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "warning", animated: false });
      if (((await image.metadata()).pages ?? 1) !== 1) return null;
      clean.push(await image.rotate().resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer());
    }
    return clean;
  } catch { return null; }
}

/** Saves the photos privately and answers the hash to post. The same photos sent twice are two different proofs. */
export async function saveProof(input: { ownerId: string; walletAddress: string; contractId: string; campaignId: bigint; photos: Buffer[] }): Promise<string> {
  const admin = createSupabaseAdmin();
  const lately = await admin.from(TABLE).select("proof_id").eq("owner_id", input.ownerId).eq("contract_id", input.contractId)
    .gte("created_at", new Date(Date.now() - 86_400_000).toISOString()).limit(PREPARED_A_DAY).abortSignal(timeout());
  if (lately.error || !Array.isArray(lately.data)) throw new Error("The saved proofs could not be read.");
  if (lately.data.length >= PREPARED_A_DAY) throw new Error("This organizer prepared too many proofs today.");
  const listed = input.photos.map(photo => ({ sha256: sha256(photo), sizeBytes: photo.byteLength, mimeType: "image/jpeg" }));
  const metadata = JSON.stringify({ schema: SCHEMA, contractId: input.contractId, campaignId: input.campaignId.toString(),
    id: randomUUID(), createdAt: new Date().toISOString(), photos: listed });
  const hash = sha256(metadata);
  // The same picture chosen twice is one file.
  for (const [photo, bytes] of new Map(input.photos.map((bytes, at) => [listed[at].sha256, bytes]))) {
    const { error } = await admin.storage.from(BUCKET).upload(photoPath(input.campaignId, hash, photo), bytes,
      { contentType: "image/jpeg", cacheControl: "0", upsert: false });
    if (error) throw new Error("A proof photo could not be saved.");
  }
  // `status` stays "prepared": whether a proof was posted is the contract's answer, never this row's.
  const { error } = await admin.from(TABLE).insert({ owner_id: input.ownerId, wallet_address: input.walletAddress, contract_id: input.contractId,
    campaign_id: input.campaignId.toString(), stage_index: 0, proof_hash: hash, proof_uri: `/api/public/cause-campaign-v5/${input.campaignId}/proof/${hash}`,
    storage_path: photoPath(input.campaignId, hash, listed[0].sha256), metadata_json: metadata, status: "prepared" });
  if (error) throw new Error("The proof could not be saved.");
  return hash;
}

/** The SHA-256 of each photo a saved proof names, or null when the row does not match its own hash. */
function photosOf(metadata: unknown, hash: string): string[] | null {
  if (typeof metadata !== "string" || sha256(metadata) !== hash) return null;
  const { schema, photos } = JSON.parse(metadata) as { schema?: unknown; photos?: unknown };
  if (schema !== SCHEMA || !Array.isArray(photos)) return null;
  const hashes = photos.map(photo => (photo as { sha256?: unknown } | null)?.sha256);
  return hashes.every((value): value is string => typeof value === "string" && HASH.test(value)) ? hashes : null;
}

async function postedPage(contractId: string, campaignId: bigint, start: number): Promise<Array<{ hash: string; at: number }>> {
  const page = await readContract(contractId, "proofs", [sc.u64(campaignId), sc.u32(start), sc.u32(PAGE)]);
  if (!Array.isArray(page)) throw new Error("The cause's proofs could not be read.");
  return page.map((value: unknown) => {
    const { hash, posted_at } = (value ?? {}) as { hash?: unknown; posted_at?: unknown };
    if (!(hash instanceof Uint8Array) || hash.length !== 32 || typeof posted_at !== "bigint") throw new Error("The cause's proofs could not be read.");
    return { hash: Buffer.from(hash).toString("hex"), at: ledgerMs(posted_at) };
  });
}

/** The proofs donors see, newest first; null when they could not be read. One whose photos we do not hold has none. */
export async function publicCauseV5Proofs(contractId: string, campaign: CauseV5Campaign): Promise<CauseV5PublicProof[] | null> {
  if (campaign.proofCount === 0) return [];
  try {
    const start = Math.max(0, campaign.proofCount - PAGE);
    const posted = await postedPage(contractId, campaign.id, start);
    const { data, error } = await createSupabaseAdmin().from(TABLE).select("proof_hash,metadata_json").eq("contract_id", contractId)
      .eq("campaign_id", campaign.id.toString()).eq("stage_index", 0).in("proof_hash", posted.map(proof => proof.hash)).abortSignal(timeout());
    if (error || !Array.isArray(data)) return null;
    const saved = new Map((data as Array<Record<string, unknown>>).map(row => [row.proof_hash, row.metadata_json]));
    return posted.map(({ hash, at }, offset) => ({ index: start + offset, at,
      photos: (photosOf(saved.get(hash), hash) ?? []).map((_, photo) => `/api/public/cause-campaign-v5/${campaign.id}/proof/${hash}/${photo}`) })).reverse();
  } catch { return null; }
}

/** Whether the contract holds this hash for this cause. A posted proof never goes away, so a yes is kept. */
const posted = memoizeSuccessByKey(async (key: string): Promise<string> => {
  const [id, hash] = key.split(":");
  const read = await readCauseV5(BigInt(id));
  for (let start = 0; read && start < read.campaign.proofCount; start += PAGE)
    if ((await postedPage(read.contractId, read.campaign.id, start)).some(proof => proof.hash === hash)) return read.contractId;
  throw new Error("This proof is not on Stellar.");
}, 10 * 60_000, Date.now, 256);

/** The JSON whose hash the contract holds, exactly as hashed; null when there is none. */
export async function publicProofMetadata(campaignId: bigint, hash: string): Promise<string | null> {
  if (!HASH.test(hash)) return null;
  try {
    // Our own row first, so a made-up hash never reaches Stellar.
    const { contractId } = await verifiedCauseV5();
    const { data, error } = await createSupabaseAdmin().from(TABLE).select("metadata_json").eq("contract_id", contractId)
      .eq("campaign_id", campaignId.toString()).eq("stage_index", 0).eq("proof_hash", hash).abortSignal(timeout()).maybeSingle();
    if (error || !photosOf(data?.metadata_json, hash) || await posted(`${campaignId}:${hash}`) !== contractId) return null;
    return data?.metadata_json as string;
  } catch { return null; }
}

/** One photo of a posted proof, only while its bytes are the ones the proof names. `small` is a list's copy of those same
 *  checked bytes, made for each request and kept nowhere: a removed photo has no small copy either. */
export async function publicProofPhoto(campaignId: bigint, hash: string, photo: string, small = false): Promise<{ bytes: Buffer; sha256: string } | null> {
  const metadata = /^[0-5]$/.test(photo) ? await publicProofMetadata(campaignId, hash) : null;
  const wanted = metadata && photosOf(metadata, hash)?.find((_, at) => String(at) === photo);
  if (!wanted) return null;
  try {
    const { data, error } = await createSupabaseAdmin().storage.from(BUCKET).download(photoPath(campaignId, hash, wanted));
    const bytes = error || !data ? null : Buffer.from(await data.arrayBuffer());
    if (!bytes || sha256(bytes) !== wanted) return null;
    return { bytes: small ? await sharp(bytes).resize({ width: 256, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer() : bytes, sha256: wanted };
  } catch { return null; }
}

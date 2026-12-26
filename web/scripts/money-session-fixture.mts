/**
 * Who is signed in when a money action runs, for tests that prove an action belongs to its owner. NOT_THE_REVIEWER are
 * the sessions that must not confirm another account's review: each differs from the reviewer in ONE way, so the check
 * for that one way has no neighbour to hide behind when it is removed.
 */
import { Keypair } from "@stellar/stellar-sdk";

export type Session = { ownerId: string; publicKey: string; secret: string; demo: boolean };

const person = (digit: number): Session => {
  const key = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 100 + digit));
  return { ownerId: `${digit}`.repeat(8) + "-0000-4000-8000-" + `${digit}`.repeat(12), publicKey: key.publicKey(), secret: key.secret(), demo: false };
};
export const OWNER = person(1), STRANGER = person(2);

export const NOT_THE_REVIEWER: Array<[string, Partial<Session>]> = [
  ["another account", { ownerId: STRANGER.ownerId }],
  ["another wallet", { publicKey: STRANGER.publicKey, secret: STRANGER.secret }],
  ["a demo signer", { demo: true }],
];

/** getAuthenticatedSigner (lib/server/userWallet.ts) for whoever `now` says is signed in: it refuses only a named owner. */
export const authenticatedSigner = (now: () => Session) => async (expectedOwnerId?: string) => {
  const { ownerId, ...signer } = now();
  if (expectedOwnerId !== undefined && expectedOwnerId !== ownerId) throw new Error("Your authenticated account changed. Review the transaction again.");
  return signer;
};

export type Row = Record<string, unknown>;
/** createSupabaseAdmin over plain rows: every filter counts, so a query that forgets whose row it wants finds another's.
 *  `afterRead` runs once a read is answered: what happens to the rows before the write that follows it. */
export function memoryAdmin(tables: Record<string, Row[]>, afterRead = () => {}) {
  return { from(name: string) {
    const rows = tables[name] ??= [];
    let found = [...rows], write: (() => void) | undefined;
    const keep = (match: (row: Row) => boolean) => { found = found.filter(match); return query; };
    const answer = () => {
      if (write) { write(); write = undefined; return found; }
      const read = structuredClone(found);
      afterRead();
      return read;
    };
    const one = async () => { const [row] = answer(); return { data: row ?? null, error: null }; };
    const same = () => query;
    const query = { select: same, order: same, limit: same, abortSignal: same, single: one, maybeSingle: one,
      eq: (key: string, value: unknown) => keep(row => row[key] === value), in: (key: string, values: unknown[]) => keep(row => values.includes(row[key])),
      update: (change: Row) => { write = () => found.forEach(row => Object.assign(row, change)); return query; },
      insert: (row: Row) => { const saved = { operation_id: `saved-${rows.length}`, proof_id: `00000000-0000-4000-8000-${String(rows.length).padStart(12, "0")}`, ...row }; rows.push(saved); found = [saved]; return query; },
      then: (resolve: (value: unknown) => void) => resolve({ data: answer(), error: null }) };
    return query;
  } };
}

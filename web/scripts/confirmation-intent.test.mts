import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";

const id = "11111111-1111-4111-8111-111111111111";
const owner = "00000000-0000-4000-8000-000000000001";
const wallet = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const otherOwner = "00000000-0000-4000-8000-000000000002";
const otherWallet = "GOTHER-DIFFERENT-WALLET";

function setup() {
  let now = Date.UTC(2026, 10, 23, 12);
  let identity = { ok: true as const, ownerId: owner, address: wallet };
  const rows = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  let failing = false;
  class TestDate extends Date {
    constructor(value?: string | number) { super(value === undefined ? now : value); }
    static now() { return now; }
  }
  const admin = {
    from(table: string) {
      assert.equal(table, "wallet_confirmation_intents");
      return {
        // The review limit's count (scripts/saved-row-limits.test.mts), or the rows that match.
        select: () => {
          let found = [...rows.values()];
          const keep = (match: (row: Record<string, unknown>) => boolean) => { found = found.filter(match); return query; };
          const answer = (data: unknown) => failing ? { data: null, count: null, error: { message: "Isolated store outage" } } : { data, count: rows.size, error: null };
          const query = { eq: (column: string, value: unknown) => keep(row => row[column] === value),
            not: (column: string, _is: string, value: unknown) => keep(row => row[column] !== value),
            gt: (column: string, value: string) => keep(row => Date.parse(String(row[column])) > Date.parse(value)),
            order: () => query, limit: () => query, maybeSingle: async () => answer(found[0] ?? null),
            then: (resolve: (value: unknown) => void) => resolve(answer(found)) };
          return query;
        },
        insert(values: Record<string, unknown>) {
          const rowId = `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;
          const normalized = { ...values, expires_at: new Date(String(values.expires_at)).toISOString().replace(".000Z", "+00:00") };
          rows.set(rowId, { id: rowId, ...normalized, consumed_at: null });
          return { select: () => ({ single: async () => ({ data: { id: rowId }, error: null }) }) };
        },
        update(values: Record<string, unknown>) {
          const filters = new Map<string, { op: string; value: unknown }>();
          const query = {
            eq(column: string, value: unknown) { filters.set(column, { op: "eq", value }); return query; },
            is(column: string, value: unknown) { filters.set(column, { op: "is", value }); return query; },
            gt(column: string, value: unknown) { filters.set(column, { op: "gt", value }); return query; },
            select() { return query; },
            async maybeSingle() {
              if (failing) return { data: null, error: { message: "Isolated store outage" } };
              const row = rows.get(String(filters.get("id")?.value));
              const matches = row && [...filters].every(([column, filter]) => {
                if (filter.op === "eq") return row[column] === filter.value;
                if (filter.op === "is") return row[column] === filter.value;
                if (filter.op === "gt") return String(row[column]) > String(filter.value);
                return false;
              });
              if (!matches) return { data: null, error: null };
              Object.assign(row, values);
              return { data: { ...row }, error: null };
            },
          };
          return query;
        },
      };
    },
  };
  const load = appRequire({ stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/server/accountWallet": { readAccountWallet: async () => identity },
  }, globals: { Date: TestDate } });
  const primitives = load<{ confirmationIntentDigest(value: unknown): string; validConfirmationIntentId(value: unknown): boolean }>("@/lib/confirmation-intent");
  const service = load<Record<string, (...args: unknown[]) => Promise<unknown>>>("@/lib/server/confirmationIntent");
  return {
    service, primitives, rows,
    setIdentity(value: typeof identity) { identity = value; },
    advance(ms: number) { now += ms; },
    fail(value: boolean) { failing = value; },
  };
}

test("intent digest is canonical and binds owner, wallet, action, payload, XDR and fee", () => {
  const { primitives } = setup();
  const base = { action: "username_send", ownerId: owner, walletAddress: wallet,
    payload: { username: "jamamam", amountStroops: "100", recipient: "Grecipient" },
    transactionXdr: "unsigned-xdr", feeStroops: "100", expiresAt: "2026-11-23T12:02:00.000Z" };
  const reordered = { ...base, payload: { recipient: "Grecipient", amountStroops: "100", username: "jamamam" } };
  assert.equal(primitives.confirmationIntentDigest(base), primitives.confirmationIntentDigest(reordered));
  for (const changed of [
    { ...base, action: "campaign_donate" }, { ...base, ownerId: otherOwner },
    { ...base, walletAddress: otherWallet }, { ...base, payload: { ...base.payload, amountStroops: "101" } },
    { ...base, transactionXdr: "different-xdr" }, { ...base, feeStroops: "101" },
    { ...base, expiresAt: "2026-11-24T12:02:00.000Z" },
  ]) assert.notEqual(primitives.confirmationIntentDigest(base), primitives.confirmationIntentDigest(changed));
  assert.equal(primitives.validConfirmationIntentId(id), true);
  for (const invalid of ["", "not-a-uuid", "11111111-1111-0111-8111-111111111111", null, 1])
    assert.equal(primitives.validConfirmationIntentId(invalid), false);
});

test("intent consumption binds the current user, action, expiry and single use", async () => {
  const env = setup();
  const created = await env.service.createConfirmationIntent({ action: "username_send", payload: { amount: "100" },
    transactionXdr: "unsigned-xdr", feeStroops: "100" }) as { id: string };

  env.setIdentity({ ok: true, ownerId: otherOwner, address: otherWallet });
  await assert.rejects(env.service.consumeConfirmationIntent(created.id, "username_send"), /expired or was already used/);
  env.setIdentity({ ok: true, ownerId: owner, address: wallet });
  await assert.rejects(env.service.consumeConfirmationIntent(created.id, "campaign_donate"), /expired or was already used/);

  const consumed = await env.service.consumeConfirmationIntent(created.id, "username_send") as { transactionXdr: string };
  assert.equal(consumed.transactionXdr, "unsigned-xdr");
  await assert.rejects(env.service.consumeConfirmationIntent(created.id, "username_send"), /expired or was already used/);
});

test("a review is made, used, closed and read back only by its own account and its own wallet", async () => {
  const mine = { ok: true as const, ownerId: owner, address: wallet };
  // Each differs from the reviewer in ONE way, so neither check hides behind the other.
  for (const change of [{ ownerId: otherOwner }, { address: otherWallet }]) {
    const env = setup(), who = Object.keys(change)[0];
    const make = (expectedWallet: unknown = { ownerId: owner, address: wallet }) => env.service.createConfirmationIntent({ action: "username_send", payload: { amount: "100" },
      transactionXdr: "xdr", feeStroops: "100", expectedWallet }) as Promise<{ id: string }>;
    await assert.rejects(make({ ownerId: owner, address: wallet, ...change }), /account wallet changed/, `a transaction prepared for another ${who}`);
    assert.equal(env.rows.size, 0, "and no review is saved");

    const { id: review } = await make();
    const read = async () => [await env.service.liveConfirmationIntent("username_send", 10_000),
      (await env.service.unsettledConfirmationIntents("username_send") as unknown[]).length, (await env.service.readConsumedConfirmationIntent(review, "username_send") as { id: string } | null)?.id ?? null];
    env.setIdentity({ ...mine, ...change });
    await assert.rejects(env.service.consumeConfirmationIntent(review, "username_send"), /expired or was already used/, who);
    assert.equal(await env.service.cancelConfirmationIntent(review, "username_send"), false, who);
    assert.equal(env.rows.get(review)!.consumed_at, null, `another ${who} leaves the review open`);
    env.setIdentity(mine);
    await env.service.consumeConfirmationIntent(review, "username_send");
    assert.deepEqual(await read(), [true, 1, review]);
    env.setIdentity({ ...mine, ...change });
    assert.deepEqual(await read(), [false, 0, null], `another ${who} reads nothing of it`);
  }
});

test("expired and cancelled intents cannot be consumed", async () => {
  const env = setup();
  const expired = await env.service.createConfirmationIntent({ action: "username_send", payload: { amount: "100" },
    transactionXdr: "expired-xdr", feeStroops: "100" }) as { id: string };
  env.advance(120_001);
  await assert.rejects(env.service.consumeConfirmationIntent(expired.id, "username_send"), /expired or was already used/);

  const live = await env.service.createConfirmationIntent({ action: "campaign_donate", payload: { amount: "100" },
    transactionXdr: "cancelled-xdr", feeStroops: "100" }) as { id: string };
  assert.equal(await env.service.cancelConfirmationIntent(live.id, "campaign_donate"), true);
  await assert.rejects(env.service.consumeConfirmationIntent(live.id, "campaign_donate"), /expired or was already used/);
});

test("closing a review answers false only when it was read, never when the store failed", async () => {
  const env = setup();
  const live = await env.service.createConfirmationIntent({ action: "username_send", payload: { amount: "100" }, transactionXdr: "xdr", feeStroops: "100" }) as { id: string };
  env.fail(true);
  await assert.rejects(env.service.cancelConfirmationIntent(live.id, "username_send"), /unavailable/);
  env.fail(false);
  assert.equal(await env.service.cancelConfirmationIntent(live.id, "username_send"), true);
  assert.equal(await env.service.cancelConfirmationIntent(live.id, "username_send"), false);
});

test("a review can still go out until it is closed, or 10 seconds past its time, and only of its own wallet and kind", async () => {
  const env = setup(), live = () => env.service.liveConfirmationIntent("username_send", 10_000);
  const review = async () => (await env.service.createConfirmationIntent({ action: "username_send", payload: { amount: "100" }, transactionXdr: "xdr", feeStroops: "100" }) as { id: string }).id;
  assert.equal(await live(), false);
  await env.service.cancelConfirmationIntent(await review(), "username_send"); assert.equal(await live(), false, "closed");
  const used = await review(); assert.equal(await live(), true, "open");
  assert.equal(await env.service.liveConfirmationIntent("campaign_donate", 10_000), false);
  env.setIdentity({ ok: true, ownerId: otherOwner, address: otherWallet }); assert.equal(await live(), false);
  env.setIdentity({ ok: true, ownerId: owner, address: wallet });
  await env.service.consumeConfirmationIntent(used, "username_send"); assert.equal(await live(), true, "being sent");
  env.fail(true); await assert.rejects(live(), /unavailable/); env.fail(false);
  env.advance(125_000); assert.equal(await live(), true); env.advance(10_000); assert.equal(await live(), false, "past its time");
});

test("tampered persisted intent is consumed but rejected before any caller can sign it", async () => {
  const env = setup();
  const created = await env.service.createConfirmationIntent({ action: "username_send", payload: { amount: "100" },
    transactionXdr: "unsigned-xdr", feeStroops: "100" }) as { id: string };
  const row = env.rows.get(created.id)!;
  row.payload = { amount: "999" };
  await assert.rejects(env.service.consumeConfirmationIntent(created.id, "username_send"), /saved confirmation changed/);

  const extended = setup();
  const second = await extended.service.createConfirmationIntent({ action: "username_send", payload: { amount: "100" },
    transactionXdr: "unsigned-xdr", feeStroops: "100" }) as { id: string };
  extended.rows.get(second.id)!.expires_at = "2099-01-01T00:00:00+00:00";
  await assert.rejects(extended.service.consumeConfirmationIntent(second.id, "username_send"), /saved confirmation changed/);
});

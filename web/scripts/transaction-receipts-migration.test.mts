// Transaction receipts (20261217130000_transaction_receipts.sql, Sprint 2 D4): the migration is additive. These tests
// read the migration file only; no database is touched. Every statement it runs is on a short allowlist, in a fixed
// order; nothing existing is altered or removed; clients read and write nothing; the audit trail is append-only by
// privilege; and the rollback notes are comments, never executable SQL. (Scanner as in organizer-tips-migration.test.mts.)
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, MIGRATIONS), "utf8");
const RECEIPTS = "20261217130000_transaction_receipts.sql";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

/** The statements Postgres runs, in order, with comments removed and whitespace collapsed. String literals, quoted
 *  identifiers and $$ bodies stay whole; syntax this scanner does not model fails the test instead of being skipped. */
function statementsOf(sql: string): string[] {
  const out: string[] = [];
  let current = "";
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end;
    } else if (sql.startsWith("$$", i)) {
      const end = sql.indexOf("$$", i + 2);
      assert.ok(end > i, "unterminated $$ body");
      current += sql.slice(i, end + 2);
      i = end + 2;
    } else if (sql[i] === "'" || sql[i] === "\"") {
      assert.doesNotMatch(current, /(^|\W)[eu]&?$/i, "E'' and U&'' strings are not modelled");
      const quote = sql[i];
      let end = i + 1;
      for (;;) {
        end = sql.indexOf(quote, end);
        assert.ok(end > i, "unterminated quote");
        if (sql[end + 1] !== quote) break;
        end += 2;
      }
      current += sql.slice(i, end + 1);
      i = end + 1;
    } else {
      assert.ok(!sql.startsWith("/*", i), "block comments are not modelled");
      assert.doesNotMatch(sql.slice(i, i + 65), /^\$\w+\$/, "$tag$ quotes are not modelled");
      if (sql[i] === ";") {
        out.push(normalize(current));
        current = "";
      } else current += sql[i];
      i += 1;
    }
  }
  assert.equal(current.trim(), "", "nothing runs after the last ;");
  return out;
}

const SENDS = "public\\.wallet_send_receipts";
const EVENTS = "public\\.transaction_receipt_events";
const STATUSES = "'review', 'cancelled', 'submitting', 'pending', 'confirmed', 'failed', 'expired'";

/** Every statement kind this file may run. A statement that matches none of these fails the suite. */
const KINDS: Record<string, RegExp> = {
  begin: /^begin$/,
  commit: /^commit$/,
  createSends: new RegExp(`^create table if not exists ${SENDS} \\(.+\\)$`),
  sendsOwnerIndex: new RegExp(`^create index if not exists wallet_send_receipts_owner_recent_idx on ${SENDS} \\(owner_id, wallet_address, updated_at desc\\)$`),
  sendsUnresolvedIndex: new RegExp(`^create index if not exists wallet_send_receipts_unresolved_idx on ${SENDS} \\(max_time\\) where status in \\('submitting', 'pending'\\)$`),
  createEvents: new RegExp(`^create table if not exists ${EVENTS} \\(.+\\)$`),
  eventsIndex: new RegExp(`^create index if not exists transaction_receipt_events_intent_idx on ${EVENTS} \\(source, intent_id, id\\)$`),
  sendsRls: new RegExp(`^alter table ${SENDS} enable row level security$`),
  sendsRevoke: new RegExp(`^revoke all on ${SENDS} from public, anon, authenticated, service_role$`),
  sendsGrant: new RegExp(`^grant select, insert, update on ${SENDS} to service_role$`),
  sendsDropPolicy: new RegExp(`^drop policy if exists "wallet_send_receipts_no_client_access" on ${SENDS}$`),
  sendsRestrictive: new RegExp(`^create policy "wallet_send_receipts_no_client_access" on ${SENDS} as restrictive for all to anon, authenticated using \\(false\\) with check \\(false\\)$`),
  eventsRls: new RegExp(`^alter table ${EVENTS} enable row level security$`),
  eventsRevoke: new RegExp(`^revoke all on ${EVENTS} from public, anon, authenticated, service_role$`),
  eventsGrant: new RegExp(`^grant select, insert on ${EVENTS} to service_role$`),
  eventsDropPolicy: new RegExp(`^drop policy if exists "transaction_receipt_events_no_client_access" on ${EVENTS}$`),
  eventsRestrictive: new RegExp(`^create policy "transaction_receipt_events_no_client_access" on ${EVENTS} as restrictive for all to anon, authenticated using \\(false\\) with check \\(false\\)$`),
  settlementExpired: /^do \$\$.*\$\$$/,
};
const SEQUENCE = ["begin", "createSends", "sendsOwnerIndex", "sendsUnresolvedIndex", "createEvents", "eventsIndex",
  "sendsRls", "sendsRevoke", "sendsGrant", "sendsDropPolicy", "sendsRestrictive",
  "eventsRls", "eventsRevoke", "eventsGrant", "eventsDropPolicy", "eventsRestrictive", "settlementExpired", "commit"];
/** The one block that touches an existing table: it only widens the pilot's status check, and only where it exists. */
const SETTLEMENT_BLOCK = normalize(`do $$
begin
  if to_regclass('public.sprint2_settlement_receipts') is not null then
    alter table public.sprint2_settlement_receipts drop constraint if exists sprint2_settlement_receipts_status_check;
    alter table public.sprint2_settlement_receipts add constraint sprint2_settlement_receipts_status_check
      check (status in ('review', 'cancelled', 'submitting', 'pending', 'confirmed', 'failed', 'expired'));
  end if;
end
$$`);
const kindOf = (statement: string) => {
  const kinds = Object.keys(KINDS).filter(kind => KINDS[kind].test(statement));
  assert.equal(kinds.length, 1, `exactly one allowed kind: ${statement.slice(0, 160)}`);
  return kinds[0];
};
/** Destructive SQL in any form. "on delete cascade" is a foreign-key action; nothing else may delete. */
const DESTRUCTIVE = [
  /\bdrop\s+(?!policy\s+if\s+exists\b)/i, /(?<!\bon )\bdelete\b/i, /\btruncate\b/i, /\binsert\s+into\b/i,
  /\bupdate\s+(only\s+)?[\w."]+\s+set\b/i, /\bcopy\b/i, /\balter\s+column\b/i, /\brename\b/i, /\bdisable\b/i,
  /\bowner\s+to\b/i, /\bexecute\b/i, /\bsecurity\s+definer\b/i, /\bperform\b/i, /\bfunction\b/i, /\btrigger\b/i,
];

test("the file is a tracked migration with its own version, sorted after every earlier migration, in one transaction", () => {
  const all = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql")).sort();
  const versions = all.map(name => name.slice(0, 14));
  assert.equal(new Set(versions).size, versions.length, "schema_migrations needs one file per version");
  assert.ok(all.includes(RECEIPTS));
  for (const earlier of ["20261123120000_week1_confirmation_intents.sql", "20261209123000_sprint2_settlement_receipts.sql"])
    assert.ok(earlier < RECEIPTS, `${RECEIPTS} sorts after ${earlier}`);
  const statements = statementsOf(read(RECEIPTS));
  assert.equal(statements[0], "begin");
  assert.equal(statements.at(-1), "commit");
  assert.equal(statements.filter(statement => statement === "begin" || statement === "commit").length, 2);
});

test("additive only: every statement is on the allowlist, in order, and nothing existing is touched", () => {
  const statements = statementsOf(read(RECEIPTS));
  assert.deepEqual(statements.map(kindOf), SEQUENCE);
  for (const statement of statements.filter(statement => statement !== SETTLEMENT_BLOCK)) for (const pattern of DESTRUCTIVE)
    assert.doesNotMatch(statement, pattern, statement.slice(0, 160));
  // wallet_confirmation_intents is only referenced by a foreign key; the pilot table only gets the widened check.
  for (const statement of statements.filter(statement => /wallet_confirmation_intents/.test(statement)))
    assert.equal(kindOf(statement), "createSends");
  assert.deepEqual(statements.filter(statement => /sprint2_settlement_receipts/.test(statement)), [SETTLEMENT_BLOCK]);
});

test("the pilot's status check only gains 'expired', keeps every earlier status, and is skipped where the table is absent", () => {
  assert.match(SETTLEMENT_BLOCK, /^do \$\$ begin if to_regclass\('public\.sprint2_settlement_receipts'\) is not null then /);
  for (const status of ["review", "cancelled", "submitting", "pending", "confirmed", "failed", "expired"])
    assert.ok(SETTLEMENT_BLOCK.includes(`'${status}'`), status);
  assert.doesNotMatch(SETTLEMENT_BLOCK, /\b(delete|update|insert|truncate|drop table|drop column|execute)\b/i);
});

test("a Send receipt is tied to its reviewed intent, records the exact envelope and amounts, and never confirms without a snapshot", () => {
  const table = statementsOf(read(RECEIPTS))[1];
  assert.equal(table, normalize(`create table if not exists public.wallet_send_receipts (
    intent_id uuid primary key references public.wallet_confirmation_intents (id) on delete cascade,
    owner_id uuid not null references auth.users (id) on delete cascade,
    wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
    network text not null default 'testnet' check (network = 'testnet'),
    asset text not null check (asset in ('XLM', 'USDC')),
    contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
    method text not null check (method in ('transfer', 'tip')),
    recipient text not null check (recipient ~ '^G[A-Z2-7]{55}$'),
    amount_units text not null check (amount_units ~ '^[1-9][0-9]{0,38}$'),
    fee_stroops text not null check (fee_stroops ~ '^[1-9][0-9]{0,15}$'),
    transaction_hash text not null unique check (transaction_hash ~ '^[a-f0-9]{64}$'),
    inner_hash text unique check (inner_hash ~ '^[a-f0-9]{64}$'),
    max_time timestamptz not null,
    status text not null default 'submitting' check (status in ('submitting', 'pending', 'confirmed', 'failed', 'expired')),
    receipt jsonb check (receipt is null or (jsonb_typeof(receipt) = 'object' and octet_length(receipt::text) <= 16384)),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (wallet_address <> recipient),
    check (inner_hash is null or inner_hash <> transaction_hash),
    check (status <> 'confirmed' or receipt is not null)
  )`));
  // One receipt per reviewed intent and per envelope: a repeated Confirm or a duplicate delivery cannot add a second.
  assert.match(table, /intent_id uuid primary key references public\.wallet_confirmation_intents/);
  assert.match(table, /transaction_hash text not null unique/);
  // Recorded before submission, so a new row starts as 'submitting', and amounts are integers as text.
  assert.match(table, /default 'submitting'/);
  assert.doesNotMatch(table, /\b(numeric|real|double precision|float)\b/);
});

test("Send has no wallet-blocking unresolved lock: the only unresolved index is a plain index for reconciliation", () => {
  const statements = statementsOf(read(RECEIPTS));
  assert.equal(statements.filter(statement => /create unique index/.test(statement)).length, 0);
  assert.ok(statements.includes("create index if not exists wallet_send_receipts_unresolved_idx on public.wallet_send_receipts (max_time) where status in ('submitting', 'pending')"));
});

test("the audit trail records both receipt sources and every status, append-only by privilege", () => {
  const statements = statementsOf(read(RECEIPTS));
  const events = statements[4];
  assert.match(events, /source text not null check \(source in \('send', 'settlement'\)\)/);
  assert.ok(events.includes(`from_status text check (from_status in (${STATUSES}))`));
  assert.ok(events.includes(`to_status text not null check (to_status in (${STATUSES}))`));
  assert.match(events, /id bigint generated always as identity primary key/);
  assert.match(events, /observed_at timestamptz not null default now\(\)/);
  const grants = statements.filter(statement => /^grant /.test(statement));
  assert.deepEqual(grants, [
    "grant select, insert, update on public.wallet_send_receipts to service_role",
    "grant select, insert on public.transaction_receipt_events to service_role",
  ]);
  // Nobody, the service role included, may update or delete an audit event; nobody may delete a Send receipt.
  assert.doesNotMatch(grants.join("\n"), /delete|truncate|all privileges/);
  assert.doesNotMatch(grants[1], /update/);
});

test("clients read and write nothing: privileges revoked, row level security on, restrictive policies in place", () => {
  const statements = statementsOf(read(RECEIPTS));
  for (const table of ["wallet_send_receipts", "transaction_receipt_events"]) {
    assert.ok(statements.includes(`alter table public.${table} enable row level security`));
    assert.ok(statements.includes(`revoke all on public.${table} from public, anon, authenticated, service_role`));
    assert.ok(statements.includes(`create policy "${table}_no_client_access" on public.${table} as restrictive for all to anon, authenticated using (false) with check (false)`));
  }
  for (const grant of statements.filter(statement => /^grant /.test(statement)))
    assert.doesNotMatch(grant, / to .*\b(public|anon|authenticated)\b/);
});

test("the migration carries its rollback (down) notes as comments, never as SQL that runs", () => {
  const sql = read(RECEIPTS);
  const start = sql.indexOf("-- Rollback (down).");
  assert.ok(start > 0 && start < sql.indexOf("\nbegin;"), "rollback notes before begin;");
  const notes = sql.slice(start, sql.indexOf("\nbegin;"));
  for (const line of notes.trim().split("\n")) assert.match(line, /^--/);
  assert.match(notes, /drop table if exists public\.transaction_receipt_events;/);
  assert.match(notes, /drop table if exists public\.wallet_send_receipts;/);
  assert.doesNotMatch(statementsOf(sql).join("\n"), /\bdrop table\b/);
  assert.ok(sql.indexOf("\nbegin;") < sql.indexOf("do $$"), "the pilot block runs inside the transaction");
});

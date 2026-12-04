// Organizer follows and Cause v2 written reviews: the two migrations are additive. These tests read the migration
// files only; no database is touched. Every statement the files run must be one of a short allowlist, in a fixed
// order; nothing existing is deleted or rewritten; clients write nothing directly; and each file carries its
// rollback notes in comments, never as executable SQL. (Scanner as in usdc-migrations.test.mts.)
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, MIGRATIONS), "utf8");

const FOLLOWS = "20261204170000_organizer_follows.sql";
const REVIEWS = "20261204170100_cause_v2_reviews.sql";
const FILES = [FOLLOWS, REVIEWS];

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

/** Every statement kind these files may run. A statement that matches none of these fails the suite. */
const KINDS: Record<string, RegExp> = {
  begin: /^begin$/,
  commit: /^commit$/,
  createTable: /^create table if not exists public\.\w+ \(.+\)$/,
  createIndex: /^create index if not exists \w+ on public\.\w+ \([\w ,]+\)$/,
  enableRls: /^alter table public\.\w+ enable row level security$/,
  revoke: /^revoke all on (function )?public\.\S.* from [\w, ]+$/,
  grantFollowSelect: /^grant select on public\.organizer_follows to (authenticated|service_role)$/,
  grantReviewWrite: /^grant select, insert on public\.cause_v2_reviews to service_role$/,
  grantModeration: /^grant update \(hidden_at, hidden_by\) on public\.cause_v2_reviews to service_role$/,
  grantExecute: /^grant execute on function public\.set_organizer_follow\(uuid, text, boolean\) to service_role$/,
  dropPolicy: /^drop policy if exists "\w+" on public\.\w+$/,
  selectOwn: /^create policy "organizer_follows_select_own" on public\.organizer_follows for select to authenticated using \(follower_id = \(select auth\.uid\(\)\)\)$/,
  restrictive: /^create policy "\w+" on public\.\w+ as restrictive for (all|insert|update|delete) to anon, authenticated (using \(false\)( with check \(false\))?|with check \(false\))$/,
  setFollow: /^create or replace function public\.set_organizer_follow\(p_follower uuid, p_organizer text, p_follow boolean\) returns jsonb language plpgsql security definer set search_path = '' as \$\$.+\$\$$/,
};
const SEQUENCE: Record<string, string[]> = {
  [FOLLOWS]: ["begin", "createTable", "createIndex", "enableRls", "revoke", "grantFollowSelect", "grantFollowSelect",
    "dropPolicy", "selectOwn", "dropPolicy", "restrictive", "dropPolicy", "restrictive", "dropPolicy", "restrictive",
    "createTable", "enableRls", "revoke", "dropPolicy", "restrictive", "setFollow", "revoke", "grantExecute", "commit"],
  [REVIEWS]: ["begin", "createTable", "createIndex", "createIndex", "enableRls", "revoke", "grantReviewWrite", "grantModeration",
    "dropPolicy", "restrictive", "commit"],
};
const kindOf = (statement: string) => {
  const kinds = Object.keys(KINDS).filter(kind => KINDS[kind].test(statement));
  assert.equal(kinds.length, 1, `exactly one allowed kind: ${statement.slice(0, 160)}`);
  return kinds[0];
};
/** Destructive SQL in any form. Run over every statement except set_organizer_follow, whose body is pinned below. */
const DESTRUCTIVE = [
  // "on delete cascade" / "on delete set null" are foreign-key actions, and "for delete to anon" a refusal policy.
  /\bdrop\s+(?!policy\s+if\s+exists\b)/i, /(?<!\bon )\bdelete\b(?! to anon)/i, /\btruncate\b/i, /\binsert\s+into\b/i,
  /\bupdate\s+(only\s+)?[\w."]+\s+set\b/i, /\bcopy\b/i, /\balter\s+column\b/i, /\brename\b/i, /\bdisable\b/i,
  /\bowner\s+to\b/i, /\bexecute\s+(?!on\s+function\b)/i, /\bsecurity\s+definer\b/i, /\bperform\b/i,
];

test("both files are tracked migrations, one version each, that sort after the tables they reference", () => {
  const all = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql")).sort();
  const versions = all.map(name => name.slice(0, 14));
  assert.equal(new Set(versions).size, versions.length, "schema_migrations needs one file per version");
  for (const name of FILES) {
    assert.ok(all.includes(name), name);
    const statements = statementsOf(read(name));
    assert.equal(statements[0], "begin", `${name} runs in one transaction`);
    assert.equal(statements.at(-1), "commit", `${name} runs in one transaction`);
    assert.equal(statements.filter(statement => statement === "begin" || statement === "commit").length, 2, name);
  }
  assert.deepEqual([...FILES].sort(), FILES, "applied in the order listed");
  for (const dependency of ["20261130140000_cause_campaign_v2.sql", "20261201120000_wallet_username_cache.sql",
    "20261203110000_cause_v2_activity.sql", "20261204120300_cause_v2_ops_donate_idx.sql"]) {
    assert.ok(all.includes(dependency), dependency);
    assert.ok(dependency < FILES[0], `${dependency} sorts before ${FILES[0]}`);
  }
});

test("additive only: every statement is on the allowlist, in order, and grants, policies and RLS touch only new tables", () => {
  for (const name of FILES) {
    const statements = statementsOf(read(name));
    const kinds = statements.map(kindOf);
    assert.deepEqual(kinds, SEQUENCE[name], `${name} runs exactly the allowed statements`);
    const created = statements.flatMap(statement => statement.match(/^create table if not exists (public\.\w+) \(/)?.[1] ?? []);
    statements.forEach((statement, index) => {
      const kind = kinds[index];
      if (kind !== "setFollow") for (const pattern of DESTRUCTIVE) assert.doesNotMatch(statement, pattern, `${name}: ${statement.slice(0, 160)}`);
      if (kind === "dropPolicy") {
        const [, policy, table] = statement.match(/^drop policy if exists ("\w+") on (public\.\w+)$/)!;
        assert.ok(statements[index + 1].startsWith(`create policy ${policy} on ${table} `), `${name} re-creates ${policy}`);
      }
      if (!["begin", "commit", "createTable", "setFollow"].includes(kind) && !statement.includes(" function ")) {
        const table = statement.match(/(?:alter table| on) (public\.\w+)/)?.[1];
        assert.ok(table && created.includes(table), `${name}: ${statement.slice(0, 120)} touches only a new table`);
      }
    });
  }
});

test("follows: one row per account and organizer wallet, readable only by its follower, written only by the function", () => {
  const statements = statementsOf(read(FOLLOWS));
  assert.equal(statements[1], normalize(`create table if not exists public.organizer_follows (
    follower_id uuid not null references auth.users (id) on delete cascade,
    organizer_wallet text not null check (organizer_wallet ~ '^G[A-Z2-7]{55}$'),
    created_at timestamptz not null default now(),
    primary key (follower_id, organizer_wallet)
  )`));
  assert.ok(statements.includes("revoke all on public.organizer_follows from public, anon, authenticated, service_role"));
  // Clients never write: no insert, update or delete grant, and restrictive policies refuse them anyway.
  assert.equal(statements.filter(statement => /^grant .* on public\.organizer_follows/.test(statement)).join("\n"),
    "grant select on public.organizer_follows to authenticated\ngrant select on public.organizer_follows to service_role");
  for (const command of ["insert", "update", "delete"])
    assert.ok(statements.some(statement => statement.startsWith(`create policy "organizer_follows_no_client_${command}" on public.organizer_follows as restrictive for ${command} to anon, authenticated`)), command);
  assert.ok(statements.includes("revoke all on public.organizer_follow_rate_limits from public, anon, authenticated, service_role"));
  assert.ok(statements.includes("revoke all on function public.set_organizer_follow(uuid, text, boolean) from public, anon, authenticated"));
});

test("set_organizer_follow refuses your own wallet, changes nothing twice, rate-limits, caps follows and returns only a count", () => {
  const body = statementsOf(read(FOLLOWS)).find(statement => kindOf(statement) === "setFollow")!;
  assert.match(body, /if exists \(select 1 from public\.wallets where user_id = p_follower and public_key = p_organizer\) then return jsonb_build_object\('ok', false, 'code', 'self'\); end if;/);
  assert.match(body, /p_organizer !~ '\^G\[A-Z2-7\]\{55\}\$' then return jsonb_build_object\('ok', false, 'code', 'invalid'\);/);
  // Already in the asked state: return before the rate-limit counter moves.
  assert.ok(body.indexOf("if p_follow = exists (") < body.indexOf("insert into public.organizer_follow_rate_limits"));
  assert.match(body, /interval '10 minutes'/);
  assert.match(body, /if v_count > 30 then return jsonb_build_object\('ok', false, 'code', 'rate_limited'\); end if;/);
  assert.match(body, /if \(select count\(\*\) from public\.organizer_follows where follower_id = p_follower\) >= 500 then return jsonb_build_object\('ok', false, 'code', 'limit'\);/);
  // It writes only its own two tables, never runs dynamic SQL, and returns a count, never follower ids.
  const writes = [...body.matchAll(/\b(?:insert into|delete from|update) (public\.\w+)/g)].map(match => match[1]);
  assert.deepEqual([...new Set(writes)].sort(), ["public.organizer_follow_rate_limits", "public.organizer_follows"]);
  assert.doesNotMatch(body, /\bexecute\b|\barray_agg\b|\bjson_agg\b|'follower_id'/i);
  assert.equal((body.match(/'followers', \(select count\(\*\)::integer from public\.organizer_follows where organizer_wallet = p_organizer\)\)/g) ?? []).length, 2);
});

test("reviews: one comment per confirmed rating transaction, plain text only, and only the moderation flag can change", () => {
  const statements = statementsOf(read(REVIEWS));
  const table = statements[1];
  assert.match(table, /transaction_hash text not null unique check \(transaction_hash ~ '\^\[a-f0-9\]\{64\}\$'\)/);
  assert.match(table, /unique \(contract_id, campaign_id, stage_index, rater_wallet\)/);
  assert.match(table, /foreign key \(contract_id, transaction_hash\) references public\.cause_campaign_v2_operations \(contract_id, transaction_hash\) on delete cascade/);
  assert.match(table, /owner_id uuid not null references auth\.users \(id\) on delete cascade/);
  assert.match(table, /body text not null check \(char_length\(body\) between 1 and 280 and body = btrim\(body\) and body !~ '\[\[:cntrl:\]\]' and body !~ '<\[\/!a-zA-Z\]' and body !~\* '\[a-z\]\[a-z0-9\+\.-\]\*:\/\/' and body !~\* 'www\\\.'\)/);
  assert.match(table, /hidden_at timestamptz, hidden_by uuid references auth\.users \(id\) on delete set null/);
  assert.ok(statements.includes("revoke all on public.cause_v2_reviews from public, anon, authenticated, service_role"));
  assert.doesNotMatch(statements.join("\n"), /grant (update|delete)(?! \(hidden_at, hidden_by\))/, "the text is never updated or deleted by the app");
});

test("each migration carries its rollback (down) notes as comments, never as SQL that runs", () => {
  const downs: Record<string, RegExp[]> = {
    [FOLLOWS]: [/drop function if exists public\.set_organizer_follow\(uuid, text, boolean\);/,
      /drop table if exists public\.organizer_follow_rate_limits;/, /drop table if exists public\.organizer_follows;/],
    [REVIEWS]: [/drop table if exists public\.cause_v2_reviews;/],
  };
  for (const name of FILES) {
    const sql = read(name);
    const start = sql.indexOf("-- Rollback (down).");
    assert.ok(start > 0 && start < sql.indexOf("\nbegin;"), `${name} has rollback notes before begin;`);
    const notes = sql.slice(start, sql.indexOf("\nbegin;"));
    for (const line of notes.trim().split("\n")) assert.match(line, /^--/, `${name}: rollback notes are comments`);
    for (const pattern of downs[name]) assert.match(notes, pattern, `${name}: ${pattern}`);
    assert.doesNotMatch(statementsOf(sql).join("\n"), /\bdrop (table|function)\b/, `${name}: the rollback never runs`);
  }
});

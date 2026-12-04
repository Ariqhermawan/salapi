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

/**
 * set_organizer_follow, replayed: no Postgres runs in these tests, so the function's decisions are replayed by a small
 * model whose comparisons and limits are read out of the SQL itself (the window test, the rate-limit test, the counter
 * cap and the follow cap). Flip a comparison or change a number in the migration and a scenario below fails.
 */
function followModel() {
  const body = statementsOf(read(FOLLOWS)).find(statement => kindOf(statement) === "setFollow")!;
  const window = [...body.matchAll(/public\.organizer_follow_rate_limits\.window_started_at (<=|<|>=|>) v_now - interval '(\d+) minutes' then/g)];
  assert.equal(window.length, 2, "both CASE arms test the same window");
  assert.deepEqual(window[0].slice(1), window[1].slice(1));
  const limit = body.match(/if v_count (<=|<|>=|>) (\d+) then return jsonb_build_object\('ok', false, 'code', 'rate_limited'\)/);
  const cap = body.match(/where follower_id = p_follower\) (<=|<|>=|>) (\d+) then return jsonb_build_object\('ok', false, 'code', 'limit'\)/);
  const least = body.match(/least\(public\.organizer_follow_rate_limits\.change_count \+ 1, (\d+)\)/);
  assert.ok(limit && cap && least, "the function keeps its rate limit, follow cap and counter cap");
  // Order matters: refuse self, then skip a no-op, then count the change, then check the cap, then write.
  const order = ["code', 'self'", "if p_follow = exists (", "insert into public.organizer_follow_rate_limits", "'rate_limited'", "'limit'",
    "insert into public.organizer_follows", "delete from public.organizer_follows"].map(text => body.indexOf(text));
  assert.ok(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1])), `statement order ${order}`);
  const compare = (op: string, a: number, b: number) => op === "<=" ? a <= b : op === "<" ? a < b : op === ">=" ? a >= b : a > b;
  const minutes = Number(window[0][2]) * 60_000;
  const follows = new Set<string>();
  const limits = new Map<string, { start: number; count: number }>();
  const wallets = new Map<string, string>();
  function call(follower: string, organizer: string, follow: boolean, now: number) {
    if (wallets.get(follower) === organizer) return { ok: false, code: "self" };
    const key = `${follower}|${organizer}`;
    const count = () => [...follows].filter(item => item.endsWith(`|${organizer}`)).length;
    if (follows.has(key) === follow) return { ok: true, following: follow, followers: count() };
    const row = limits.get(follower);
    const next = !row ? { start: now, count: 1 } : compare(window[0][1], row.start, now - minutes) ? { start: now, count: 1 }
      : { start: row.start, count: Math.min(row.count + 1, Number(least![1])) };
    limits.set(follower, next);
    if (compare(limit![1], next.count, Number(limit![2]))) return { ok: false, code: "rate_limited" };
    if (follow) {
      if (compare(cap![1], [...follows].filter(item => item.startsWith(`${follower}|`)).length, Number(cap![2]))) return { ok: false, code: "limit" };
      follows.add(key);
    } else follows.delete(key);
    return { ok: true, following: follow, followers: count() };
  }
  return { call, follows, wallets, limits };
}

test("set_organizer_follow, replayed from its own SQL: self refused, no-op skipped, 30 changes per 10 minutes, 500 follows", () => {
  const org = (n: number) => `G${String(n).padStart(55, "A")}`;
  const t0 = Date.parse("2026-12-04T00:00:00Z");

  const self = followModel();
  self.wallets.set("me", org(1));
  assert.deepEqual(self.call("me", org(1), true, t0), { ok: false, code: "self" });
  assert.equal(self.limits.size, 0, "a refused self-follow is not counted");

  // 30 changes in the window pass, the 31st is refused; a no-op never counts.
  const rate = followModel();
  for (let n = 0; n < 30; n += 1) assert.equal(rate.call("me", org(2), n % 2 === 0, t0 + n).ok, true, `change ${n + 1}`);
  assert.deepEqual(rate.call("me", org(2), false, t0 + 31), { ok: true, following: false, followers: 0 }, "already unfollowed: a no-op");
  assert.deepEqual(rate.call("me", org(2), true, t0 + 32), { ok: false, code: "rate_limited" });
  assert.deepEqual(rate.call("me", org(2), true, t0 + 10 * 60_000 - 1), { ok: false, code: "rate_limited" }, "still inside the window");
  assert.equal(rate.call("me", org(2), true, t0 + 10 * 60_000).ok, true, "exactly 10 minutes later the window starts again");
  assert.equal(rate.limits.get("me")?.count, 1);

  // 500 followed organizers at most (the window is reset between batches so the rate limit stays out of the way).
  const cap = followModel();
  for (let n = 0; n < 499; n += 1) assert.equal(cap.call("me", org(1000 + n), true, t0 + Math.floor(n / 30) * 10 * 60_000).ok, true, `follow ${n + 1}`);
  const later = t0 + 100 * 10 * 60_000;
  assert.equal(cap.call("me", org(5000), true, later).ok, true, "the 500th follow is allowed");
  assert.deepEqual(cap.call("me", org(5001), true, later + 1), { ok: false, code: "limit" }, "the 501st is refused");
  assert.equal(cap.call("me", org(5000), false, later + 2).ok, true, "unfollowing is never capped");
  assert.equal(cap.call("other", org(5000), true, later + 3).ok, true, "the cap is per follower");
});

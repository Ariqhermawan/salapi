// A table made by a migration is closed to browsers (row level security) and open to our server (a grant to
// service_role: new tables here get none by themselves). 20261120064239 forgot the grant, so the snapshot cron's saves
// were refused until 20261120065553 (20 Nov 2026). The setup files beside the migrations follow the same rule: wallets.sql
// had no grant until 2 Jan 2027, so on a new project nobody could sign in. Reads the files only; no database is touched.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const sqlIn = (folder: URL, prefix = "") => readdirSync(folder).filter(name => name.endsWith(".sql")).sort().map(name => prefix + name);
const files = [...sqlIn(new URL("../", MIGRATIONS), "../"), ...sqlIn(MIGRATIONS)];
const read = (names: string[]) => names.map(name => readFileSync(new URL(name, MIGRATIONS), "utf8")).join("\n");

/** Tables our server never touches by itself, each with the reason. */
const NO_GRANT: Record<string, string> = {
  "public.organizer_follow_rate_limits": "only the database function set_organizer_follow() reads and writes it",
};

/** What each new table still misses after the whole run. A grant may span lines, name columns and list many tables. */
function missingAccess(sql: string): string[] {
  const statements = sql.replace(/--.*$/gm, "").toLowerCase().replace(/"/g, "").replace(/\s+/g, " ").split(";");
  const tables = new Map<string, Set<string>>();
  const named = (table = "") => table && (table.includes(".") ? table : `public.${table}`);
  for (const statement of statements) {
    const created = named(/\bcreate table (?:if not exists )?([\w.]+)/.exec(statement)?.[1]);
    if (created && !tables.has(created)) tables.set(created, new Set(["row level security", "a grant to service_role"]));
    const dropped = named(/\bdrop table (?:if exists )?([\w.]+)/.exec(statement)?.[1]);
    if (dropped) tables.delete(dropped);
    const secured = named(/\balter table (?:if exists )?(?:only )?([\w.]+) enable row level security/.exec(statement)?.[1]);
    if (secured) tables.get(secured)?.delete("row level security");
    const grant = /\bgrant .+? on (?:table )?([\w., ]+) to ([\w, ]+)$/.exec(statement.trim());
    if (grant?.[2].split(/, ?/).includes("service_role"))
      for (const table of grant[1] === "all tables in schema public" ? tables.keys() : grant[1].split(/, ?/).map(name => named(name.trim())))
        tables.get(table)?.delete("a grant to service_role");
  }
  return [...tables].flatMap(([table, missing]) => [...missing].map(what => `${table}: ${what}`));
}

test("every table a setup file or a migration makes has row level security and a grant to service_role", () => {
  assert.deepEqual(missingAccess(read(files)), Object.keys(NO_GRANT).map(table => `${table}: a grant to service_role`),
    "Add `alter table … enable row level security;` and `grant … on … to service_role;` to the file, or a reason to NO_GRANT here.");
});

test("it fails on the migration that forgot the grant, and on one without row level security", () => {
  assert.deepEqual(missingAccess(read(["20261120064239_admin_account_snapshots.sql"])),
    ["public.admin_account_snapshots: a grant to service_role"]);
  assert.deepEqual(missingAccess("create table public.a (id int);\ngrant select, insert (id),\n  update on public.b, public.a\n  to service_role;"),
    ["public.a: row level security"]);
  const secured = (table: string) => `create table ${table} (id int); alter table ${table} enable row level security;`;
  assert.deepEqual(missingAccess(`${secured("a")} grant select on public.a to service_role; ${secured("public.b")}`), ["public.b: a grant to service_role"]);
  assert.deepEqual(missingAccess(`${secured("a")} grant all on all tables in schema public to service_role; ${secured("b")}`), ["public.b: a grant to service_role"]);
});

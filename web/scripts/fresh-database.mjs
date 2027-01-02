// Everything an empty Supabase project needs, in one folder the Supabase CLI can run (README, "The full app, with your own
// services"): the setup files of supabase/ first, then every migration. Production got those files by hand before migrations
// were tracked, so the CLI pointed at supabase/ itself stops at the first migration that changes one of their tables.
// It only copies files. After a `git pull`, run it again and then `db push` as before, or `supabase migration up --workdir
// .database` for a local Supabase (its `start` runs SQL the first time only): each runs just the migrations that are new.
import { cpSync, existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../supabase/", import.meta.url)), to = fileURLToPath(new URL("../.database/supabase/", import.meta.url));
rmSync(`${to}migrations`, { recursive: true, force: true });
cpSync(`${from}migrations`, `${to}migrations`, { recursive: true });
// The CLI runs files by the number in their name, and remembers each number it ran. New SQL therefore goes into migrations/:
// another setup file would move the numbers of these.
const setup = readdirSync(from).filter(name => name.endsWith(".sql")).sort();
setup.forEach((name, index) => cpSync(from + name, `${to}migrations/${20260101000000 + index}_${name}`));
// For the local Supabase only. Every table names who may use it, so none is opened by default; yours to edit afterwards.
if (!existsSync(`${to}config.toml`)) writeFileSync(`${to}config.toml`, `project_id = "salapi"

[api]
auto_expose_new_tables = false

[auth]
site_url = "http://localhost:3000"
`);
console.log(`${setup.length} setup files and ${readdirSync(`${to}migrations`).length - setup.length} migrations are ready in web/.database`);

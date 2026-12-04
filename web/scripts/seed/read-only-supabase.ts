// A read-only view of the service-role Supabase client for dry runs: selects (and the auth user read) pass through,
// every write path throws before it reaches the network. The history dry run reads real rows (wallet custody, drafts,
// follows, comments, pending operations) through this, so a mistake in a dry-run code path can never write.
type Client = { from(table: string): unknown; rpc?: unknown; storage?: unknown; auth: { admin: { getUserById(id: string): Promise<unknown> } } };

const WRITES = new Set(["insert", "update", "upsert", "delete"]);
const refuse = (what: string) => () => { throw new Error(`Dry run is read-only: ${what} was refused.`); };

export function readOnlySupabase<T extends Client>(client: T): T {
  const guardBuilder = (builder: object, table: string): object => new Proxy(builder, {
    get(target, property, receiver) {
      if (typeof property === "string" && WRITES.has(property)) return refuse(`${property} on ${table}`);
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return new Proxy(client, {
    get(target, property, receiver) {
      if (property === "from") return (table: string) => guardBuilder(target.from(table) as object, table);
      if (property === "rpc") return refuse("rpc");
      if (property === "storage") return { from: (bucket: string) => new Proxy({}, { get: (_, name) => refuse(`storage ${String(name)} in ${bucket}`) }) };
      if (property === "auth") return { admin: { getUserById: (id: string) => target.auth.admin.getUserById(id) } };
      return Reflect.get(target, property, receiver);
    },
  });
}

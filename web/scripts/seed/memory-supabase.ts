// An in-memory stand-in for the service-role Supabase client, covering exactly the query and storage calls the
// Cause v2 draft pipeline (lib/server/causeV1Drafts.ts) makes. The dry run and the tests run the real pipeline
// against it, so every validator executes while nothing leaves the process.
import { randomUUID } from "node:crypto";

type Row = Record<string, unknown>;
type Filter = { kind: "eq" | "in" | "gte" | "is"; key: string; value: unknown };
type Result = { data: unknown; error: { message: string } | null };

const TABLE_DEFAULTS: Record<string, () => Row> = {
  cause_campaign_v2_drafts: () => ({
    draft_id: randomUUID(), status: "draft", beneficiary_wallet: null, campaign_id: null, public_media: [],
    beneficiary_proofs: [], metadata_json: null, metadata_hash: null, transaction_hash: null, public_acknowledged: false,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), published_at: null,
  }),
};

export type MemorySupabase = ReturnType<typeof createMemorySupabase>;

export function createMemorySupabase() {
  const tables = new Map<string, Row[]>();
  const objects = new Map<string, { bytes: Uint8Array; type: string }>();
  const tickets = new Map<string, string>();
  const writes: string[] = [];
  const table = (name: string) => { if (!tables.has(name)) tables.set(name, []); return tables.get(name)!; };

  function query(name: string) {
    let operation: "select" | "insert" | "update" = "select";
    let payload: Row = {};
    let columns: string | null = null;
    let head = false;
    let counted = false;
    const filters: Filter[] = [];
    let order: { key: string; ascending: boolean } | null = null;
    let limit: number | null = null;
    let range: [number, number] | null = null;
    const project = (row: Row) => !columns || columns === "*" ? { ...row }
      : Object.fromEntries(columns.split(",").map(column => column.trim()).map(column => [column, row[column] ?? null]));
    const matches = (row: Row) => filters.every(filter => filter.kind === "eq" ? row[filter.key] === filter.value
      : filter.kind === "is" ? (row[filter.key] ?? null) === filter.value
      : filter.kind === "gte" ? String(row[filter.key] ?? "") >= String(filter.value)
      : Array.isArray(filter.value) && filter.value.includes(row[filter.key]));
    function run(): Row[] {
      const rows = table(name);
      if (operation === "insert") {
        const row = { ...(TABLE_DEFAULTS[name]?.() ?? {}), ...structuredClone(payload) };
        rows.push(row);
        writes.push(`insert ${name}`);
        return [row];
      }
      let selected = rows.filter(matches);
      if (operation === "update") {
        for (const row of selected) Object.assign(row, structuredClone(payload));
        if (selected.length) writes.push(`update ${name}`);
      }
      if (order) {
        const { key, ascending } = order;
        selected = [...selected].sort((a, b) => String(a[key]).localeCompare(String(b[key])) * (ascending ? 1 : -1));
      }
      if (range) selected = selected.slice(range[0], range[1] + 1);
      if (limit !== null) selected = selected.slice(0, limit);
      return selected;
    }
    const finish = (rows: Row[], mode: "many" | "single" | "maybe"): Result & { count?: number } => {
      const data = rows.map(project);
      if (mode === "many" && head) return { data: null, error: null, count: rows.length };
      if (mode === "many") return { data: operation === "select" || columns ? data : null, error: null, ...(counted ? { count: rows.length } : {}) };
      if (data.length > 1 || mode === "single" && data.length !== 1) return { data: null, error: { message: "Expected one row" } };
      return { data: data[0] ?? null, error: null };
    };
    const builder = {
      select(value = "*", options?: { count?: string; head?: boolean }) {
        columns = value; head = options?.head === true; counted = typeof options?.count === "string"; return builder;
      },
      insert(value: Row) { operation = "insert"; payload = value; return builder; },
      update(value: Row) { operation = "update"; payload = value; return builder; },
      eq(key: string, value: unknown) { filters.push({ kind: "eq", key, value }); return builder; },
      in(key: string, value: unknown[]) { filters.push({ kind: "in", key, value }); return builder; },
      gte(key: string, value: unknown) { filters.push({ kind: "gte", key, value }); return builder; },
      is(key: string, value: unknown) { filters.push({ kind: "is", key, value }); return builder; },
      order(key: string, options?: { ascending?: boolean }) { order ??= { key, ascending: options?.ascending !== false }; return builder; },
      limit(value: number) { limit = value; return builder; },
      range(from: number, to: number) { range = [from, to]; return builder; },
      abortSignal() { return builder; },
      async single() { return finish(run(), "single"); },
      async maybeSingle() { return finish(run(), "maybe"); },
      then<T>(resolve: (value: Result & { count?: number }) => T, reject?: (reason: unknown) => T) {
        try { return Promise.resolve(resolve(finish(run(), "many"))); } catch (error) { return reject ? Promise.resolve(reject(error)) : Promise.reject(error); }
      },
    };
    return builder;
  }

  const toBytes = (body: unknown) => body instanceof Uint8Array ? new Uint8Array(body) : new Uint8Array(0);
  function bucket(name: string) {
    const key = (path: string) => `${name}/${path}`;
    return {
      async createSignedUploadUrl(path: string) {
        const token = randomUUID();
        tickets.set(key(path), token);
        return { data: { path, token, signedUrl: `memory://${name}/${path}` }, error: null };
      },
      async uploadToSignedUrl(path: string, token: string, body: unknown, options?: { contentType?: string; upsert?: boolean }) {
        if (tickets.get(key(path)) !== token) return { data: null, error: { message: "Invalid upload ticket" } };
        if (objects.has(key(path)) && !options?.upsert) return { data: null, error: { message: "Object exists" } };
        objects.set(key(path), { bytes: toBytes(body), type: options?.contentType ?? "application/octet-stream" });
        writes.push(`upload ${name}`);
        return { data: { path, fullPath: key(path) }, error: null };
      },
      async upload(path: string, body: unknown, options?: { contentType?: string; upsert?: boolean }) {
        if (objects.has(key(path)) && !options?.upsert) return { data: null, error: { message: "Object exists" } };
        objects.set(key(path), { bytes: toBytes(body), type: options?.contentType ?? "application/octet-stream" });
        writes.push(`upload ${name}`);
        return { data: { path, fullPath: key(path) }, error: null };
      },
      async download(path: string) {
        const object = objects.get(key(path));
        return object ? { data: new Blob([Buffer.from(object.bytes)], { type: object.type }), error: null }
          : { data: null, error: { message: "Object not found" } };
      },
      async remove(paths: string[]) {
        for (const path of paths) objects.delete(key(path));
        return { data: paths.map(path => ({ name: path })), error: null };
      },
    };
  }

  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  /** Database functions: each call is recorded and answered by the handler a test or dry run registered for it. */
  const handlers = new Map<string, (args: Record<string, unknown>) => unknown>();
  function rpc(name: string, args: Record<string, unknown> = {}) {
    calls.push({ name, args: structuredClone(args) });
    writes.push(`rpc ${name}`);
    const handler = handlers.get(name);
    const result: Result = handler ? { data: handler(args), error: null } : { data: null, error: { message: `No in-memory function ${name}` } };
    const pending = { abortSignal() { return pending; },
      then<T>(resolve: (value: Result) => T, reject?: (reason: unknown) => T) { return Promise.resolve(result).then(resolve, reject); } };
    return pending;
  }

  return {
    from: query,
    rpc,
    storage: { from: bucket },
    /** Test and dry-run helpers. Never part of the real client. */
    memory: {
      rows: (name: string) => table(name),
      object: (bucketName: string, path: string) => objects.get(`${bucketName}/${path}`) ?? null,
      writes: () => [...writes],
      rpcCalls: () => calls.map(call => ({ ...call })),
      onRpc: (name: string, handler: (args: Record<string, unknown>) => unknown) => { handlers.set(name, handler); },
    },
  };
}

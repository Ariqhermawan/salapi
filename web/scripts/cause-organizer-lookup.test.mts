import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { organizerRating } from "../lib/organizer-rating.ts";
import { causeV1RatingTotals } from "../lib/cause-v1-detail.ts";
import { parseCauseV1Id } from "../lib/cause-v1-route.ts";

const source = readFileSync(new URL("../lib/server/causeOrganizer.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function harness(rowCount = 1) {
  let release: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const count = { username: 0, campaign: 0, publications: 0 };
  const modules: Record<string, unknown> = {
    "server-only": {},
    "@/lib/cause-campaign-v1": { parseCauseV1Campaign: (value: unknown) => value },
    "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (value: unknown) => value },
    "@/lib/cause-v1-detail": { causeV1RatingTotals },
    "@/lib/cause-v1-route": { parseCauseV1Id },
    "@/lib/organizer-rating": { organizerRating },
    "@/lib/server/causeCampaignV1": { verifiedCauseV1Deployment: async () => "v1" },
    "@/lib/server/causeCampaignV2": { verifiedCauseV2Deployment: async () => "v2" },
    "@/lib/server/causeV1Drafts": {
      async readPublishedOrganizerCauses(_contract: string, _wallet: string, limit: number) {
        count.publications++;
        assert.equal(limit, 33);
        return Array.from({ length: rowCount }, (_, index) => ({ campaign_id: String(index + 1), metadata_hash: "match" }));
      },
    },
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => "v1",
      causeCampaignV2Id: () => "v2",
      CONTRACTS: { usernameRegistry: "registry", tokenXlmSac: "token" },
      sc: { addr: (value: string) => value, u64: (value: bigint) => value },
      async readContract(contract: string, method: string, args: unknown[]) {
        if (method === "username_of") {
          count.username++;
          await gate;
          return "registered_handle";
        }
        count.campaign++;
        return { id: String(args[0]), config: { creator: "wallet-0", token: "token" }, metadataHash: "match",
          unlisted: false, state: "Released", total: "1000",
          stages: [{ ratingsCount: 2, ratingsSum: contract === "v1" ? 9 : 7 }] };
      },
    },
  };
  const exported = {};
  runInNewContext(code, { exports: exported, require: (name: string) => modules[name] });
  return { api: exported as typeof import("../lib/server/causeOrganizer.ts"), count, release: () => release() };
}

test("organizer ratings coalesce and cache lookups with a bounded distinct-wallet concurrency", async () => {
  const { api, count, release } = harness();
  const first = api.publicCauseOrganizer("wallet-0");
  assert.equal(api.publicCauseOrganizer("wallet-0"), first);
  const remaining = ["wallet-1", "wallet-2", "wallet-3"].map(wallet => api.publicCauseOrganizer(wallet));
  assert.equal((await api.publicCauseOrganizer("wallet-4")).rating, null);
  assert.equal(count.username, 4);
  release();
  await Promise.all(remaining);
  const result = await first;
  assert.equal(result.handle, "registered_handle");
  assert.deepEqual(result.rating, { count: 4, figure: "4.0" });
  assert.equal(api.publicCauseOrganizer("wallet-0"), first);
  assert.equal(count.publications, 8);
});

test("a history above the combined v1/v2 row cap cannot fan out to Stellar or produce a partial average", async () => {
  const { api, count, release } = harness(17);
  const result = api.publicCauseOrganizer("wallet-0");
  release();
  assert.equal((await result).rating, null);
  assert.equal(count.campaign, 0);
  assert.equal(count.publications, 2);
});

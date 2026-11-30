import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isAdminHost, hostHeaderName } from "../lib/admin-host.ts";
import { isCauseReportStatus } from "../lib/cause-reports.ts";
import { privateHeaders as reporterHeaders, reportResponse, reportSubmissionResponse, sameOriginRequest } from "../app/api/cause-reports/http.ts";

const adminId = "00000000-0000-4000-8000-0000000000aa";
const privateHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
type TestModule = Record<string, unknown>;
const httpSource = ts.transpileModule(readFileSync(new URL("../app/api/admin/cause-reports/http.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function adminHttp(access: { status: string; userId?: string }, calls = { access: 0 }): TestModule {
  const api: TestModule = {};
  runInNewContext(httpSource, { exports: api, Response, URL, TextDecoder, process: { env: { NODE_ENV: "production" } }, require(name: string) {
    if (name === "@/lib/server/adminAccess") return { async readAdminAccess() { calls.access++; return access; } };
    if (name === "@/lib/admin-host") return { isAdminHost, hostHeaderName };
    if (name === "@/lib/server/readRequestBodyUpTo") return { async readRequestBodyUpTo() { return new Uint8Array(); } };
    if (name === "../../cause-reports/http") return { privateHeaders };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return api;
}

function request(host: string) {
  return new Request(`https://${host}/api/admin/cause-reports`, { headers: { host } });
}

function loadRoute(path: string, service: Record<string, (...args: unknown[]) => unknown>, accessStatus = "admin"): TestModule {
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const http = adminHttp({ status: accessStatus, userId: adminId });
  const api: TestModule = {};
  runInNewContext(source, { exports: api, Response, URL, Request, TextDecoder, process: { env: { NODE_ENV: "production" } }, require(name: string) {
    if (name === "@/lib/cause-reports") return { isCauseReportStatus };
    if (name === "@/lib/server/causeReports") return service;
    if (name === "./http" || name === "../http" || name === "../../http") return {
      ...http,
      async boundedJson(input: Request) { try { return await input.json(); } catch { return null; } },
    };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return api;
}

function patchRequest(status = "under_review") {
  return new Request("https://admin.salapi.app/api/admin/cause-reports/00000000-0000-4000-8000-000000000003", {
    method: "PATCH",
    headers: { host: "admin.salapi.app", origin: "https://admin.salapi.app", "content-type": "application/json" },
    body: JSON.stringify({ expectedStatus: "received", status }),
  });
}

test("moderator API auth rejects app and unapproved hosts before checking identity", async () => {
  const calls = { access: 0 };
  const api = adminHttp({ status: "admin", userId: adminId }, calls);
  const moderatorFor = api.moderatorFor as (request: Request) => Promise<{ userId: string } | Response>;
  const appHost = await moderatorFor(request("salapi.app"));
  assert.ok(appHost instanceof Response);
  assert.equal(appHost.status, 404);
  assert.equal(calls.access, 0);

  const otherAdminHost = await moderatorFor(request("admin.example.com"));
  assert.ok(otherAdminHost instanceof Response);
  assert.equal(otherAdminHost.status, 404);
  assert.equal(calls.access, 0);
});

test("moderator API distinguishes sign-in, denied, unavailable, and moderator sessions", async () => {
  for (const [status, expected] of [["signin", 401], ["denied", 403], ["unavailable", 503]] as const) {
    const value = await (adminHttp({ status }).moderatorFor as (request: Request) => Promise<{ userId: string } | Response>)(request("admin.salapi.app"));
    assert.ok(value instanceof Response);
    assert.equal(value.status, expected);
    assert.equal(value.headers.get("x-robots-tag"), "noindex, nofollow");
  }
  const moderator = await (adminHttp({ status: "admin", userId: adminId }).moderatorFor as (request: Request) => Promise<{ userId: string } | Response>)(request("admin.salapi.app"));
  assert.ok(!(moderator instanceof Response));
  assert.equal(moderator.userId, adminId);
  const local = await (adminHttp({ status: "admin", userId: adminId }).moderatorFor as (request: Request) => Promise<{ userId: string } | Response>)(request("admin.localhost"));
  assert.ok(!(local instanceof Response));
  assert.equal(local.userId, adminId);
});

test("moderation list, status, and evidence endpoints share the host and moderator gate", () => {
  for (const path of [
    "../app/api/admin/cause-reports/route.ts",
    "../app/api/admin/cause-reports/[id]/route.ts",
    "../app/api/admin/cause-reports/[id]/evidence/route.ts",
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /moderatorFor\(request\)/, path);
    assert.match(source, /isModerator\(moderator\)/, path);
  }
});

test("moderation endpoints return the expected success and failure status codes", async () => {
  const list = loadRoute("../app/api/admin/cause-reports/route.ts", {
    async listCauseReportsForModerators() { return { ok: true, reports: [] }; },
  });
  const getList = list.GET as (request: Request) => Promise<Response>;
  assert.equal((await getList(request("admin.salapi.app"))).status, 200);
  assert.equal((await getList(request("salapi.app"))).status, 404);
  assert.equal((await getList(new Request("https://admin.salapi.app/api/admin/cause-reports?status=bad", { headers: { host: "admin.salapi.app" } }))).status, 400);

  for (const [result, expected] of [
    [{ ok: true, status: "under_review", alreadySet: false }, 200],
    [{ ok: false, code: "not_found", error: "missing" }, 404],
    [{ ok: false, code: "conflict", error: "changed" }, 409],
    [{ ok: false, code: "invalid_transition", error: "invalid" }, 409],
    [{ ok: false, code: "invalid_input", error: "invalid" }, 400],
    [{ ok: false, code: "unavailable", error: "offline" }, 503],
  ] as const) {
    const patch = loadRoute("../app/api/admin/cause-reports/[id]/route.ts", {
      async transitionCauseReport() { return result; },
    });
    const handler = patch.PATCH as (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
    const response = await handler(patchRequest(), { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }) });
    assert.equal(response.status, expected);
  }

  const evidence = loadRoute("../app/api/admin/cause-reports/[id]/evidence/route.ts", {
    async signedCauseReportEvidence() { return { ok: true, files: [] }; },
  });
  const getEvidence = evidence.GET as (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
  assert.equal((await getEvidence(request("admin.salapi.app"), { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }) })).status, 200);
  const missingEvidence = loadRoute("../app/api/admin/cause-reports/[id]/evidence/route.ts", {
    async signedCauseReportEvidence() { return { ok: false, code: "not_found", error: "missing" }; },
  });
  const getMissingEvidence = missingEvidence.GET as (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
  assert.equal((await getMissingEvidence(request("admin.salapi.app"), { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000003" }) })).status, 404);
});

test("authenticated own-reports GET returns the verified owner ID and fails closed before reading rows", async () => {
  const source = ts.transpileModule(readFileSync(new URL("../app/api/cause-reports/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let reads = 0;
  const api: TestModule = {};
  runInNewContext(source, { exports: api, Response, URL, Request, TextDecoder, process: { env: { NODE_ENV: "production" } }, require(name: string) {
    if (name === "@/lib/server/causeReports") return {
      async causeReportIdentity() { return { ok: true, reporterId: adminId }; },
      async readCauseReportsForReporter(ownerId: string) { reads++; return { ok: true, ownerId, reports: [{ id: "report-1" }] }; },
      async submitCauseReport() { return { ok: true }; },
    };
    if (name === "@/lib/server/readRequestBodyUpTo") return { async readRequestBodyUpTo() { return new Uint8Array(); } };
    if (name === "./http") return { privateHeaders: reporterHeaders, reportResponse, reportSubmissionResponse, sameOriginRequest };
    throw new Error(`Unexpected import: ${name}`);
  } });
  const get = api.GET as (request: Request) => Promise<Response>;
  const response = await get(new Request("https://salapi.app/api/cause-reports", { headers: { host: "salapi.app" } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, ownerId: adminId, reports: [{ id: "report-1" }] });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(reads, 1);

  const unauthenticatedApi: TestModule = {};
  runInNewContext(source, { exports: unauthenticatedApi, Response, URL, Request, TextDecoder, process: { env: { NODE_ENV: "production" } }, require(name: string) {
    if (name === "@/lib/server/causeReports") return {
      async causeReportIdentity() { return { ok: false, code: "unauthenticated", error: "Sign in" }; },
      async readCauseReportsForReporter() { reads++; return { ok: true, ownerId: adminId, reports: [] }; },
      async submitCauseReport() { return { ok: true }; },
    };
    if (name === "@/lib/server/readRequestBodyUpTo") return { async readRequestBodyUpTo() { return new Uint8Array(); } };
    if (name === "./http") return { privateHeaders: reporterHeaders, reportResponse, reportSubmissionResponse, sameOriginRequest };
    throw new Error(`Unexpected import: ${name}`);
  } });
  const unauthenticatedGet = unauthenticatedApi.GET as (request: Request) => Promise<Response>;
  assert.equal((await unauthenticatedGet(new Request("https://salapi.app/api/cause-reports", { headers: { host: "salapi.app" } }))).status, 401);
  assert.equal(reads, 1);
});

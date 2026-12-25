// Admin panel: a standalone document that works without its one script (outside the phone-frame app
// shell, like Catatu's admin.html), served at "/" of the admin.* host through
// the proxy rewrite in proxy.ts. Every request re-checks the host and the admin
// gate on the server; nothing here is cached or prerendered.
import { readAdminAccess, type AdminAccess } from "@/lib/server/adminAccess";
import { parseAccountMark, readAccounts, setAccountMark, teamIds } from "@/lib/server/accountSegments";
import { loadAccountRows, loadAdminDirectory } from "@/lib/server/adminDirectory";
import { readSnapshotState } from "@/lib/server/adminSnapshot";
import { loadDirectoryIdentity, loadVerifications } from "@/lib/server/adminIdentity";
import { loadAdminUserDetail, loadCauseTitles } from "@/lib/server/adminUserDetail";
import { renderAdminUserDetail, renderAdminUserMissing } from "@/lib/admin-detail-view";
import { hostHeaderName, isAdminHost } from "@/lib/admin-host";
import { ADMIN_PAGE_SIZE, asksForUsers, filterUsers, markTeam, parseAdminIds, parseAdminQuery } from "@/lib/admin-users";
import { renderAdminDocument, renderAdminGate, renderAdminPanel, type AdminViewer } from "@/lib/admin-view";
import type { SafeHtml } from "@/lib/admin-html";
import { causesHref, renderCausesPage } from "@/lib/admin-causes-view";
import { salapiFeeBps } from "@/lib/server/causeDeployments";
import { loadAdminCauses } from "@/lib/server/adminCauses";
import { addCauseControl, parseCauseControl } from "@/lib/server/causeControls";
import { parseFold, setAdminFold } from "@/lib/server/adminFolds";
import { renderCauseReportsInbox, type AdminCauseReport } from "@/lib/admin-cause-reports-view";
import { adminCauseReviewsUrl, renderCauseReviewsQueue, type AdminCauseReviewFilter } from "@/lib/admin-cause-reviews-view";
import { adminReviewCause, listCauseV2ReviewsForModerators, setCauseV2ReviewHidden } from "@/lib/server/causeV2Reviews";
import { adminCauseCommentsUrl, renderCauseCommentsQueue } from "@/lib/admin-cause-comments-view";
import { listCauseDonorCommentsForModerators, setCauseDonorCommentHidden } from "@/lib/server/causeDonorComments";
import { isCauseReportStatus, isReportUuid } from "@/lib/cause-reports";
import { getCauseReportForModerators, listCauseReportsForModerators, reportedCauseV5, signedCauseReportEvidence, transitionCauseReport } from "@/lib/server/causeReports";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";
import { XLSX_TYPE, adminUsersXlsx, xlsxFilename } from "@/lib/admin-xlsx";
import { renderMoneyPage, type MoneyData } from "@/lib/admin-money-view";
import { FeeLedgerMissing, forgetFeeLedger, isRecent, loadFeeLedger } from "@/lib/server/feeLedger";
import { knownSponsorLimits, lastSponsorLimits, loadSponsorLimits } from "@/lib/server/adminGasFee";
import { adminFeeWalletsUrl, isFeeMoveProblem, renderFeeMove, type FeeMoveProblem, type FeeWalletsData } from "@/lib/admin-fee-wallets";
import { loadFeeWallets } from "@/lib/server/adminFeeWallets";
import { confirmFeeWalletMove, prepareFeeWalletMove, readFeeWalletMove } from "@/lib/server/feeWalletMoves";
import { renderRampPanel } from "@/lib/admin-ramp";
import { loadAdminRamp } from "@/lib/server/adminRamp";
import { adminFeedbackFilter, adminFeedbackUrl, renderFeedbackInbox } from "@/lib/admin-feedback-view";
import { listFeedbackForModerators, setFeedbackHandled } from "@/lib/server/adminFeedback";
import { loadUserDevices } from "@/lib/server/userDevices";
import { devicesByUser } from "@/lib/admin-devices";
import { markIdentity } from "@/lib/admin-identity";
import { renderVerificationsPanel, verificationsFilter } from "@/lib/admin-verifications-view";
import { adminReceiptsFilter, renderReceiptDetail, renderReceiptsPanel } from "@/lib/admin-receipts-view";
import { getReceiptForAdmin, listReceiptsForAdmin } from "@/lib/server/adminReceipts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const APP_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app";
const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
};
/** The sections that take a form. */
const WRITES = new Set(["causes", "cause-reports", "cause-reviews", "cause-comments", "fee-wallets", "feedback", "folds", "users"]);
const GATE_STATUS = { signin: 401, denied: 403, unavailable: 503 } as const;

type Doc = (title: string, body: SafeHtml) => string;
/** The proxy's per-request CSP nonce lets the panel's one script run. */
const docFor = (request: Request): Doc => (title, body) => renderAdminDocument(title, body, request.headers.get("x-nonce"));
type Admin = Extract<AdminAccess, { status: "admin" }>;
const viewerOf = ({ userId, email, folded }: Admin): AdminViewer => ({ viewerId: userId, viewerEmail: email, appUrl: APP_URL, folded });

/** What one part of a page needs. When it cannot be read the part says so itself, and the reason is logged. */
const orNull = <T,>(what: string, read: Promise<T>): Promise<T | null> => read.catch(error => {
  console.error(`[admin] ${what} read failed`, error instanceof Error ? error.message : "unknown error");
  return null;
});

/** The daily snapshot: null when there is none yet, undefined when it could not be read. */
const readSnapshot = () => readSnapshotState().catch(error => { console.error("[admin] snapshot read failed", error instanceof Error ? error.message : "unknown error"); return undefined; });

/** On a page that does not wait for Stellar: what is not read by then is undefined, and comes with the fresh page behind it. */
const soon = <T,>(read: Promise<T>): Promise<T | undefined> =>
  Promise.race([read, new Promise<undefined>(done => { AbortSignal.timeout(300).addEventListener("abort", () => done(undefined)); })]);
/** A move under way, or sent less than a minute before the ledger was read: what the wallet holds may still have changed. */
const movedSince = (moves: FeeWalletsData | undefined, readAt: string) => !moves || Array.isArray(moves.moves)
  && moves.moves.some(move => move.status === "sending" || Date.parse(move.sentAt ?? "") > Date.parse(readAt) - 60_000);

/** Ringkasan, Fee masuk or Gas fee (lib/admin-money-view.ts): the stored ledger, who is behind each wallet, and what that one
 *  page adds, all read side by side. It opens from what is stored and waits for nobody but the database; its script asks for the
 *  same address with fresh=1, which copies what is new from Horizon. `asked`: a Prepare that was refused, shown with what was
 *  typed and, because it is about money leaving, read fresh at once. */
async function moneyPage(doc: Doc, access: Admin, params: URLSearchParams, asked?: MoneyData["asked"]): Promise<Response> {
  const section = params.get("section"), now = new Date(), quick = params.get("fresh") !== "1" && !asked?.form;
  let noTable = false;
  const last = section === "gas-fee" && quick ? lastSponsorLimits() : null;
  const reading = orNull("fee ledger", loadFeeLedger({ stored: quick }).catch(error => { noTable = error instanceof FeeLedgerMissing; throw error; }));
  const [read, accounts, causes, moves, limits] = await Promise.all([
    reading, orNull("accounts", readAccounts()), orNull("cause titles", loadCauseTitles()),
    section !== "fee-wallets" ? undefined : quick ? soon(loadFeeWallets(now)) : loadFeeWallets(now),
    section === "fee-wallets" ? undefined : quick || section !== "gas-fee" ? knownSponsorLimits() : orNull("sponsor", loadSponsorLimits(reading, now)),
  ]);
  // A ledger that was just proven needs no fresh page behind it, unless the rest of this page does.
  const behind = read && quick && (section === "gas-fee" ? !last || !isRecent(last.at) : section === "fee-wallets" && movedSince(moves, read.readAt));
  const ledger = behind ? { ...read, stored: true } : read;
  const page = renderMoneyPage(viewerOf(access),
    { ledger, accounts, noTable, causes: causes ?? new Map(), feeBps: salapiFeeBps(), now, moves, limits, asked }, params);
  return new Response(doc(page.title, page.body), { status: asked?.form ? 422 : page.status, headers: HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const doc = docFor(request);
  // Defense in depth: the proxy already 404s /admin off the admin host.
  if (!isAdminHost(hostHeaderName(request.headers.get("host"))))
    return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const access = await readAdminAccess();
  if (access.status !== "admin")
    return new Response(doc("Salapi Admin", renderAdminGate(access, APP_URL)), { status: GATE_STATUS[access.status], headers: HEADERS });
  const params = new URL(request.url).searchParams;
  const asked = parseAdminQuery(params);
  try {
    if (params.get("section") === "verifications") {
      // Identity checks (Didit) from Salapi's own rows, read-only (lib/server/adminIdentity.ts).
      const viewer = viewerOf(access);
      const data = await loadVerifications(teamIds());
      return new Response(doc("Verifikasi · Salapi Admin", renderVerificationsPanel(viewer, data, verificationsFilter(params))),
        { status: data.checks ? 200 : 503, headers: HEADERS });
    }
    if (params.get("section") === "causes") {
      // Every cause with what Salapi may do about it: hold it, open it again, keep it out of the lists (lib/server/causeControls.ts).
      const data = await loadAdminCauses(), page = renderCausesPage(viewerOf(access), data, params);
      return new Response(doc(page.title, page.body), { status: page.status, headers: HEADERS });
    }
    if (params.get("section") === "gas-fee") return await moneyPage(doc, access, params);
    if (params.get("section") === "fee-wallets") {
      // What the fee wallets took in and hold, and one move out of them with ?move=<id> (lib/server/feeWalletMoves.ts).
      const viewer = viewerOf(access);
      const asked = params.get("notice"), problem = isFeeMoveProblem(asked) ? asked : undefined, moveId = params.get("move");
      if (moveId !== null) {
        const move = await readFeeWalletMove(moveId);
        return new Response(doc("Pemindahan · Salapi Admin", renderFeeMove(viewer, move, new Date(), problem)), { status: move ? 200 : 404, headers: HEADERS });
      }
      return await moneyPage(doc, access, params, { problem });
    }
    if (params.get("section") === "ramp") {
      // Orders of Add money and Withdraw in a local currency, read-only (lib/server/adminRamp.ts).
      const offset = /^\d{1,6}$/.test(params.get("offset") ?? "") ? Number(params.get("offset")) : 0, data = await loadAdminRamp();
      const viewer = viewerOf(access);
      return new Response(doc("Isi saldo & Tarik dana · Salapi Admin", renderRampPanel(viewer, data, new Date(), offset)), { status: data.error ? 503 : 200, headers: HEADERS });
    }
    if (params.get("section") === "receipts") {
      // D4 Send receipts and their audit trail, read-only (lib/server/adminReceipts.ts). Nothing here writes.
      const viewer = viewerOf(access);
      const receiptId = params.get("receipt");
      if (receiptId !== null) {
        const result = await getReceiptForAdmin(receiptId);
        return new Response(doc("Receipt · Salapi Admin", renderReceiptDetail(viewer, result.ok
          ? { row: result.row, events: result.events } : { error: result.code === "not_found" || result.code === "missing" ? result.code : "unavailable" })),
        { status: result.ok ? 200 : result.code === "not_found" ? 404 : 503, headers: HEADERS });
      }
      const filter = adminReceiptsFilter(params);
      const result = await listReceiptsForAdmin(filter);
      return new Response(doc("Receipts · Salapi Admin", renderReceiptsPanel(viewer, result.ok
        ? { rows: result.rows, counts: result.counts, more: result.more, filter }
        : { filter, error: result.code === "invalid_search" || result.code === "missing" ? result.code : "unavailable" })),
      { status: result.ok ? 200 : result.code === "invalid_search" ? 400 : 503, headers: HEADERS });
    }
    if (params.get("section") === "feedback") {
      // Feedback from the app's forms, with "Tandai selesai" / "Buka lagi" (lib/server/adminFeedback.ts).
      const viewer = viewerOf(access);
      const filter = adminFeedbackFilter(params);
      const notice = params.get("notice");
      const result = await listFeedbackForModerators(filter);
      return new Response(doc("Feedback · Salapi Admin", renderFeedbackInbox(viewer, {
        rows: result.ok ? result.rows : [], more: result.ok && result.more, error: !result.ok, filter,
        notice: notice === "updated" || notice === "unavailable" ? notice : undefined,
      })), { status: result.ok ? 200 : 503, headers: HEADERS });
    }
    if (params.get("section") === "cause-reviews") {
      // Written Cause v2 reviews: hide (or show again) one at a time. Hiding only sets a flag the app never renders.
      const viewer = viewerOf(access);
      const notice = params.get("notice");
      const filter = reviewFilter(params);
      const cause = filter.cause ? adminReviewCause(filter.cause) : null;
      const invalidCause = Boolean(filter.cause) && !cause;
      const result = invalidCause ? { ok: true as const, reviews: [], more: false }
        : await listCauseV2ReviewsForModerators({ offset: filter.offset, cause, state: filter.state });
      return new Response(doc("Ulasan cause · Salapi Admin", renderCauseReviewsQueue(viewer, {
        reviews: result.ok ? result.reviews : [], more: result.ok && result.more, error: !result.ok, invalidCause,
        filter: cause ? { ...filter, cause: cause.routeId } : filter,
        notice: notice === "updated" || notice === "unavailable" ? notice : undefined,
      })), { status: result.ok ? 200 : 503, headers: HEADERS });
    }
    if (params.get("section") === "cause-comments") {
      // Donor comments on causes, moderated like Cause reviews: hiding only sets a flag the app never renders.
      const viewer = viewerOf(access);
      const notice = params.get("notice");
      const filter = reviewFilter(params);
      const cause = filter.cause ? adminReviewCause(filter.cause) : null;
      const invalidCause = Boolean(filter.cause) && !cause;
      const result = invalidCause ? { ok: true as const, comments: [], more: false }
        : await listCauseDonorCommentsForModerators({ offset: filter.offset, cause, state: filter.state });
      return new Response(doc("Komentar cause · Salapi Admin", renderCauseCommentsQueue(viewer, {
        comments: result.ok ? result.comments : [], more: result.ok && result.more, error: !result.ok, invalidCause,
        filter: cause ? { ...filter, cause: cause.routeId } : filter,
        notice: notice === "updated" || notice === "unavailable" ? notice : undefined,
      })), { status: result.ok ? 200 : 503, headers: HEADERS });
    }
    if (params.get("section") === "cause-reports") {
      const viewer = viewerOf(access);
      const rawStatus = params.get("status");
      const status = rawStatus && isCauseReportStatus(rawStatus) ? rawStatus : undefined;
      const offsetText = params.get("offset");
      const offset = offsetText && /^\d{1,5}$/.test(offsetText) ? Number(offsetText) : 0;
      const invalidFilter = params.getAll("section").length !== 1
        || params.getAll("status").length > 1 || params.getAll("offset").length > 1
        || params.getAll("report").length > 1
        || rawStatus !== null && !isCauseReportStatus(rawStatus)
        || offsetText !== null && (!/^\d{1,5}$/.test(offsetText) || offset > 10000);
      if (invalidFilter) return new Response(doc("Laporan cause · Salapi Admin", renderCauseReportsInbox(viewer, { error: "invalid_filter" })), { status: 400, headers: HEADERS });

      const reportId = params.get("report");
      if (reportId !== null) {
        const result = await getCauseReportForModerators(reportId);
        if (!result.ok) return new Response(doc("Laporan cause · Salapi Admin", renderCauseReportsInbox(viewer, {
          error: result.code === "not_found" ? "not_found" : "unavailable", status, offset,
        })), { status: result.code === "not_found" ? 404 : 503, headers: HEADERS });
        const report = result.report as AdminCauseReport;
        const [evidence, cause] = await Promise.all([signedCauseReportEvidence(reportId), reportedCauseV5(report.causeId)]);
        const files = evidence.ok ? evidence.files.map(file => file.url) : [];
        return new Response(doc("Tinjau laporan · Salapi Admin", renderCauseReportsInbox(viewer, {
          report, cause, files, status, offset, notice: params.get("notice") ?? undefined,
        })), { headers: HEADERS });
      }

      const result = await listCauseReportsForModerators({ status, limit: 50, offset });
      return new Response(doc("Laporan cause · Salapi Admin", renderCauseReportsInbox(viewer, result.ok ? {
        reports: result.reports as AdminCauseReport[], status, offset, more: result.reports.length === 50,
        notice: params.get("notice") ?? undefined,
      } : { error: "unavailable", status, offset, notice: params.get("notice") ?? undefined })), {
        status: result.ok ? 200 : 503, headers: HEADERS,
      });
    }
    // Without a section: Pengguna for the addresses it had before it got one, else Ringkasan.
    if (!params.has("user") && !asksForUsers(params)) return await moneyPage(doc, access, params);
    // A failed snapshot read only hides the on-chain funnel; the panel still loads.
    // Devices likewise: null (no table yet, or a failed read) only says the device report is unavailable.
    // The account page reads that account's own identity data instead (lib/server/adminUserDetail.ts).
    const [directory, snapshot, deviceRows, identity] = await Promise.all([
      loadAdminDirectory(),
      readSnapshot(),
      loadUserDevices().catch(() => null),
      params.has("user") ? undefined : loadDirectoryIdentity(),
    ]);
    const devices = deviceRows ? devicesByUser(deviceRows) : null;
    const users = markIdentity(markTeam(directory.users, teamIds()), identity ?? null);
    // Unread checks can't be filtered on: the page says so instead of showing an empty list.
    const query = identity?.checks ? asked : { ...asked, check: undefined };
    const viewer = viewerOf(access);
    if (params.has("user")) {
      const [id] = parseAdminIds(params.get("user") ?? "");
      const target = id ? users.find(user => user.id.toLowerCase() === id) : undefined;
      if (!target) return new Response(doc("Salapi Admin", renderAdminUserMissing(viewer)), { status: 404, headers: HEADERS });
      const handles = new Map<string, string>();
      for (const row of snapshot?.latest.values() ?? []) if (row.wallet && row.username) handles.set(row.wallet, row.username);
      const detail = await loadAdminUserDetail(target), notice = params.get("notice");
      return new Response(doc(`${target.email ?? target.id} · Salapi Admin`, renderAdminUserDetail({
        ...viewer, detail, isAdmin: access.adminIds.has(target.id.toLowerCase()), handles,
        devices: devices ? devices.get(target.id.toLowerCase()) ?? [] : null,
        notice: notice === "updated" || notice === "unavailable" ? notice : undefined,
      })), { headers: HEADERS });
    }
    const txById = snapshot ? new Map([...snapshot.latest].map(([id, row]) => [id, row.txSent])) : undefined;
    const matches = filterUsers(users, query, txById);
    if (params.get("format") === "xlsx") {
      // Real accounts within the month/date filters in view (search and segment don't apply).
      const now = new Date();
      const period = { month: query.month, from: query.from, to: query.to };
      const rows = await loadAccountRows(filterUsers(users, { segment: "real", q: "", page: 1, sort: "daftar", ...period }), snapshot);
      return new Response(new Uint8Array(adminUsersXlsx(rows, access.adminIds, now, period, devices, identity)), { headers: {
        ...HEADERS,
        "Content-Type": XLSX_TYPE,
        "Content-Disposition": `attachment; filename="${xlsxFilename(now, period)}"`,
      } });
    }
    const pages = Math.max(1, Math.ceil(matches.length / ADMIN_PAGE_SIZE));
    const page = Math.min(query.page, pages);
    const rows = await loadAccountRows(matches.slice((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE), snapshot);
    const body = renderAdminPanel({
      users, rows, query, page, pages,
      matches: matches.length, adminIds: access.adminIds, ...viewerOf(access), snapshot, now: new Date(),
      devices, identity,
    });
    return new Response(doc("Pengguna · Salapi Admin", body), { headers: HEADERS });
  } catch (error) {
    console.error("[admin] directory load failed", error instanceof Error ? error.message : "unknown error");
    return new Response(doc("Salapi Admin", renderAdminGate({ status: "unavailable" }, APP_URL)), { status: 503, headers: HEADERS });
  }
}

export async function POST(request: Request): Promise<Response> {
  const doc = docFor(request);
  const requestUrl = new URL(request.url);
  if (!isAdminHost(hostHeaderName(request.headers.get("host")))) return new Response("Not Found", { status: 404 });
  const access = await readAdminAccess();
  if (access.status !== "admin") return new Response(doc("Salapi Admin", renderAdminGate(access, APP_URL)), {
    status: GATE_STATUS[access.status], headers: HEADERS,
  });

  const redirect = (notice: string, reportId: string | null) => {
    const target = new URL("/", requestUrl);
    target.searchParams.set("section", "cause-reports");
    target.searchParams.set("notice", notice);
    if (reportId && isReportUuid(reportId)) target.searchParams.set("report", reportId);
    return new Response(null, { status: 303, headers: { ...HEADERS, Location: target.href } });
  };

  const origin = request.headers.get("origin");
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const length = Number(request.headers.get("content-length") ?? 0);
  const section = requestUrl.searchParams.get("section");
  if (origin !== requestUrl.origin || !section || !WRITES.has(section)
    || contentType !== "application/x-www-form-urlencoded" || !Number.isSafeInteger(length) || length > 4096)
    return new Response("Bad Request", { status: 400, headers: HEADERS });

  let fields: URLSearchParams;
  try {
    const body = await readRequestBodyUpTo(request, 4096);
    if (!body) return new Response("Bad Request", { status: 400, headers: HEADERS });
    fields = new URLSearchParams(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch { return new Response("Bad Request", { status: 400, headers: HEADERS }); }
  if (section === "folds") {
    // A card minimised or opened again: kept on this admin's account, sent by the panel's script.
    const fold = parseFold(fields);
    return fold ? new Response(null, { status: await setAdminFold(access.userId, access.folded, fold) ? 204 : 503, headers: HEADERS }) : new Response("Bad Request", { status: 400, headers: HEADERS });
  }
  if (section === "causes") {
    const asked = parseCauseControl(fields);
    if (!asked) return new Response("Bad Request", { status: 400, headers: HEADERS });
    const notice = await addCauseControl({ ...asked, actorId: access.userId });
    return new Response(null, { status: 303, headers: { ...HEADERS, Location: new URL(causesHref(requestUrl.searchParams, asked, notice), requestUrl).href } });
  }
  if (section === "fee-wallets") {
    // Two steps: Prepare saves a move for review, Confirm sends that one, once (lib/server/feeWalletMoves.ts).
    const go = (move?: string, problem?: FeeMoveProblem) => new Response(null, { status: 303, headers: { ...HEADERS,
      Location: new URL(adminFeeWalletsUrl(move, problem), requestUrl).href } });
    const one = (name: string) => fields.get(name) ?? "", step = one("step");
    const known = step === "confirm" ? ["step", "move"] : ["step", "wallet", "destination", "memo", "amount", "all"];
    if (step !== "prepare" && step !== "confirm" || [...fields.keys()].some(key => !known.includes(key) || fields.getAll(key).length !== 1))
      return new Response("Bad Request", { status: 400, headers: HEADERS });
    if (step === "confirm") {
      const problem = await confirmFeeWalletMove(access.userId, one("move"));
      forgetFeeLedger();
      return go(one("move"), problem ?? undefined);
    }
    const form = { wallet: one("wallet"), destination: one("destination"), memo: one("memo"), amount: one("amount"), all: one("all") === "1" };
    const prepared = await prepareFeeWalletMove(access.userId, form);
    if (prepared.ok) return go(prepared.id);
    // Shown at once instead of after a redirect, so nothing typed is lost.
    return await moneyPage(doc, access, requestUrl.searchParams, { problem: prepared.problem, form });
  }
  if (section === "users") {
    // An account counted as team or test, or as a real person again (lib/server/accountSegments.ts).
    const mark = parseAccountMark(fields);
    if (!mark) return new Response("Bad Request", { status: 400, headers: HEADERS });
    const { ok } = await setAccountMark({ ...mark, actorId: access.userId });
    return new Response(null, { status: 303, headers: { ...HEADERS, Location: new URL(`/?user=${mark.userId}&notice=${ok ? "updated" : "unavailable"}`, requestUrl).href } });
  }
  if (section === "feedback") {
    const back = (notice: "updated" | "unavailable") => new Response(null, { status: 303, headers: { ...HEADERS,
      Location: new URL(adminFeedbackUrl(adminFeedbackFilter(requestUrl.searchParams), notice), requestUrl).href } });
    const ids = fields.getAll("feedbackId"), handled = fields.getAll("handled");
    if ([...fields.keys()].some(key => key !== "feedbackId" && key !== "handled") || ids.length !== 1 || handled.length !== 1
      || (handled[0] !== "1" && handled[0] !== "0")) return back("unavailable");
    const result = await setFeedbackHandled({ id: ids[0], handled: handled[0] === "1", actorId: access.userId });
    return back(result.ok ? "updated" : "unavailable");
  }
  if (section === "cause-reviews") {
    // Back to the same filter and page the moderator was on.
    const back = (notice: "updated" | "unavailable") => new Response(null, { status: 303, headers: { ...HEADERS,
      Location: new URL(adminCauseReviewsUrl(reviewFilter(requestUrl.searchParams), notice), requestUrl).href } });
    const reviewIds = fields.getAll("reviewId"), hidden = fields.getAll("hidden");
    if ([...fields.keys()].some(key => key !== "reviewId" && key !== "hidden") || reviewIds.length !== 1 || hidden.length !== 1
      || !isReportUuid(reviewIds[0]) || (hidden[0] !== "1" && hidden[0] !== "0")) return back("unavailable");
    const result = await setCauseV2ReviewHidden({ reviewId: reviewIds[0], hidden: hidden[0] === "1", actorId: access.userId });
    return back(result.ok ? "updated" : "unavailable");
  }

  if (section === "cause-comments") {
    const back = (notice: "updated" | "unavailable") => new Response(null, { status: 303, headers: { ...HEADERS,
      Location: new URL(adminCauseCommentsUrl(reviewFilter(requestUrl.searchParams), notice), requestUrl).href } });
    const commentIds = fields.getAll("commentId"), hidden = fields.getAll("hidden");
    if ([...fields.keys()].some(key => key !== "commentId" && key !== "hidden") || commentIds.length !== 1 || hidden.length !== 1
      || !isReportUuid(commentIds[0]) || (hidden[0] !== "1" && hidden[0] !== "0")) return back("unavailable");
    const result = await setCauseDonorCommentHidden({ commentId: commentIds[0], hidden: hidden[0] === "1", actorId: access.userId });
    return back(result.ok ? "updated" : "unavailable");
  }

  const reportIds = fields.getAll("reportId"), expectedStatuses = fields.getAll("expectedStatus"), statuses = fields.getAll("status");
  if ([...fields.keys()].some(key => !["reportId", "expectedStatus", "status"].includes(key))
    || reportIds.length !== 1 || expectedStatuses.length !== 1 || statuses.length !== 1
    || !isReportUuid(reportIds[0]) || !isCauseReportStatus(expectedStatuses[0]) || !isCauseReportStatus(statuses[0]))
    return redirect("unavailable", reportIds[0] ?? null);

  const result = await transitionCauseReport({
    reportId: reportIds[0], expectedStatus: expectedStatuses[0], status: statuses[0], actorId: access.userId,
  });
  return redirect(result.ok ? "updated" : result.code === "conflict" ? "conflict" : "unavailable", reportIds[0]);
}

/** The Cause reviews queue's filter from its query: a cause id (checked against the deployments when read), a state
 *  and a page offset. A malformed state or offset is dropped. */
function reviewFilter(params: URLSearchParams): AdminCauseReviewFilter {
  const cause = params.get("cause")?.trim().toLowerCase() ?? "";
  const state = params.get("state");
  const offset = params.get("offset") ?? "";
  return {
    // Kept as typed (up to 24 characters) so an unknown id can be said back; only adminReviewCause() turns it into a read.
    ...(cause ? { cause: cause.slice(0, 24) } : {}),
    ...(state === "shown" || state === "hidden" ? { state } : {}),
    ...(/^\d{1,5}$/.test(offset) && Number(offset) <= 10_000 ? { offset: Number(offset) } : {}),
  };
}

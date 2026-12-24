// Identity checks (Didit) and wallet custody for the admin panel: names, the best check of an account, and the marks
// the user directory filters on. Pure; lib/server/adminIdentity.ts reads the rows. No ID data exists here, and the link
// that opens a person's check is never read: a session shows only its last six characters.
import type { AdminAuthUser } from "./admin-users.ts";

export type CheckStatus = "approved" | "pending" | "retry" | "rejected" | "not_started";
/** Furthest along first, the order the launch gate ranks an account's checks in (lib/cause-v2-manage.ts). */
export const CHECK_STATUSES: readonly CheckStatus[] = ["approved", "pending", "retry", "rejected", "not_started"];
export const CHECK_LABEL: Record<CheckStatus, string> = {
  approved: "Terverifikasi", pending: "Sedang diperiksa", retry: "Perlu diulang", rejected: "Ditolak", not_started: "Belum selesai",
};
/** The same words on an account's row, where nothing around them says what is meant. */
export const CHECK_PILL: Record<CheckStatus, string> = {
  approved: "Terverifikasi", pending: "Verifikasi diperiksa", retry: "Verifikasi diulang", rejected: "Verifikasi ditolak", not_started: "Verifikasi belum selesai",
};
export const CHECK_TONE: Record<CheckStatus, string> = {
  approved: "ok", pending: "report-status under_review", retry: "fail", rejected: "fail", not_started: "",
};

export type CheckKind = "individual" | "company";
export const KIND_LABEL: Record<CheckKind, string> = { individual: "Orang", company: "Perusahaan" };
export type CheckMode = "live" | "sandbox";

export interface IdentityCheck {
  ownerId: string;
  kind: CheckKind;
  status: CheckStatus;
  /** Didit's own word for it, for whoever opens Didit's console next. */
  diditStatus: string | null;
  mode: CheckMode;
  /** The last six characters of the session id. */
  session: string | null;
  startedAt: string;
  /** When its status began. */
  changedAt: string;
  /** The first pass, kept while a later review asks for more. */
  approvedAt: string | null;
  /** Under review at Didit for more than 24 hours. */
  waiting: boolean;
}

export type SetupStage = "started" | "linked" | "signer_added" | "done";
export const SETUP_STAGES: readonly SetupStage[] = ["started", "linked", "signer_added", "done"];
export const STAGE_LABEL: Record<SetupStage, string> = { started: "Dimulai", linked: "Terhubung", signer_added: "Kunci ditambahkan", done: "Selesai" };

/** What the overview shows of every account; each part is null when it could not be read. */
export interface DirectoryIdentity {
  /** The best check of each account (lowercase id), in the mode the app runs in. */
  checks: ReadonlyMap<string, CheckStatus> | null;
  /** Accounts (lowercase id) whose wallet only their passkey can sign for. */
  passkeys: ReadonlySet<string> | null;
  setups: Record<SetupStage, number> | null;
  allowlist: boolean;
}

/** One account's checks (both modes, newest change first), wallet type and passkey setup. */
/** Each part is read on its own: null (or `undefined` for the setup, where null means none) when it could not be read. */
export interface AccountIdentity {
  checks: IdentityCheck[] | null;
  passkey: boolean | null;
  setup: { stage: SetupStage; startedAt: string; changedAt: string } | null | undefined;
}

/** The furthest-along check of each account. */
export function bestChecks(checks: readonly Pick<IdentityCheck, "ownerId" | "status">[]): Map<string, CheckStatus> {
  const best = new Map<string, CheckStatus>();
  for (const { ownerId, status } of checks) {
    const id = ownerId.toLowerCase(), known = best.get(id);
    if (!known || CHECK_STATUSES.indexOf(status) < CHECK_STATUSES.indexOf(known)) best.set(id, status);
  }
  return best;
}

/** Writes each account's check and wallet type on it, for the directory's pills, filter and Excel export. */
export function markIdentity(users: readonly AdminAuthUser[], identity: Pick<DirectoryIdentity, "checks" | "passkeys"> | null): AdminAuthUser[] {
  return users.map(user => {
    const id = user.id.toLowerCase(), check = identity?.checks?.get(id);
    return { ...user, ...(check ? { check } : {}), ...(identity?.passkeys?.has(id) ? { passkey: true } : {}) };
  });
}

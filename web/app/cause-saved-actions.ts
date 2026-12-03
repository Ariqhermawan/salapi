"use server";

import { importSavedCauses, readSavedCauses, setSavedCause } from "@/lib/server/savedCauses";

export async function readAccountSavedCauses(expectedOwnerId: unknown) {
  return readSavedCauses(expectedOwnerId);
}

export async function setAccountSavedCause(causeId: unknown, saved: unknown, expectedOwnerId: unknown) {
  return setSavedCause(causeId, saved, expectedOwnerId);
}

export async function importAccountSavedCauses(causeIds: unknown, expectedOwnerId: unknown) {
  return importSavedCauses(causeIds, expectedOwnerId);
}

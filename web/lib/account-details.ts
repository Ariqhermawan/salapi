// Account details (You → Account details): the account's own username, wallet and identity status. There are no
// photo-sharing preferences: an account's photo is shown wherever that person appears to others (owner decision,
// 4 Dec 2026). The old salapi_receipt_photo_consent / salapi_transfer_preview_photo_consent metadata keys are left
// untouched in stored accounts and are no longer read.
export type AccountDetailsCode = "unavailable" | "unauthenticated" | "account_changed" | "invalid_input" | "save_failed";
export type AccountDetails = {
  ownerId: string;
  email: string;
  address: string | null;
  handle: string | null;
  identityUnavailable: boolean;
};
export type AccountDetailsResult = { ok: true; account: AccountDetails } | { ok: false; code: AccountDetailsCode };

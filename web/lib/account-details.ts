// Account details (You → Account details): the account's own username, wallet and identity status. There are no
// photo-sharing preferences: an account's photo is shown wherever that person appears to others (owner decision,
// 4 Dec 2026). The old salapi_receipt_photo_consent / salapi_transfer_preview_photo_consent metadata keys are left
// untouched in stored accounts and are no longer read.
import type { OrganizerSocials, SocialPlatform } from "./organizer-socials";

export type AccountDetailsCode = "unavailable" | "unauthenticated" | "account_changed" | "invalid_input" | "save_failed";
export type AccountDetails = {
  ownerId: string;
  email: string;
  address: string | null;
  handle: string | null;
  identityUnavailable: boolean;
  /** The social usernames shown on the organizer page (lib/organizer-socials.ts); absent from an older server. */
  socials?: OrganizerSocials;
};
export type AccountDetailsResult = { ok: true; account: AccountDetails } | { ok: false; code: AccountDetailsCode };
/** Saving the social links: `platform` names the field that is not a profile on that site. */
export type AccountSocialsResult = { ok: true; socials: OrganizerSocials } | { ok: false; code: AccountDetailsCode; platform?: SocialPlatform };

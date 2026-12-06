import { publicAccountPhotoUrl } from "./public-account-photo.ts";

/*
 * Who gave straight to the Disaster Vault. A direct contribution is an on-chain `contribute` call whose wallet is
 * public on Stellar, and the v4.2 source names it by @username (Vault44: `row.by ? @by : label`). The vault offers no
 * Anonymous choice, so a wallet the username registry names (two-way checked) is shown by that @username, with the
 * account's public photo (shown wherever the person appears, owner decision 4 Dec 2026). A wallet without a registered
 * @username keeps its short address and gets no face. Cause fee rows are a cause's 1%, never a person.
 */

const HANDLE = /^[a-z0-9_]{3,32}$/;

export type VaultContributor = { handle: string; photoUrl: string | null };

type ContributionEvent = { kind: string; counterparty?: string | null; causeId?: unknown };

const directContribution = (event: ContributionEvent) =>
  event.kind === "contribution" && typeof event.counterparty === "string" && typeof event.causeId !== "string";

/** The distinct wallets that gave directly, newest first (the order the feed lists them). */
export function vaultContributorWallets(events: readonly ContributionEvent[]): string[] {
  return [...new Set(events.flatMap(event => directContribution(event) ? [event.counterparty as string] : []))];
}

/** Each direct contribution whose wallet the registry names gains `contributor`; every other row is unchanged. */
export function withVaultContributors<T extends ContributionEvent>(events: readonly T[], handles: ReadonlyMap<string, string>,
  photos: ReadonlyMap<string, string>): (T & { contributor?: VaultContributor })[] {
  return events.map(event => {
    if (!directContribution(event)) return event;
    const wallet = event.counterparty as string;
    const handle = handles.get(wallet);
    if (typeof handle !== "string" || !HANDLE.test(handle)) return event;
    return { ...event, contributor: { handle, photoUrl: publicAccountPhotoUrl(photos.get(wallet), wallet) } };
  });
}

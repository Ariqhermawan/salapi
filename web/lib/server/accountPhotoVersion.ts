// Server side only (node:crypto). No "server-only" import, so the unit tests load this exact module.
import { createHash } from "node:crypto";
import type { AccountPhotoSource } from "../account-photo.ts";

export type ShownAccountPhoto = Exclude<AccountPhotoSource, { kind: "initials" }>;

/**
 * The `v` of a public account photo URL (lib/public-account-photo.ts): an opaque 16-character digest of the photo's
 * source (the private storage path, or the Google photo URL). It changes whenever the photo changes, it cannot be
 * guessed (the path holds a random UUID), and it reveals nothing about the source. The photo route serves only the
 * current `v`, so a public photo URL is handed out by the server, never built from a wallet alone.
 */
export function accountPhotoVersion(source: ShownAccountPhoto): string {
  return createHash("sha256").update(source.kind === "custom" ? `custom:${source.path}` : `google:${source.url}`)
    .digest("base64url").slice(0, 16);
}

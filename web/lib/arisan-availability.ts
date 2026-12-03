import { arisanNewRoomsOpen } from "./local-preview.ts";

/**
 * Owner decision, 3 Dec 2026: Arisan is closed to new rooms in production
 * ("close new, keep existing rooms"). The list and every way to create or join
 * a room redirect to Home before any form renders, and the create/join server
 * actions refuse. Existing room pages stay reachable so members can still see,
 * leave, cancel or recover their deposits. Local preview keeps everything.
 */
export const arisanClosed = !arisanNewRoomsOpen;

/** Where a closed Arisan route goes: the app's Home (production "/" serves the landing page). */
export const ARISAN_CLOSED_HOME = "/app";

/** The list and every route that creates or joins a room. Existing room pages are not listed. */
const CLOSED_ROUTE = /^\/(?:arisan(?:\/(?:new|join|upfront|preview|funding|scheduled))?|vaults(?:\/(?:room|join|empty|sample(?:\/.*)?))?|paluwagan)\/?$/;

export function closedArisanRoute(path: string, closed = arisanClosed) {
  return closed && CLOSED_ROUTE.test(path.split(/[?#]/)[0]);
}

/** A link into Arisan, or Home while new rooms are closed. Room pages keep their own address. */
export function arisanHref(path: string, closed = arisanClosed) {
  return closedArisanRoute(path, closed) ? ARISAN_CLOSED_HOME : path;
}

/** The module's exports for a given closed state (test harnesses render both modes). */
export function arisanAvailability(closed: boolean) {
  return {
    arisanClosed: closed,
    ARISAN_CLOSED_HOME,
    closedArisanRoute: (path: string) => closedArisanRoute(path, closed),
    arisanHref: (path: string) => arisanHref(path, closed),
  };
}

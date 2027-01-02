"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

/*
 * The time zone a moment is written in. In the server's HTML and while it hydrates: the one the request names
 * (lib/time-zone.ts requestTimeZone), which the root layout passes here. After that, and on a screen opened in the app, the
 * browser's own. Undefined only in the HTML of a request that names none.
 */
const FromServer = createContext<string | undefined>(undefined);

export function ViewerTimeZone({ zone, children }: { zone: string | undefined; children?: ReactNode }) {
  return <FromServer.Provider value={zone}>{children}</FromServer.Provider>;
}

const subscribeNever = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export function useViewerTimeZone(): string | undefined {
  const server = useContext(FromServer);
  return useSyncExternalStore(subscribeNever, browserZone, () => server);
}

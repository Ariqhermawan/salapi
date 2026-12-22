import "server-only";

import { readCauseV2Campaign } from "@/lib/server/causeCampaignV2";
import { causeDeployment } from "@/lib/server/causeDeployments";

/** The causes whose titles one feed answer reads. ponytail: later ones keep "Cause #N"; store titles if a week ever pays more. */
const MAX_CAUSE_TITLES = 20;

/**
 * Each cause fee row of the Vault feed gains its cause's title, so a donor knows which cause paid the vault: numbers start
 * again on every contract, so "Cause #1" could be two causes. `causeKey` is the vault's own cause line (a row from the
 * split-claims contract names v4 itself). Best effort: a title that cannot be read leaves the number.
 */
export async function withVaultCauseTitles<T extends { causeId?: string; causeKey?: "v4" }>(events: readonly T[],
  causeKey: "v2" | "v3"): Promise<(T & { causeTitle?: string })[]> {
  const routeOf = (event: T) => event.causeId ? `${event.causeKey ?? causeKey}-${event.causeId}` : null;
  const routes = [...new Set(events.flatMap(event => routeOf(event) ?? []))].slice(0, MAX_CAUSE_TITLES);
  const titles = new Map(await Promise.all(routes.map(async route => {
    const [key, id] = route.split("-");
    return [route, await readCauseV2Campaign(causeDeployment(key), id).then(({ campaign }) => campaign.title, () => null)] as const;
  })));
  return events.map(event => {
    const title = titles.get(routeOf(event) ?? "");
    return title ? { ...event, causeTitle: title } : event;
  });
}

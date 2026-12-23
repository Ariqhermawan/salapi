import { redirect } from "next/navigation";
import { disasterLegacyArchive } from "@/app/disaster-actions";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { xlmValuesAtTime } from "@/lib/server/marketPriceHistory";
import { xlmDisplayFlags } from "@/lib/server/xlmDisplay";
import { vaultAccess } from "@/lib/server/vaultViewer";
import { VAULT_HIDDEN_HOME } from "@/lib/vault-key";
import { xlmNowFigure } from "@/lib/xlm-dollars";
import LegacyD3Archive from "./LegacyD3Archive";

export const metadata = {
  title: "Original Disaster Vault · Salapi",
  description: "Separate balance, proposal, and settlement view for the original D3 contract.",
};

export const dynamic = "force-dynamic";

export default async function LegacyDisasterPage() {
  const archive = await disasterLegacyArchive();
  // While the Vault is hidden this archive opens for its own three signers too: the D3 contract names them itself.
  const signs = archive.state.ok && !!archive.viewer && archive.state.config.signers.includes(archive.viewer);
  if (!signs && await vaultAccess() !== "open") redirect(VAULT_HIDDEN_HOME);
  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees no XLM amount here. The pool and open requests are
  // today's "≈" estimate, each past event its dollars at its time ([C16]), "Value unavailable" without a price. The
  // guardian settlement keeps the exact XLM of a D3 payout for its configured signers only (LegacyD3Settlement).
  const { viewer: dollarsOnly } = await xlmDisplayFlags();
  const priced = archive.events.ok ? archive.events.events.filter(event => event.kind !== "other" && event.amount && event.time) : [];
  const [market, values] = dollarsOnly ? await Promise.all([getMarketPrices().catch(() => null),
    xlmValuesAtTime(priced.map(event => ({ stroops: event.amount!, at: event.time! }))).catch(() => null)]) : [null, null];
  const eventValues = Object.fromEntries(priced.map((event, index) => [event.id, values?.[index] ?? null]));
  // Today's figures are worked out here, once: the quote's freshness check reads the clock, so the client must not redo it.
  const pool = archive.state;
  const today = [...(pool.ok ? [pool.status.balance, pool.status.spent_24h, pool.status.allowance] : []),
    ...archive.proposals.flatMap(proposal => !proposal.executed && proposal.amount ? [proposal.amount] : [])];
  const nowValues = Object.fromEntries(market ? today.map(stroops => [stroops, xlmNowFigure(stroops, market, "en")]) : []);
  // The words follow the reader's language on the client; the reads above stay on the server.
  return <LegacyD3Archive archive={archive} dollarsOnly={dollarsOnly} nowValues={nowValues} eventValues={eventValues} />;
}

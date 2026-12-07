import "server-only";

import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { usdcForUser, usdcListedPublicly, usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { currentUserId } from "@/lib/server/userWallet";

/*
 * Whether a screen may show an XLM amount (owner decision, Farrel, 7 Dec 2026): once a viewer's money is USDC, XLM
 * appears only as the network fee. Every other earlier XLM figure reads in dollars: a current total as the "≈ $"
 * market estimate, a past movement at its own time ([C16]), and "Value unavailable" without a price.
 *
 * - `viewer`: usdcForUser for this request. False in `off` and for a non-owner in `preview`, so they read exactly as
 *   before; true for a preview owner and for everyone in `default`. The session is read only in `preview`.
 * - `catalog`: the phase alone ([C8]), for figures on public, CDN-shared lists (catalog cards, the archive section,
 *   Home's catalog, the ticker, landing): true only in `default`, never per viewer.
 *
 * The dev/CI harness cookie (`salapi_e2e_phase=default`, [C21]) drives both, as everywhere else.
 */
export type XlmDisplayFlags = { viewer: boolean; catalog: boolean };

export async function xlmDisplayFlags(phase?: UsdcRolloutPhase): Promise<XlmDisplayFlags> {
  try {
    const resolved = phase ?? (await harnessRolloutPhase()) ?? usdcRolloutPhase();
    if (resolved === "off") return { viewer: false, catalog: false };
    const viewer = usdcForUser(resolved === "preview" ? await currentUserId().catch(() => null) : null, resolved);
    return { viewer, catalog: usdcListedPublicly(resolved) };
  } catch {
    return { viewer: false, catalog: false };
  }
}

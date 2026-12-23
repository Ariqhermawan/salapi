"use client";

// Local preview of an organizer's Home (`/app?organizer=3`, or 1, 5 and `loading`): the live Home drawn from sample data.
// Loaded only with NEXT_PUBLIC_LOCAL_PREVIEW=1 and by the test-only page app/qa-home-organizer, never in production.
import PrototypeHomeScreen from "@/components/screens/PrototypeHomeScreen";
import WebHome from "@/components/web/WebHome";
import { useWebView } from "@/components/WebView";
import { PREVIEW_HOME, PREVIEW_HOME_DONATIONS, PREVIEW_HOME_ROWS } from "@/lib/cause-v5-preview";
import HomeCauses from "./HomeCauses";
import { useCauseV5 } from "./parts";

const nothing = () => {};
/** As long as a cause's title may be: 90 characters. */
const LONG_TITLE = "Clean drinking water and new pipes for 40 families in a coastal village near northern Cebu";

export default function PreviewHome({ organizer, donate }: { organizer: string; donate?: string }) {
  const web = useWebView();
  const { t } = useCauseV5();
  const total = Math.max(1, Number(organizer) || 3);
  const rows = organizer === "loading" ? null : PREVIEW_HOME_ROWS.slice(0, total);
  const status: "loading" | "unavailable" | "ready" = donate === "loading" || donate === "unavailable" ? donate : "ready";
  const catalog = donate === "long" ? { ...PREVIEW_HOME, causes: PREVIEW_HOME.causes.map(cause => ({ ...cause, title: LONG_TITLE })) }
    : donate ? { ...PREVIEW_HOME, status, listed: false, causes: [] } : PREVIEW_HOME;
  return <PrototypeHomeScreen
    organizer={{ balanceLabel: t("Personal"), list: <HomeCauses rows={rows} total={total} /> }}
    web={web ? ({ causes, vault }) => <WebHome causes={causes} now={PREVIEW_HOME.now} vault={vault} causeKey={null} /> : undefined}
    liveData={{ guest: false, handle: "maria", wallet: { address: "G", pesos: 0, nativeStroops: "0", asset: "USDC", usdcUnits: "147000000" },
      walletLoading: false, walletError: "", vaultBalanceStroops: "12842000000", vaultExactLabel: "$1,284.20", vaultLoading: false,
      catalog, recentDonations: PREVIEW_HOME_DONATIONS, onRetryWallet: nothing, onRetryCatalog: nothing }} />;
}

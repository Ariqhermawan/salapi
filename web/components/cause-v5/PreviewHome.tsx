"use client";

// Local preview of an organizer's Home (`/app?organizer=3`, or 1, 5 and `loading`): the live Home drawn from sample data.
// Never loaded outside NEXT_PUBLIC_LOCAL_PREVIEW=1.
import PrototypeHomeScreen from "@/components/screens/PrototypeHomeScreen";
import WebHome from "@/components/web/WebHome";
import { useWebView } from "@/components/WebView";
import { PREVIEW_HOME, PREVIEW_HOME_DONATIONS, PREVIEW_HOME_ROWS } from "@/lib/cause-v5-preview";
import HomeCauses from "./HomeCauses";
import { useCauseV5 } from "./parts";

const nothing = () => {};

export default function PreviewHome({ organizer }: { organizer: string }) {
  const web = useWebView();
  const { t } = useCauseV5();
  const total = Math.max(1, Number(organizer) || 3);
  const rows = organizer === "loading" ? null : PREVIEW_HOME_ROWS.slice(0, total);
  return <PrototypeHomeScreen
    organizer={{ balanceLabel: t("Personal"), list: <HomeCauses rows={rows} total={total} /> }}
    web={web ? ({ causes, vault }) => <WebHome causes={causes} now={PREVIEW_HOME.now} vault={vault} causeKey={null} /> : undefined}
    liveData={{ guest: false, handle: "maria", wallet: { address: "G", pesos: 0, nativeStroops: "0", asset: "USDC", usdcUnits: "147000000" },
      walletLoading: false, walletError: "", vaultBalanceStroops: "12842000000", vaultExactLabel: "$1,284.20", vaultLoading: false,
      catalog: PREVIEW_HOME, recentDonations: PREVIEW_HOME_DONATIONS, onRetryWallet: nothing, onRetryCatalog: nothing }} />;
}

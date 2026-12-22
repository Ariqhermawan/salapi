import { redirect } from "next/navigation";
import PrototypeCreateCauseScreen from "@/components/screens/PrototypeCreateCauseScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { currentCauseDeployment, type CauseDeployment } from "@/lib/server/causeDeployments";
import { kycReady, readCauseKycOnServer } from "@/lib/server/causeKyc";
import { readOwnedCauseV1Draft } from "@/lib/server/causeV1Drafts";
import { harnessCreateStart } from "@/lib/server/e2eHarness";
import { requireOrganizerSession } from "@/app/manage/_lib/organizer-server";

export const metadata = { title: "Create a cause · Salapi", description: "Create a one-time or staged cause on Stellar Testnet." };

const START_READ_MS = 2_500;

type CreateQuery = { kind?: string; version?: string; category?: string; draft?: string; step?: string };

export default async function CreateCausePage({ searchParams }: { searchParams: Promise<CreateQuery> }) {
  const query = await searchParams;
  const { kind, version: versionValue, category } = query;
  // No Suspense around the screen: this page is rendered per request (it reads searchParams), so useSearchParams needs
  // none, and its empty fallback showed a blank screen while Create's code loaded on a tab tap (owner's recording,
  // 10 Dec 2026). Without it the screen before stays until Create is ready, and Create rises in as it is pushed.
  if (isLocalPreview && versionValue === "v5") return <PrototypeCreateCauseScreen version={2} deploymentKey="v5" initialCategory={category} />;
  if (isLocalPreview) return <PrototypeCreateCauseScreen initialCategory={category} />;
  // New Cause v1 donations are closed, so a new v1 cause could never be given to: the legacy v1 wizard (and a v1
  // draft's return link) opens the Cause v2 wizard instead. A v1 draft id means nothing to v2, so it is dropped.
  if (versionValue === "v1") {
    const kept = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] =>
      ["kind", "category", "step"].includes(entry[0]) && typeof entry[1] === "string")).toString();
    redirect(kept ? `/create?${kept}` : "/create");
  }
  // Create is a signed-in screen in the source (`Gated`): a guest signs in first and comes back here.
  const next = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] =>
    ["kind", "version", "category", "draft", "step"].includes(entry[0]) && typeof entry[1] === "string")).toString();
  const wallet = await requireOrganizerSession(next ? `/create?${next}` : "/create");
  const version = 2;
  // Where this account creates (DESIGN §1.2): Cause v2 (XLM) while the USDC rollout is off, the USDC deployment for a
  // preview owner or once USDC is the default. `default` with no USDC deployment fails closed (no XLM fallback): the
  // wizard then says the deployment is not configured. The actions check the same rule again before any write.
  let deployment: CauseDeployment | null = null;
  const ownerId = "ownerId" in wallet && typeof wallet.ownerId === "string" ? wallet.ownerId : null;
  try { deployment = currentCauseDeployment(ownerId); } catch { deployment = null; }
  const contractId = deployment?.contractId ?? null;
  const start = harnessCreateStart(query.draft) ?? await createStart(wallet, contractId, query);
  const key = deployment?.key === "v3" || deployment?.key === "v4" || deployment?.key === "v5" ? deployment.key : "v2";
  return <PrototypeCreateCauseScreen live initialRecurring={kind === "recurring" && key !== "v5"}
    contractId={contractId} version={version} initialCategory={category} deploymentKey={key}
    initialDraft={start.draft} initialKyc={start.kyc} kycRequired={kycReady()} />;
}

/**
 * A link that opens a started draft (Continue draft, or the way back from the identity check on step 2) is drawn whole
 * on the first paint: its saved values and, on steps 2 to 5, the identity check. Filled in after the session action
 * answered, they moved the fields below them (owner report, 10 Dec 2026). Reads only: a Cause v2 (XLM) draft that has
 * to be copied to this account's deployment, a launched cause and anything unreadable are left to the action, as before.
 * A read slower than START_READ_MS gives up the first paint, not the page: the action fills the draft in, as before.
 */
async function createStart(wallet: Awaited<ReturnType<typeof requireOrganizerSession>>, contractId: string | null, query: CreateQuery) {
  const none = { draft: null, kyc: null };
  if (!wallet.ok || !contractId || typeof query.draft !== "string" || !query.draft) return none;
  const step = Number(query.step);
  const reads = Promise.all([
    readOwnedCauseV1Draft(wallet.ownerId, query.draft, contractId),
    Number.isInteger(step) && step >= 2 && step <= 5 ? readCauseKycOnServer(wallet) : null,
  ]).then(([draft, kyc]) => ({ draft: draft.ok && draft.status !== "published" ? draft : null, kyc }), () => none);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof none>(resolve => { timer = setTimeout(() => resolve(none), START_READ_MS); });
  try { return await Promise.race([reads, late]); } finally { clearTimeout(timer); }
}

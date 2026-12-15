import { notFound } from "next/navigation";
import TurnkeySpike from "./TurnkeySpike";

// Local-only spike (docs/noncustodial-wallet/DESIGN.md §10). Every Vercel deployment answers 404.
export const dynamic = "force-dynamic";

export default function TurnkeySpikePage() {
  if (process.env.TURNKEY_SPIKE !== "1" || process.env.VERCEL) notFound();
  return <TurnkeySpike organizationId={process.env.NEXT_PUBLIC_ORGANIZATION_ID ?? ""}
    authProxyConfigId={process.env.NEXT_PUBLIC_AUTH_PROXY_ID ?? ""} />;
}

"use client";

// Local preview of the donors' side of a Cause v5: sample data picked by the address (`?state=closed`). Never loaded
// outside NEXT_PUBLIC_LOCAL_PREVIEW=1, and nothing is sent anywhere.
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { GIVE_NOW, giveActions, giveSample, giveView, refundActions, refundStatus } from "@/lib/cause-v5-give-preview";
import DonateScreen from "./DonateScreen";
import DonorScreen from "./DonorScreen";

type Donate = { amount?: string; typed?: string; tx: string };

export default function GivePreview({ donate }: { donate?: Donate }) {
  const name = useSearchParams()?.get("state") ?? "";
  return <Sample key={name} name={name} donate={donate} />;
}

function Sample({ name, donate }: { name: string; donate?: Donate }) {
  const [view] = useState(() => giveView(name));
  const [actions] = useState(() => giveActions(name));
  const [refunds] = useState(() => refundActions(name));
  if (!donate) return <DonorScreen view={view} isOwner={name === "own"} now={GIVE_NOW}
    refund={view.state === "Refunding" || view.state === "Frozen" ? { status: refundStatus(name), actions: refunds } : undefined} />;
  return <DonateScreen actions={actions} initialAmount={donate.amount} initialTyped={donate.typed} transactionHash={donate.tx} sample={giveSample(name)}
    cause={{ routeId: view.routeId, title: view.title, photoUrl: view.photoUrl, creator: view.creator, organizer: view.page?.organizer ?? null,
      organizerFeeBps: view.organizerFeeBps, taking: view.state === "Paused" ? "paused" : view.state !== "Open" ? "closed" : view.held ? "held" : "open" }} />;
}

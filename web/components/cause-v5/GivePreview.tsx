"use client";

// Local preview of the donors' side of a Cause v5: sample data picked by the address (`?state=closed`). Never loaded
// outside NEXT_PUBLIC_LOCAL_PREVIEW=1, and nothing is sent anywhere.
import { useState } from "react";
import { GIVE_NOW, giveActions, giveSample, giveView } from "@/lib/cause-v5-give-preview";
import DonateScreen from "./DonateScreen";
import DonorScreen from "./DonorScreen";

export default function GivePreview({ name, donate }: { name: string; donate?: { amount?: string; tx: string } }) {
  const [view] = useState(() => giveView(name));
  const [actions] = useState(() => giveActions(name));
  if (!donate) return <DonorScreen view={view} isOwner={name === "own"} now={GIVE_NOW} />;
  return <DonateScreen actions={actions} initialAmount={donate.amount} transactionHash={donate.tx} sample={giveSample(name)}
    cause={{ routeId: view.routeId, title: view.title, photoUrl: view.photoUrl, creator: view.creator, organizer: view.page?.organizer ?? null,
      organizerFeeBps: view.organizerFeeBps, taking: view.state === "Paused" ? "paused" : view.state === "Open" ? "open" : "closed" }} />;
}

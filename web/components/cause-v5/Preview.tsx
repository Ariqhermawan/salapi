"use client";

// Local preview of the Cause v5 organizer page: sample data picked by the address (`?state=f1&net=mainnet`). Never
// loaded outside NEXT_PUBLIC_LOCAL_PREVIEW=1.
import { useState } from "react";
import type { CauseV5Network } from "@/lib/cause-v5-view";
import { previewActions, previewView, type PreviewState } from "@/lib/cause-v5-preview";
import ManageScreen from "./ManageScreen";

export default function Preview({ state, network, withdraw }: { state: PreviewState; network: CauseV5Network; withdraw?: { scan: boolean } }) {
  const [view] = useState(() => previewView(state, network));
  const [actions] = useState(() => previewActions(state, network));
  return <ManageScreen view={view} actions={actions} withdraw={withdraw} />;
}

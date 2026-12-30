"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { READY_PATH } from "@/lib/ready-path";

const visit = <T extends { url: string }>(event: T) => new URL(event.url).pathname === READY_PATH ? null : event;

/** Vercel's traffic and speed counters, without the page Quick donate's hidden frame waits on. */
export default function VisitCounters() {
  return <><Analytics beforeSend={visit} /><SpeedInsights beforeSend={visit} /></>;
}

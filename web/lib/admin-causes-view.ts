// The admin panel's page about causes (admin.salapi.app/?section=causes).
import type { AdminCausesData } from "./admin-causes.ts";
import { html, type SafeHtml } from "./admin-html.ts";
import { causeTabs, renderShell, type AdminViewer } from "./admin-view.ts";

export type CauseNotice = "updated" | "same" | "reason" | "unavailable";
/** Back to the list as it was, at the cause that was changed. */
export function causesHref(_from: URLSearchParams, { contractId, campaignId }: { contractId: string; campaignId: string }, notice?: CauseNotice): string {
  return `/?${new URLSearchParams({ section: "causes", cause: `${contractId}:${campaignId}`, ...(notice && { notice }) })}`;
}
export function renderCausesPage(viewer: AdminViewer, data: AdminCausesData, _params: URLSearchParams): { title: string; status: 200 | 503; body: SafeHtml } {
  return { title: "Cause · Salapi Admin", status: data.causes ? 200 : 503, body: renderShell(viewer, "causes", html`<header class="head"><div><h1>Cause</h1></div></header>${causeTabs("causes")}${data.problems.map(line => html`<p class="quiet">${line}</p>`)}`) };
}

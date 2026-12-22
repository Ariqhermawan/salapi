import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "../../scripts/app-require.ts";
import { circleTestnetDonateCopy } from "../../lib/i18n/circle-testnet-donate";
import type { Locale } from "../../lib/i18n/config";
import type { Circle } from "../../lib/circles/types";
import type { CircleTestnetCampaignResult } from "../../lib/circles/testnet";

export const donationReviewCss = readFileSync(resolve("components/CircleTestnetDonate.module.css"), "utf8");

/** Actual component markup and CSS for geometry only, without any Auth session.
 * Hooks, reads and account identity are isolated test doubles. The real Review
 * handler constructs the snapshot; finance/metadata calls fail immediately.
 * This is not a hydrated login, receipt, or live transaction acceptance test. */
export function donationReviewMarkup(circle: Circle, terms: Extract<CircleTestnetCampaignResult, { ok: true }>, locale: Locale, anonymous = false) {
  const text = circleTestnetDonateCopy(locale);
  const cells: unknown[] = [];
  let index = 0;
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const forbidden = () => { throw Error("No financial, donor metadata or account mutation is permitted in layout fixtures"); };
  const { default: CircleTestnetDonate } = appRequire({ stubs: {
    react: {
      useState(initial: unknown) { const slot = index++; if (!(slot in cells)) cells[slot] = initial;
        return [cells[slot], (value: unknown) => { cells[slot] = value; }]; },
      useRef(initial: unknown) { const slot = index++; return cells[slot] ?? (cells[slot] = { current: initial }); },
      useTransition: () => [false, forbidden],
    },
    "next/link": { default: (props: { children: React.ReactNode; href: string }) => React.createElement("a", props) },
    "@/app/circle-donation-actions": { donateCircleTestnet: forbidden },
    "@/app/campaign-donor-actions": { campaignDonorRecord: forbidden },
    "@/lib/ui/useCircleTestnet": { useCircleTestnet: () => ({ result: terms, loading: false, refresh: forbidden }) },
    "@/lib/ui/useCirclesSignupIdentity": { useCirclesSignupIdentity: () => ({
      identity: { status: "verified", ownerId, email: "layout@example.invalid", source: "account" },
      refresh: forbidden, captureOwnerRevision: () => 0, isCurrentOwner: (revision: number) => revision === 0,
    }) },
    "@/lib/ui/useUnresolvedSubmission": { useUnresolvedSubmission: () => ({ state: { kind: "clear" }, locked: false, run: forbidden }) },
    "@/lib/ui/useGoBack": { useGoBack: () => forbidden },
    "@/components/I18nProvider": { useT: () => ({ locale }) },
    "@/components/CircleTestnetSummary": { default: () => null },
    "@/components/CampaignDonorActivity": { default: () => null },
    "@/components/CampaignUpdateSubscription": { default: () => null },
    "@/components/ui/SubmissionStatusPanel": { default: () => null },
    "@/components/ui/SuccessMotion": { default: () => null },
    "@/components/AvailableWalletBalance": { default: () => null },
  } })<{ default(props: { circle: Circle }): React.ReactElement }>("@/components/CircleTestnetDonate");
  function render() { index = 0; return CircleTestnetDonate({ circle }); }
  function nodes(value: unknown): React.ReactElement<Record<string, unknown>>[] {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!React.isValidElement<Record<string, unknown>>(value)) return [];
    return [value, ...nodes(value.props.children)];
  }
  const form = nodes(render());
  const amount = form.find(node => node.props.id === "circle-testnet-amount")!;
  (amount.props.onChange as (event: unknown) => void)({ target: { value: "10" } });
  const comment = form.find(node => node.props.id === "circle-testnet-comment")!;
  (comment.props.onChange as (event: unknown) => void)({ target: { value: "Public fixture comment. ".repeat(20) } });
  if (anonymous) {
    const checkbox = form.find(node => node.type === "input" && node.props.type === "checkbox")!;
    (checkbox.props.onChange as (event: unknown) => void)({ target: { checked: true } });
  }
  const review = nodes(render()).find(node => node.type === "button" && node.props.children === text("Review Testnet donation"));
  assert.ok(review); assert.equal(review.props.disabled, false);
  (review.props.onClick as () => void)();
  const html = renderToStaticMarkup(render());
  assert.ok(html.includes('data-testid="donation-review-actions"'));
  return html;
}

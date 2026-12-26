"use client";

// The settlement page's sample campaigns, for the test-only page beside this file, never in production. The screen is the
// real one; only the contract's answers and the five server actions are stand-ins.
import type { SettlementActions } from "@/app/sprint-2/settlement/SettlementForm";
import SettlementScreen, { type SettlementContent, type SettlementViewer } from "@/app/sprint-2/settlement/SettlementScreen";
import type { SettlementCampaign } from "@/lib/server/sprint2Campaign";

const [organizer, beneficiary, treasury, second, third, donor] = ["A", "B", "C", "D", "E", "F"].map(letter => `G${letter}`.padEnd(56, `${letter}2`));
const deployment = { contractId: "C".padEnd(56, "A7"), token: "USDC", treasury, platformBps: 200, capBps: 700 };
const FUNDING = 1798206000n, REVIEW = 1798212000n;

/** state → what the contract says and what its clock reads. */
const STATES: Record<string, [state: string, clock: bigint, change?: Partial<SettlementCampaign>]> = {
  open: ["Funding", FUNDING - 600n, { total: 0n, escrow: 0n }], funding: ["Funding", FUNDING - 600n], proof: ["Funding", FUNDING + 60n],
  approve: ["PendingProof", FUNDING + 900n, { approvals: [organizer] }], release: ["PendingProof", FUNDING + 900n, { approvals: [organizer, second] }],
  released: ["Released", REVIEW + 60n, { approvals: [organizer, second], escrow: 0n }], refund: ["Refundable", REVIEW + 60n, { escrow: 10000000n }],
  refunded: ["Closed", REVIEW + 60n, { escrow: 0n }], ended: ["Closed", REVIEW + 60n, { total: 0n, escrow: 0n }],
};
function campaign(name: string, id = 1n): SettlementCampaign {
  const [state, , change] = STATES[name], proof = ["approve", "release", "released"].includes(name);
  return { id, title: "School kits for one classroom", state: [state], total: 20000000n, escrow: 20000000n, approvals: [],
    proof_hash: proof ? new Uint8Array(32).fill(204) : null, proof_url: proof ? "https://example.org/proof.pdf" : "",
    config: { creator: organizer, beneficiary, token: "USDC", creator_cut_bps: 500, funding_deadline: FUNDING, review_deadline: REVIEW, approvers: [organizer, second, third] },
    ...change } as SettlementCampaign;
}
const event = (action: string, minutes: number, digit: string) => ({ action, hash: digit.repeat(64), at: Number(FUNDING) - 3600 + minutes * 60 });
const EVENTS: Record<string, string[]> = { open: ["create"], funding: ["create", "donate"], proof: ["create", "donate"], approve: ["create", "donate", "submit_proof", "approve"],
  release: ["create", "donate", "submit_proof", "approve", "approve"], released: ["create", "donate", "submit_proof", "approve", "approve", "release"],
  refund: ["create", "donate", "donate", "refund"], refunded: ["create", "donate", "refund"], ended: ["create"] };

function content(state: string, history: boolean): SettlementContent {
  if (state === "list") return { kind: "list", clock: FUNDING + 900n, campaigns: [campaign("approve", 3n), campaign("refunded", 2n), campaign("released", 1n)] };
  if (state === "missing" || state === "unreadable" || state === "new") return { kind: state };
  const name = STATES[state] ? state : "released", c = campaign(name);
  return { kind: "campaign", campaign: c, clock: STATES[name][1], proofUrl: c.proof_url || null,
    events: history ? EVENTS[name].map((action, index) => event(action, index * 12, "abcdef"[index])) : null };
}
/** Every call is kept on the window, so a test sees what was asked and that closing a review cancels it. */
function actions(answer: string): SettlementActions {
  const seen = (name: string, input?: unknown) => { ((window as unknown as { calls: unknown[] }).calls ??= []).push([name, input]); };
  const later = <T,>(value: T) => new Promise<T>(resolve => setTimeout(resolve, 400, value));
  const link = `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`;
  const outcome = (status: string) => ({ ok: true as const, link: status === "failed" ? null : link, status, campaignId: null as string | null,
    reason: status === "failed" ? "Transaction rejected by Testnet (txBadSeq)." : null });
  return {
    async prepare(input) {
      seen("prepare", input);
      if (answer === "refused") return later({ ok: false as const, error: "Your wallet has 0.5 USDC available." });
      return later({ ok: true as const, id: "11111111-1111-4111-8111-111111111111", fee: "Paid by Salapi",
        expiresAt: new Date(Date.now() + (answer === "expired" ? 1500 : 118_000)).toISOString(), rows: [
          { label: "Campaign", value: "School kits for one classroom", full: "#1" }, { label: "Proof", value: "cccccccc…cccccc", full: "cc".repeat(32) },
          { label: "Donations close", value: "2026-12-25 13:40:00 UTC", at: Number(FUNDING) }, { label: "What happens", value: "The release opens" }] });
    },
    async confirm(input) { seen("confirm", input); if (answer === "lost") { await later(0); throw new Error("offline"); } return later(outcome(answer === "pending" || answer === "failed" ? answer : "confirmed")); },
    async cancel(input) { seen("cancel", input); return { ok: true as const }; },
    async check(input) { seen("check", input); return later(outcome("confirmed")); },
    async list() { seen("list"); return later({ ok: true as const, receipts: [
      { id: "1", action: "approve", status: "pending", campaignId: "1", link }, { id: "2", action: "create", status: "confirmed", campaignId: "1", link }] }); },
  } as SettlementActions;
}

export default function PreviewSettlement({ state, viewer, answer, history }: { state: string; viewer: string; answer: string; history: boolean }) {
  const wallets: Record<string, string> = { organizer, approver: second, donor };
  return <SettlementScreen viewer={wallets[viewer] ? { kind: "member", address: wallets[viewer] } : { kind: viewer } as SettlementViewer}
    deployment={state === "unreadable" ? null : deployment} content={content(state, history)} timeZone="Asia/Jakarta" actions={actions(answer)} />;
}

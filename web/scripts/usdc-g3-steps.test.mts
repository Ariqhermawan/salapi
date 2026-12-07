import test from "node:test";
import assert from "node:assert/strict";
import { parseG3Args, planPayout, type PayoutState } from "./usdc-g3-steps.mts";

const G = ["GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG", "GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS"] as const;
const C = "GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE";
const P = ["GDCBP547XQL45NKED6NQFYTIMXHYTNMGOYM5R5WRO37SVSG3PVHJ535L", "GCSFJLJ6WNIPKBCGU5C6JJUGW5RW6WA5B7IMA4NVSG5GIDHGRBZ6SK64"] as const;
const base: PayoutState = { ledger: 100, epoch: 1n, balance: 20_000_000n, released: false, assignment: null, assign: null, release: null };
const proposal = (id: bigint, action: unknown[], approvals: string[] = [], executed = false) =>
  ({ id, proposer: G[0], action, approvals, executed, epoch: 1n });
const kinds = (steps: ReturnType<typeof planPayout>) => steps.map(step => step.kind + ("guardian" in step ? step.guardian : "partner" in step ? step.partner : ""));

test("args: commands, dry run by default, guardians cannot be partners", () => {
  assert.deepEqual(parseG3Args(["enable-usdc", "--users", "@ekofirmanto,intanlestari"]), { command: "enable-usdc", execute: false, users: ["ekofirmanto", "intanlestari"] });
  const payout = parseG3Args(["vault-payout", "--release-id", "relief-2026-12-07", "--partners", "ekofirmanto,intanlestari", "--execute"]);
  assert.equal(payout !== "help" && payout.command === "vault-payout" && payout.execute, true);
  assert.throws(() => parseG3Args(["vault-payout", "--release-id", "x", "--partners", "qa_dini_d6ed4b,intanlestari"]), /guardian cannot/);
  assert.throws(() => parseG3Args(["vault-payout", "--release-id", "bad id", "--partners", "a_b,c_d"]), /release-id/);
  assert.throws(() => parseG3Args(["vault-payout", "--partners", "ekofirmanto,intanlestari"]), /needs --release-id/);
  assert.throws(() => parseG3Args(["rate", "--users", "x"]), /Unknown command/);
  assert.equal(parseG3Args([]), "help");
});

test("payout from scratch: assign (propose, 2 approvals, execute), both accept, release (propose, 2 approvals, execute)", () => {
  assert.deepEqual(kinds(planPayout(base, P, G)), ["propose-assign", "approve-assign0", "approve-assign1", "execute-assign",
    "accept0", "accept1", "propose-release", "approve-release0", "approve-release1", "execute-release"]);
});

test("payout resumes from the chain and never repeats a step", () => {
  const assigned = { ...base, assignment: { first: P[0], second: P[1], first_accepted: true, second_accepted: false } };
  assert.deepEqual(kinds(planPayout(assigned, P, G)), ["accept1", "propose-release", "approve-release0", "approve-release1", "execute-release"]);
  const releasing = { ...assigned, assignment: { ...assigned.assignment, second_accepted: true },
    release: { ...proposal(3n, ["Release", "r", P[0], 1n, P[1], 1n], [C, G[1]]), readyLedger: 120 } };
  assert.deepEqual(kinds(planPayout(releasing, P, G)), ["execute-release"]);
  const openAssign = { ...base, assign: proposal(2n, ["AssignPartners", "r", P[0], P[1]], [G[0]]) };
  assert.deepEqual(kinds(planPayout(openAssign, P, G)).slice(0, 2), ["approve-assign1", "execute-assign"]);
  assert.deepEqual(planPayout({ ...releasing, released: true }, P, G), []);
});

test("payout refuses an assignment to other partners", () => {
  const other = { ...base, assignment: { first: P[1], second: P[0], first_accepted: false, second_accepted: false } };
  assert.throws(() => planPayout(other, P, G), /already assigned/);
});

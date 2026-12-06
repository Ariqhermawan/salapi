import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_GUARDIANS, openUnpause, parseUnpauseArgs, planUnpause, proposalView, type ProposalView } from "./vault-usdc-unpause.mts";

const A = "GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG";
const B = "GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS";
const C = "GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE";
const proposal = (over: Partial<ProposalView>): ProposalView =>
  ({ id: 1n, proposer: A, action: ["Unpause"], approvals: [], executed: false, epoch: 0n, ...over });

test("args: dry run by default, two distinct guardians, unknown flags refused", () => {
  assert.deepEqual(parseUnpauseArgs([]), { execute: false, guardians: [...DEFAULT_GUARDIANS] });
  assert.deepEqual(parseUnpauseArgs(["--execute", "--guardians", "@qa_bea_8bdddc,qa_carlo_818aa1"]),
    { execute: true, guardians: ["qa_bea_8bdddc", "qa_carlo_818aa1"] });
  assert.equal(parseUnpauseArgs(["--help"]), "help");
  assert.throws(() => parseUnpauseArgs(["--guardians", "qa_dini_d6ed4b,qa_dini_d6ed4b"]), /two distinct/);
  assert.throws(() => parseUnpauseArgs(["--guardians", "qa_dini_d6ed4b"]), /two distinct/);
  assert.throws(() => parseUnpauseArgs(["--yes"]), /Unknown argument/);
});

test("plan: nothing when unpaused; four transactions from scratch (the proposer is not an approval)", () => {
  assert.deepEqual(planUnpause(false, null, [A, B]), []);
  assert.deepEqual(planUnpause(true, null, [A, B]), [
    { kind: "propose", guardian: 0 }, { kind: "approve", guardian: 0 }, { kind: "approve", guardian: 1 }, { kind: "execute", guardian: 0 }]);
});

test("plan: resumes an open proposal without proposing or approving twice", () => {
  assert.deepEqual(planUnpause(true, proposal({ approvals: [A] }), [A, B]), [{ kind: "approve", guardian: 1 }, { kind: "execute", guardian: 0 }]);
  assert.deepEqual(planUnpause(true, proposal({ approvals: [C] }), [A, B]), [{ kind: "approve", guardian: 0 }, { kind: "execute", guardian: 0 }]);
  assert.deepEqual(planUnpause(true, proposal({ approvals: [A, C] }), [A, B]), [{ kind: "execute", guardian: 0 }]);
});

test("open proposal: only an unexecuted Unpause of the current epoch, newest first", () => {
  const list = [
    proposal({ id: 1n, epoch: 0n }),
    proposal({ id: 2n, action: ["Pause"], epoch: 1n }),
    proposal({ id: 3n, epoch: 1n, executed: true }),
    proposal({ id: 4n, epoch: 1n }),
    proposal({ id: 5n, epoch: 1n }),
  ];
  assert.equal(openUnpause(list, 1n)?.id, 5n);
  assert.equal(openUnpause(list, 0n)?.id, 1n);
  assert.equal(openUnpause(list, 2n), null);
  assert.equal(openUnpause([proposal({ action: ["AssignPartners", "x", A, B] })], 0n), null);
});

test("proposal rows the contract returns are checked before use", () => {
  assert.equal(proposalView({ id: 7n, proposer: A, action: ["Unpause"], approvals: [A], executed: false, epoch: 0n, ready_ledger: null }).id, 7n);
  assert.throws(() => proposalView({ id: 7, proposer: A, approvals: [], executed: false, epoch: 0n }), /cannot read/);
  assert.throws(() => proposalView(null), /cannot read/);
});

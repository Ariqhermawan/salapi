import "server-only";

import { notFound } from "next/navigation";
import {
  causeV5CheckDestination, causeV5ConfirmAddress, causeV5ConfirmIncomeSend, causeV5ConfirmProof, causeV5ConfirmShare, causeV5ConfirmWithdraw, causeV5KeepIncome,
  causeV5MarkSeen, causeV5PrepareAddress, causeV5PrepareIncomeSend, causeV5PrepareProof, causeV5PrepareShare, causeV5PrepareWithdraw, causeV5Reconcile,
  causeV5PrepareSendAgain, causeV5ConfirmSendAgain, causeV5PrepareIncomeAgain, causeV5ConfirmIncomeAgain,
} from "@/app/cause-v5-actions";
import { causeV5CheckSetting, causeV5ConfirmSetting, causeV5PrepareCover, causeV5PrepareEdit, causeV5PrepareSetting } from "@/app/cause-v5-settings-actions";
import ManageScreen from "@/components/cause-v5/ManageScreen";
import type { CauseV5OrganizerActions, CauseV5OrganizerView } from "@/lib/cause-v5-view";
import { causeV5RouteId } from "@/lib/cause-deployment";
import { causeV5Failure } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { organizerCauseV5View, readOrganizerCause } from "@/lib/server/causeV5Views";
import { requireOrganizerSession } from "./organizer-server";
import CauseV5Unreadable from "./CauseV5Unreadable";

const ACTIONS: CauseV5OrganizerActions = {
  checkDestination: causeV5CheckDestination, prepareWithdraw: causeV5PrepareWithdraw, confirmWithdraw: causeV5ConfirmWithdraw, prepareSendAgain: causeV5PrepareSendAgain, confirmSendAgain: causeV5ConfirmSendAgain,
  prepareAddress: causeV5PrepareAddress, confirmAddress: causeV5ConfirmAddress, reconcile: causeV5Reconcile, markSeen: causeV5MarkSeen, prepareProof: causeV5PrepareProof, confirmProof: causeV5ConfirmProof,
  prepareShare: causeV5PrepareShare, confirmShare: causeV5ConfirmShare,
  prepareSetting: causeV5PrepareSetting, prepareEdit: causeV5PrepareEdit, prepareCover: causeV5PrepareCover, confirmSetting: causeV5ConfirmSetting, checkSetting: causeV5CheckSetting,
  prepareIncomeSend: causeV5PrepareIncomeSend, confirmIncomeSend: causeV5ConfirmIncomeSend,
  prepareIncomeAgain: causeV5PrepareIncomeAgain, confirmIncomeAgain: causeV5ConfirmIncomeAgain, keepIncome: causeV5KeepIncome,
};

/**
 * `/manage/v5-<id>` and `/manage/v5-<id>/withdraw`: the organizer's own Cause v5 cause. Not found while the switch is
 * off, and for anyone who is not its organizer. A cause that could not be read says so: there may be money in it.
 */
export default async function CauseV5Manage({ id, parts, scan }: { id: string; parts: string[]; scan: boolean }) {
  const withdraw = parts.length === 1 && parts[0] === "withdraw";
  if (causeV5Phase() === "off" || causeV5RouteId(id) === null || parts.length > 0 && !withdraw) notFound();
  const wallet = await requireOrganizerSession(`/manage/${id}${withdraw ? "/withdraw" : ""}`);
  if (!wallet.ok && wallet.code === "no_wallet") notFound();
  let view: CauseV5OrganizerView | null = null;
  try { view = organizerCauseV5View(await readOrganizerCause(id)); }
  catch (error) { if (["not_found", "not_owner"].includes(causeV5Failure(error).code)) notFound(); }
  return view ? <ManageScreen key={id} view={view} actions={ACTIONS} withdraw={withdraw ? { scan } : undefined} /> : <CauseV5Unreadable />;
}

"use server";
import { readAccountDetails, saveAccountSocials } from "@/lib/server/accountDetails";
import { saveShowGiving, saveShownCauses } from "@/lib/server/youProfile";

export async function accountDetails(ownerId: string) { return readAccountDetails(ownerId); }
export async function saveSocials(ownerId: string, socials: Record<string, string>) { return saveAccountSocials(ownerId, socials); }
export async function setShowGiving(ownerId: string, on: boolean) { return saveShowGiving(ownerId, on); }
export async function setShownCauses(ownerId: string, routes: string[], on: boolean) { return saveShownCauses(ownerId, routes, on); }

"use server";
import { readAccountDetails, saveAccountSocials } from "@/lib/server/accountDetails";

export async function accountDetails(ownerId: string) { return readAccountDetails(ownerId); }
export async function saveSocials(ownerId: string, socials: Record<string, string>) { return saveAccountSocials(ownerId, socials); }

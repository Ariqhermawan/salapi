"use server";
import { readAccountDetails } from "@/lib/server/accountDetails";

export async function accountDetails(ownerId: string) { return readAccountDetails(ownerId); }

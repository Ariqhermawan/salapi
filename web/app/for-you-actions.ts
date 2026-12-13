"use server";

import { readForYouSignals } from "@/lib/server/forYou";

/** The signed-in account's own gifts and follows, for its "For you" row on Causes (never anyone else's). */
export async function forYouSignals() {
  return readForYouSignals();
}

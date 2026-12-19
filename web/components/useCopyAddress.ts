"use client";

import { useState } from "react";

/**
 * Copies the full wallet address with You's feedback: the line reads "Copied" for 1.6 s, and a failure calls `onFail`
 * (a toast). The profile card and Account details' Wallet address row share it (tester #4 tapped the row to copy, 19 Dec 2026).
 */
export function useCopyAddress(address: string | null | undefined, onFail: () => void) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
      onFail();
    }
  }
  return [copied, copy] as const;
}

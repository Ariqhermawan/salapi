"use client";

import { useEffect, useState } from "react";
import MoneyFlow, { MONEY_SLOT } from "@/components/ui/MoneyFlow";
import styles from "./MoneyFlow.module.css";

/**
 * Money on a screen the tab bar opens (a cause card's, Home's balance): plain text for as long as it stands still, and
 * MoneyFlow from the moment it changes, so a new total still rolls from the one that was there. MoneyFlow holds 0 to 9 for
 * every digit (44 to 79 elements a figure): the 25 figures of Donate were 1,647 of its 2,221 elements, drawn and laid out
 * before the screen could come in, and not one of them moves on first sight (measured on a phone, 30 Dec 2026).
 */
export default function CardMoney({ value }: { value: string }) {
  const [first] = useState(value);
  const [rolls, setRolls] = useState(false);
  const changed = value !== first;
  // MoneyFlow is drawn once with the old figure; the new one then rolls it.
  useEffect(() => { if (changed) setRolls(true); }, [changed]);
  if (!changed && !rolls) return <span className={`${styles.money} ${styles.still}`} role="img" aria-label={value}>{value}</span>;
  return <MoneyFlow value={rolls ? value : first} />;
}

/** MoneyFlow's MoneyLine for a card: the words of a translated line with its figure (at MONEY_SLOT) resting as above. */
export function CardMoneyLine({ line, value }: { line: string; value: string }) {
  const at = line.indexOf(MONEY_SLOT);
  if (at < 0) return <>{line}</>;
  return <>{line.slice(0, at)}<CardMoney value={value} />{line.slice(at + MONEY_SLOT.length)}</>;
}

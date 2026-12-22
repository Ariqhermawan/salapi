"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AppBar, Btn, Ico, IconButton } from "@/components/ui/kit";
import { PREVIEW_WALLET, previewUsdcBalanceCents } from "@/lib/local-preview";
import { useGoBack } from "@/lib/ui/useGoBack";
import { VaultGiftCard, VaultGiftShareSheet } from "@/components/ui/VaultGift";
import styles from "./PrototypeDisasterVaultScreen.module.css";

type LedgerRow = { id: string; dir: "in" | "out"; label: string; cents: number; by?: string; ngo?: string; group?: string; causeId?: string; cause?: string; donationCents?: number; when?: string; mine?: boolean };
type VaultState = { balanceCents: number; vaultCents: number; ledger: LedgerRow[] };
type ContributionReceipt = { id: string; amountCents: number; vaultCents: number };

const STORAGE_KEY = "salapi.local-preview.disaster-vault.v1";
const RECEIPT_KEY = "salapi.local-preview.disaster-vault.receipt.v1";
const INITIAL_STATE: VaultState = {
  balanceCents: 241_226,
  vaultCents: 128_420,
  ledger: [
    { id: "l1", dir: "in", label: "1% of a $5.00 donation", cents: 5, donationCents: 500, by: "maria_s", causeId: "mei", cause: "Ate Mei needs dialysis" },
    { id: "l2", dir: "in", label: "1% of a $25.00 donation", cents: 25, donationCents: 2500, by: "jamamam", causeId: "bantayan", cause: "Bantayan Island school roofs" },
    { id: "l3", dir: "in", label: "1% of a $12.00 donation", cents: 12, donationCents: 1200, by: "jamal_r", causeId: "santos-roof", cause: "Santos family roof" },
    { id: "l4", dir: "out", label: "NGO payout", cents: 50_000, ngo: "tulong-cebu", group: "Typhoon relief, Cebu", when: "12 Oct 2026" },
  ],
};
const usd = (cents: number) => `$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const xlm = (cents: number, digits = 0) => ((cents / 100) * 8.92307692).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
function readLocalState(): VaultState {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<VaultState> | null;
    if (value && Number.isSafeInteger(value.balanceCents) && Number.isSafeInteger(value.vaultCents) && Array.isArray(value.ledger)) {
      return { balanceCents: value.balanceCents!, vaultCents: value.vaultCents!, ledger: value.ledger as LedgerRow[] };
    }
  } catch { /* Local sample data can be reset by clearing browser storage. */ }
  return { ...INITIAL_STATE, balanceCents: previewUsdcBalanceCents() };
}

function writeLocalState(value: VaultState) {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* Continue this interaction in memory if storage is unavailable. */ }
}

function PrototypeHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return <AppBar leading={<IconButton ariaLabel="Back" onClick={onBack}>{Ico.back({})}</IconButton>} title={title} />;
}

export function PrototypeDisasterVaultContributeScreen() {
  const router = useRouter();
  const back = useGoBack("/vault");
  const [state, setState] = useState<VaultState>(INITIAL_STATE);
  const [amount, setAmount] = useState("");
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setState(readLocalState()); }, []);
  useEffect(() => { setPortalHost(document.getElementById("phone-layer")); }, []);
  const cents = /^\d{1,6}(?:\.\d{0,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : null;
  const valid = cents !== null && cents >= 100 && cents <= state.balanceCents;
  const validationError = amount === "" ? "" : cents === null || cents < 100 ? "Enter $1 or more." : cents > state.balanceCents ? `That is more than your Salapi balance of ${usd(state.balanceCents)}.` : "";

  function contribute() {
    if (!valid || cents === null) return;
    const id = `vault-${Date.now().toString(36)}`;
    const next: VaultState = {
      balanceCents: state.balanceCents - cents,
      vaultCents: state.vaultCents + cents,
      ledger: [{ id, dir: "in", label: "Your contribution", cents, mine: true, by: PREVIEW_WALLET.handle, when: "Just now" }, ...state.ledger],
    };
    const receipt: ContributionReceipt = { id, amountCents: cents, vaultCents: next.vaultCents };
    setState(next);
    writeLocalState(next);
    try { window.localStorage.setItem(RECEIPT_KEY, JSON.stringify(receipt)); } catch { /* The local receipt route still opens with its URL. */ }
    router.replace(`/vault/success/${id}`);
  }

  return <div className={`${styles.screen} ${styles.flowScreen}`}>
    <PrototypeHeader title="Contribute" onBack={back} />
    <div className={styles.shortBody}>
      <section className={styles.amountCard} aria-label="Contribution amount">
        <label htmlFor="vault-amount">Amount · USD</label>
        <div className={styles.amountInputWrap}>
          <span>$</span>
          <input id="vault-amount" inputMode="decimal" autoComplete="off" placeholder="0" value={amount} style={{ width: `${Math.max(1, amount.length)}ch` }} onChange={event => { if (/^\d{0,6}(?:\.\d{0,2})?$/.test(event.target.value)) setAmount(event.target.value); }} />
        </div>
        <p className={styles.equivalent}>{cents !== null && cents > 0 ? <>≈ {xlm(cents, 2)} XLM</> : null}{validationError ? <span role="alert" className={styles.amountError}>{validationError}</span> : null}</p>
        <div className={styles.presets}>{[200, 500, 1000, 2000].map(value => <button key={value} type="button" aria-pressed={amount === String(value / 100)} disabled={value > state.balanceCents} onClick={() => setAmount(String(value / 100))}>{usd(value).replace(".00", "")}</button>)}</div>
      </section>
      <section className={styles.amountInfo}>
        <div><span>From your balance</span><strong>{usd(state.balanceCents)}</strong></div>
        <div><span>To</span><strong>Disaster Vault</strong></div>
      </section>
      <div className={styles.shortDoodle} aria-hidden="true"><div><img src="/prototype-ui/doodle-vault.png" alt="" /></div></div>
    </div>
    {portalHost ? createPortal(<div className={styles.cta}><Btn disabled={!valid} onClick={contribute}>Contribute</Btn></div>, portalHost) : null}
  </div>;
}

export function PrototypeDisasterVaultSuccessScreen({ id }: { id: string }) {
  const router = useRouter();
  const [receipt, setReceipt] = useState<ContributionReceipt | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  useEffect(() => {
    try {
      const value = JSON.parse(window.localStorage.getItem(RECEIPT_KEY) ?? "null") as ContributionReceipt | null;
      if (value?.id === id && Number.isSafeInteger(value.amountCents) && Number.isSafeInteger(value.vaultCents)) setReceipt(value);
    } catch { /* A missing local receipt is handled with the fallback message below. */ }
  }, [id]);
  return <div className={`${styles.screen} ${styles.flowScreen}`}>
    <PrototypeHeader title="Contribution" onBack={() => router.push("/vault")} />
    {receipt ? <section className={styles.successCard}>
      <span className={styles.successMark}>{Ico.check({ size: 24 })}</span>
      <p className={styles.successEyebrow}>Saved in this browser</p>
      <h1>You gave {usd(receipt.amountCents)} to the Disaster Vault</h1>
      <p>The vault now holds {usd(receipt.vaultCents)}.</p>
      <VaultGiftCard amount={usd(receipt.amountCents).replace(/\.00$/, "")} preview />
      <div className={styles.receiptRows}><div><span>To</span><strong>Disaster Vault</strong></div><div><span>Amount</span><strong>{usd(receipt.amountCents)}</strong></div><div><span>Network</span><strong>Local preview</strong></div><div><span>Status</span><strong>Saved locally</strong></div></div>
      <p className={styles.localNote}>This is an example receipt. No funds moved and no Stellar transaction was submitted.</p>
      <div className={styles.giftActions}>
        <Btn kind="secondary" onClick={() => router.replace("/vault?tab=activity")}>Done</Btn>
        <Btn onClick={() => setShareOpen(true)}>Share</Btn>
      </div>
      {shareOpen && <VaultGiftShareSheet amount={usd(receipt.amountCents).replace(/\.00$/, "")} url={new URL("/vault", window.location.origin).href}
        preview onClose={() => setShareOpen(false)} />}
    </section> : <section className={styles.successCard}><h1>Receipt not found</h1><p>This local preview receipt may have been cleared from browser storage.</p><Btn onClick={() => router.push("/vault")}>Back to Disaster Vault</Btn></section>}
  </div>;
}

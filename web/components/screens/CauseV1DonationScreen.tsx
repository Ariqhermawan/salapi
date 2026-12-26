"use client";

import Image from "next/image";
import MediaImage from "@/components/ui/MediaImage";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle, Clock, Info, Wallet, XCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Btn, Ico } from "@/components/ui/kit";
import { causeV1CancelDonation, causeV1CheckDonation, causeV1ConfirmDonation,
  causeV1PendingDonation, causeV1PrepareDonation, causeV1SignedInState } from "@/app/cause-v1-actions";
import { causeRaisedUnits } from "@/lib/cause-deployment";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import type { AvailableBalance } from "@/lib/available-balance";
import { marketUsdToStroops } from "@/lib/money";
import { amountChange } from "@/lib/ui/amount-input";
import { useOwnedAccountRead } from "@/lib/ui/useOwnedAccountRead";
import { causeV1DetailPath, causeV1DonationPath, type CauseV1DonationStep } from "@/lib/cause-v1-route";
import PrototypeFeeStory, { donorStoryStart, type FeeStorySlide } from "./PrototypeFeeStory";
import styles from "./PrototypeDonationScreen.module.css";
import { Guarded } from "@/components/PressGuard";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { VAULT_HIDDEN } from "@/lib/vault-key";
import { useT } from "@/components/I18nProvider";
import { causeCopy } from "@/lib/i18n/cause-v42";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { failureSentence } from "@/lib/spend-check";

type DonationPreview = Extract<Awaited<ReturnType<typeof causeV1PrepareDonation>>, { ok: true }>;
type DonationReceipt = {
  campaignId: string; title: string; action: "donate"; amountUsd: string; quoteUsdPerXlm: number;
  grossStroops: string; vaultFeeStroops: string; salapiFeeStroops: string; organizerFeeStroops: string;
  netStroops: string; transactionHash: string; transactionLink?: string;
};
type Metadata = { beneficiary?: { wallet?: string; username?: string }; media?: Array<{ url?: string; type?: string; cover?: boolean }> };
type Recovery = "checking" | "ready" | "blocked";
type ReceiptState = "checking" | "pending" | "confirmed" | "failed" | "unavailable";
type StoryKey = "organizer" | "platform" | "cause";
type SpendingResponse = { ok: true; ownerId: string; balance: AvailableBalance };

const PRESETS = [200, 500, 1000, 2000];
const amountCents = (text: string) => /^\d{1,9}(?:\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
const formatUsd = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatXlm = (stroops: string) => `${(Number(BigInt(stroops)) / 10_000_000).toLocaleString("en-US", { maximumFractionDigits: 7 })} XLM`;
const formatStroops = (stroops: string, quote: number) => {
  if (!/^\d+$/.test(stroops) || !Number.isFinite(quote) || quote <= 0) return null;
  const value = Number(BigInt(stroops)) / 10_000_000 * quote;
  return Number.isFinite(value) ? `≈ ${formatUsd(value)}` : null;
};
const percentOf = (part: string, gross: string) => {
  if (!/^\d+$/.test(part) || !/^\d+$/.test(gross) || BigInt(gross) === 0n) return "0%";
  return `${Number((BigInt(part) * 10_000n + BigInt(gross) / 2n) / BigInt(gross)) / 100}%`;
};
const previewKey = (id: string) => `salapi.cause-v1-donation-review.${id}.v1`;

function validSpendingResponse(value: unknown): value is SpendingResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as SpendingResponse;
  return response.ok === true && typeof response.ownerId === "string" && !!response.balance
    && [response.balance.availableStroops, response.balance.nativeStroops, response.balance.reserveStroops, response.balance.liabilitiesStroops]
      .every(amount => typeof amount === "string" && /^\d{1,20}$/.test(amount));
}

function metadataObject(value: unknown): Metadata {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Metadata : {};
}

function readPreview(value: string | null, campaignId: string): DonationPreview | null {
  if (!value) return null;
  try {
    const row: unknown = JSON.parse(value);
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const preview = row as Partial<DonationPreview>;
    if (preview.ok !== true || preview.campaignId !== campaignId || typeof preview.intentId !== "string"
      || typeof preview.amountUsd !== "string" || typeof preview.amountStroops !== "string"
      || typeof preview.netStroops !== "string" || typeof preview.vaultFeeStroops !== "string"
      || typeof preview.salapiFeeStroops !== "string" || typeof preview.organizerFeeStroops !== "string"
      || typeof preview.feeStroops !== "string" || typeof preview.quoteUsdPerXlm !== "number"
      || !Number.isFinite(preview.quoteUsdPerXlm) || preview.quoteUsdPerXlm <= 0) return null;
    return preview as DonationPreview;
  } catch { return null; }
}

function readReceipt(value: unknown, campaignId: string, transactionHash: string): DonationReceipt | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.campaignId !== campaignId || row.action !== "donate" || typeof row.title !== "string"
    || typeof row.amountUsd !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(row.amountUsd)
    || typeof row.quoteUsdPerXlm !== "number" || !Number.isFinite(row.quoteUsdPerXlm) || row.quoteUsdPerXlm <= 0
    || row.transactionHash !== transactionHash
    || !["grossStroops", "vaultFeeStroops", "salapiFeeStroops", "organizerFeeStroops", "netStroops"]
      .every(key => typeof row[key] === "string" && /^\d+$/.test(row[key] as string))) return null;
  return row as DonationReceipt;
}

function donorStory(inStages: boolean): FeeStorySlide[] {
  const art = (name: string) => `/prototype-fee-story/story-${name}.png`;
  return [
    { art: art("work"), title: "Helping takes real work", body: "The organizer shops, travels, delivers the help and posts proof, often over many days." },
    { art: art("share"), title: "So they set a small share", body: "Up to 5%, set before the cause opens and never raised later. It covers their fuel, phone data and time. Some organizers choose 0%." },
    { art: art("split"), title: "Where your $10 goes", body: "At least $9.30 reaches the people in need. Up to $0.50 goes to the organizer, $0.10 keeps Salapi going and $0.10 goes to disaster relief." },
    { art: art("vault"), title: "What's the 1% for disaster relief?", body: "A shared emergency fund. Every donation adds 1%, and when a flood, typhoon or earthquake strikes, 20% of the fund goes to two NGOs working on that disaster." },
    inStages
      ? { art: art("stages"), title: "Paid in stages", body: "The need is checked before the cause opens. The organizer gets the family's part in stages, each unlocked by receipts for the last. Their own share waits for proof of delivery and your rating." }
      : { art: art("two-steps"), title: "Paid in two steps", body: "The need is checked before the cause opens, and the family's part goes straight to them. The organizer's share waits until they prove delivery and donors like you rate it." },
    { art: art("refund"), title: "Or your money comes back", body: "If the organizer can't prove delivery in time, whatever is still held, including their share, comes back to you." },
    { art: art("helpers"), title: "Fair pay keeps helpers going", body: "For many organizers, helping is their daily work. A small, visible share lets them support their own families while they help others, and inspires more people to start." },
  ];
}

export default function CauseV1DonationScreen({ campaign, metadata: metadataValue, step, initialAmount, transactionHash, xlmPriceUsd, quoteFresh }: {
  campaign: CauseV1Campaign; metadata: unknown; step: CauseV1DonationStep; initialAmount?: string;
  transactionHash?: string; xlmPriceUsd: number | null; quoteFresh: boolean;
}) {
  const router = useRouter();
  const spending = useOwnedAccountRead(step === "amount" ? "/api/account/spending" : null, validSpendingResponse);
  const metadata = metadataObject(metadataValue);
  const cover = metadata.media?.find(photo => photo.type === "image" && photo.cover && typeof photo.url === "string")?.url
    ?? metadata.media?.find(photo => photo.type === "image" && typeof photo.url === "string")?.url;
  const organizer = metadata.beneficiary?.wallet === campaign.config.creator && metadata.beneficiary.username
    ? `@${metadata.beneficiary.username}` : `${campaign.config.creator.slice(0, 7)}…${campaign.config.creator.slice(-5)}`;
  const detailPath = causeV1DetailPath(campaign.id);
  const [amount, setAmount] = useState(() => initialAmount && /^\d{0,9}(?:\.\d{0,2})?$/.test(initialAmount) ? initialAmount : "5");
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const [auth, setAuth] = useState<"checking" | "signedIn" | "signedOut" | "unavailable">("checking");
  const [recovery, setRecovery] = useState<Recovery>("checking");
  const [recoveryError, setRecoveryError] = useState("");
  const [preview, setPreview] = useState<DonationPreview | null>(null);
  const [reviewLoaded, setReviewLoaded] = useState(step !== "review");
  const [busy, setBusy] = useState(false);
  const [receiptState, setReceiptState] = useState<ReceiptState>(step === "success" ? "checking" : "unavailable");
  const [receipt, setReceipt] = useState<DonationReceipt | null>(null);
  const [receiptError, setReceiptError] = useState("");
  const [story, setStory] = useState<StoryKey | null>(null);
  const [vaultInfo, setVaultInfo] = useState(false);
  const { locale } = useT();
  const t = causeCopy(locale);
  const said = (text: string) => t.text(balanceMessage(locale, text));
  const [copied, setCopied] = useState(false);
  const focusReturnRef = useRef<HTMLElement | null>(null);
  const overlayWasOpen = useRef(false);
  const actionLock = useRef(false);
  const statusLock = useRef(false);

  const cents = amountCents(amount);
  const availableStroops = spending.value?.balance.availableStroops ?? null;
  const availableUsd = availableStroops !== null && xlmPriceUsd && quoteFresh
    ? formatUsd(Number(BigInt(availableStroops)) / 10_000_000 * xlmPriceUsd) : null;
  const donationPrice = quoteFresh ? xlmPriceUsd : null;
  const minimumDonationStroops = donationPrice ? marketUsdToStroops("1.00", donationPrice) : null;
  const estimatedDonationStroops = cents !== null && donationPrice
    ? marketUsdToStroops((cents / 100).toFixed(2), donationPrice) : null;
  const walletBelowMinimum = availableStroops !== null && minimumDonationStroops !== null
    && BigInt(availableStroops) < minimumDonationStroops;
  const amountExceedsBalance = availableStroops !== null && estimatedDonationStroops !== null
    && estimatedDonationStroops > BigInt(availableStroops);
  const amountError = amount !== "" && (cents === null || cents < 100) ? "Enter $1 or more."
    : cents !== null && cents > 100_000_000_00 ? "Enter $100,000,000 or less." : "";
  const split = preview;
  const storySlides = useMemo(() => donorStory(campaign.config.recurring), [campaign.config.recurring]);
  const tx = typeof transactionHash === "string" && /^[a-f0-9]{64}$/i.test(transactionHash) ? transactionHash : "";
  const closeOverlays = useCallback(() => { setStory(null); setVaultInfo(false); }, []);
  const openStory = (key: StoryKey, trigger: HTMLButtonElement) => { focusReturnRef.current = trigger; setStory(key); };
  const openVaultInfo = (trigger: HTMLButtonElement) => { focusReturnRef.current = trigger; setVaultInfo(true); };
  const addMoney = () => {
    const amountPath = causeV1DonationPath(campaign.id, "amount", { amount });
    if (window.location.pathname === causeV1DonationPath(campaign.id))
      window.history.replaceState(window.history.state, "", amountPath);
    router.push("/topup");
  };
  const updateAmount = (value: string) => {
    if (!/^\d{0,9}(?:\.\d{0,2})?$/.test(value)) return;
    setAmount(value);
    if (window.location.pathname === causeV1DonationPath(campaign.id))
      window.history.replaceState(window.history.state, "", causeV1DonationPath(campaign.id, "amount", { amount: value }));
  };

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setLayer(document.querySelector<HTMLElement>(".sl-app-frame"));
      setPortalHost(document.getElementById("phone-layer") ?? document.body);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!story && !vaultInfo) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeOverlays(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeOverlays, story, vaultInfo]);

  useLayoutEffect(() => {
    const isOpen = Boolean(story || vaultInfo);
    if (isOpen) { overlayWasOpen.current = true; return; }
    if (overlayWasOpen.current) {
      overlayWasOpen.current = false;
      const target = focusReturnRef.current;
      focusReturnRef.current = null;
      target?.focus({ preventScroll: true });
    }
  }, [story, vaultInfo]);

  useEffect(() => {
    let active = true;
    void causeV1SignedInState().then(result => {
      if (!active) return;
      setAuth(result.ok && result.available ? result.signedIn ? "signedIn" : "signedOut" : "unavailable");
    }).catch(() => { if (active) setAuth("unavailable"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (step === "review") {
      const frame = window.requestAnimationFrame(() => {
        let saved: string | null = null;
        try { saved = sessionStorage.getItem(previewKey(campaign.id)); } catch { /* Recovery will offer a fresh amount route. */ }
        setPreview(readPreview(saved, campaign.id));
        setReviewLoaded(true);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (step === "amount") {
      try {
        const saved = sessionStorage.getItem(previewKey(campaign.id));
        if (saved) {
          const old = readPreview(saved, campaign.id);
          if (old) void causeV1CancelDonation(old.intentId);
          sessionStorage.removeItem(previewKey(campaign.id));
        }
      } catch { /* An expired review intent cannot submit without its original owner-bound token. */ }
    }
  }, [campaign.id, step]);

  useEffect(() => {
    if (step === "success") return;
    if (auth === "checking") return;
    if (auth === "unavailable") {
      const frame = window.requestAnimationFrame(() => {
        setRecovery("blocked");
        setRecoveryError("Sign-in and donation status could not be verified. Try again before donating.");
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (auth === "signedOut") {
      const frame = window.requestAnimationFrame(() => setRecovery("ready"));
      return () => window.cancelAnimationFrame(frame);
    }
    let active = true;
    void causeV1PendingDonation(campaign.id).then(result => {
      if (!active) return;
      if (!result.ok) {
        setRecovery("blocked");
        setRecoveryError(result.error);
      } else if (result.pending) {
        router.replace(causeV1DonationPath(campaign.id, "success", { tx: result.pending.transactionHash }));
      } else {
        setRecovery("ready"); setRecoveryError("");
      }
    }).catch(() => {
      if (active) { setRecovery("blocked"); setRecoveryError("Donation status could not be verified. Try again before donating."); }
    });
    return () => { active = false; };
  }, [auth, campaign.id, router, step]);

  const checkStatus = useCallback(async () => {
    if (!tx || statusLock.current || auth !== "signedIn") return;
    statusLock.current = true;
    setBusy(true); setReceiptError(""); setReceiptState("checking");
    try {
      const result = await causeV1CheckDonation(tx);
      if (result.ok) {
        const confirmed = readReceipt(result.receipt, campaign.id, tx);
        if (confirmed) { setReceipt(confirmed); setReceiptState("confirmed"); }
        else { setReceiptState("unavailable"); setReceiptError("The confirmed donation receipt could not be read. Check its status again."); }
      } else if ("pending" in result && result.pending) {
        setReceiptState("pending"); setReceiptError(result.error);
      } else if ("failed" in result && result.failed) {
        setReceiptState("failed"); setReceiptError(result.error);
      } else {
        setReceiptState("unavailable"); setReceiptError(result.error);
      }
    } catch (error) {
      setReceiptState("unavailable");
      setReceiptError(failureSentence(error, "Donation status could not be checked."));
    } finally { statusLock.current = false; setBusy(false); }
  }, [auth, campaign.id, tx]);

  useEffect(() => {
    if (step !== "success" || auth === "checking") return;
    if (auth !== "signedIn") {
      if (auth === "signedOut") router.replace(`/signin?next=${encodeURIComponent(causeV1DonationPath(campaign.id, "success", { tx }))}`);
      else {
        const frame = window.requestAnimationFrame(() => {
          setReceiptState("unavailable"); setReceiptError("Sign-in status could not be verified. Sign in and check this donation again.");
        });
        return () => window.cancelAnimationFrame(frame);
      }
      return;
    }
    if (!tx) {
      const frame = window.requestAnimationFrame(() => {
        setReceiptState("unavailable"); setReceiptError("This donation link has no transaction to check.");
      });
      return () => window.cancelAnimationFrame(frame);
    }
    void Promise.resolve().then(checkStatus);
  }, [auth, campaign.id, checkStatus, router, step, tx]);

  const startReview = async () => {
    if (!cents || cents < 100 || busy || recovery !== "ready") return;
    if (auth === "signedIn" && spending.status !== "ready") { setRecoveryError("Your available Testnet XLM balance could not be confirmed. Try again before donating."); return; }
    if (walletBelowMinimum || amountExceedsBalance) return;
    if (auth === "signedOut") {
      router.push(`/signin?next=${encodeURIComponent(causeV1DonationPath(campaign.id, "amount", { amount }))}`);
      return;
    }
    if (auth !== "signedIn") { setRecoveryError("Sign-in status could not be verified. Try again before donating."); return; }
    setBusy(true); setRecoveryError("");
    try {
      const result = await causeV1PrepareDonation(campaign.id, (cents / 100).toFixed(2));
      if (!result.ok) { setRecoveryError(result.error); return; }
      try {
        sessionStorage.setItem(previewKey(campaign.id), JSON.stringify(result));
      } catch {
        await causeV1CancelDonation(result.intentId);
        setRecoveryError("This browser could not keep the donation review. No transaction was submitted.");
        return;
      }
      setPreview(result);
      router.push(causeV1DonationPath(campaign.id, "review", { amount }));
    } catch (error) {
      setRecoveryError(failureSentence(error, "The donation could not be prepared."));
    } finally { setBusy(false); }
  };

  const goBackToAmount = async () => {
    const intentId = preview?.intentId;
    try { if (intentId) await causeV1CancelDonation(intentId); } finally {
      try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* The action still expires on the server. */ }
      setPreview(null);
      router.push(causeV1DonationPath(campaign.id, "amount", { amount }));
    }
  };

  const resumePending = async () => {
    setRecovery("checking"); setRecoveryError("");
    try {
      const result = await causeV1PendingDonation(campaign.id);
      if (!result.ok) { setRecovery("blocked"); setRecoveryError(result.error); }
      else if (result.pending) router.replace(causeV1DonationPath(campaign.id, "success", { tx: result.pending.transactionHash }));
      else { setRecovery("ready"); setRecoveryError(""); }
    } catch (error) {
      setRecovery("blocked"); setRecoveryError(failureSentence(error, "Donation status could not be verified. Try again before donating."));
    }
  };

  const retrySignInCheck = async () => {
    setAuth("checking");
    try {
      const result = await causeV1SignedInState();
      setAuth(result.ok && result.available ? result.signedIn ? "signedIn" : "signedOut" : "unavailable");
    } catch { setAuth("unavailable"); }
  };

  const confirm = async () => {
    if (!preview || busy || actionLock.current || recovery !== "ready") return;
    if (auth === "signedOut") {
      router.push(`/signin?next=${encodeURIComponent(causeV1DonationPath(campaign.id, "review", { amount }))}`);
      return;
    }
    if (auth !== "signedIn") return;
    actionLock.current = true; setBusy(true); setRecoveryError("");
    try {
      const result = await causeV1ConfirmDonation(preview.intentId).finally(invalidateMoneyReads);
      if (result.ok) {
        try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* Confirmation is already stored server-side. */ }
        router.replace(causeV1DonationPath(campaign.id, "success", { tx: result.hash }));
        return;
      }
      if ("pending" in result && result.pending && result.hash) {
        try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* The transaction hash is now the recovery key. */ }
        router.replace(causeV1DonationPath(campaign.id, "success", { tx: result.hash }));
        return;
      }
      if ("hash" in result && typeof result.hash === "string") {
        try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* The transaction hash is now the recovery key. */ }
        router.replace(causeV1DonationPath(campaign.id, "success", { tx: result.hash }));
        return;
      }
      const pending = await causeV1PendingDonation(campaign.id);
      if (pending.ok && pending.pending) {
        try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* The transaction hash is now the recovery key. */ }
        router.replace(causeV1DonationPath(campaign.id, "success", { tx: pending.pending.transactionHash }));
      } else if (pending.ok) {
        try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* The consumed intent cannot be used again. */ }
        setPreview(null); setReviewLoaded(true); setRecoveryError(result.error);
      } else {
        setRecovery("blocked");
        setRecoveryError("Donation status could not be verified. Check it before trying again.");
      }
    } catch (error) {
      try {
        const pending = await causeV1PendingDonation(campaign.id);
        if (pending.ok && pending.pending) {
          try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* The transaction hash is the recovery key. */ }
          router.replace(causeV1DonationPath(campaign.id, "success", { tx: pending.pending.transactionHash }));
        } else if (pending.ok) {
          try { sessionStorage.removeItem(previewKey(campaign.id)); } catch { /* The consumed intent cannot be used again. */ }
          setPreview(null); setReviewLoaded(true);
          setRecoveryError(failureSentence(error, "Donation status could not be verified. Check it before trying again."));
        } else {
          setRecovery("blocked"); setRecoveryError("Donation status could not be verified. Check it before trying again.");
        }
      } catch {
        setRecovery("blocked"); setRecoveryError("Donation status could not be verified. Check it before trying again.");
      }
    } finally { actionLock.current = false; setBusy(false); }
  };

  const shareReceipt = async () => {
    if (!receipt) return;
    const url = `${window.location.origin}${detailPath}`;
    const text = `I gave ${formatUsd(Number(receipt.amountUsd))} to ${campaign.title}, organized by ${organizer}. 1% goes to disaster relief.`;
    try {
      if (navigator.share) await navigator.share({ title: `I gave to ${campaign.title}`, text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }
    } catch (error) { if ((error as DOMException)?.name !== "AbortError") setReceiptError("Couldn't share the donation."); }
  };

  if (step !== "success" && (campaign.state !== "Funding" || campaign.paused)) return <div className={styles.screen}>
    <header className={styles.header}><Link href={detailPath} aria-label="Back to cause"><ArrowLeftIcon /></Link><h1>Donate</h1></header>
    <section className={styles.empty}><h2>{campaign.paused ? "Donations are paused" : "This cause has ended"}</h2>
      <p>{campaign.paused ? "The organizer isn't taking donations right now." : "It no longer takes donations."}</p><Link href={detailPath}>View cause</Link></section>
  </div>;

  const received = split ? formatStroops(split.netStroops, split.quoteUsdPerXlm) : null;
  const gross = split ? formatUsd(Number(split.amountUsd)) : "";
  const organizerShare = split ? formatStroops(split.organizerFeeStroops, split.quoteUsdPerXlm) : null;
  const vaultShare = split ? formatStroops(split.vaultFeeStroops, split.quoteUsdPerXlm) : null;
  const platformShare = split ? formatStroops(split.salapiFeeStroops, split.quoteUsdPerXlm) : null;

  return <>
    <div className={`${styles.screen} ${step === "review" ? styles.review : ""}`}>
      {step !== "success" && <header className={styles.header}>
        <Link href={step === "review" ? causeV1DonationPath(campaign.id, "amount", { amount }) : detailPath} aria-label="Back"
          onClick={step === "review" ? event => { event.preventDefault(); void goBackToAmount(); } : undefined}><ArrowLeftIcon /></Link>
        <div className={styles.headerText}><h1>{step === "review" ? "Review donation" : "Donate"}</h1>{step === "review" ? <p>{campaign.title}</p> : null}</div>
      </header>}

      {step === "amount" && <>
        <section className={styles.causeCard}>
          {cover && <MediaImage src={cover} width={72} height={72} alt="" loading="eager" />}
          <div><strong className="sl-cause-title">{campaign.title}</strong><small>{organizer}</small>
            {BigInt(campaign.goal) > 0n && <><span className={styles.miniProgress}><i style={{ width: `${Math.min(100, Math.round(Number(BigInt(causeRaisedUnits(campaign)) * 10_000n / BigInt(campaign.goal)) / 100))}%` }} /></span>
              <small>{`${formatStroops(causeRaisedUnits(campaign), xlmPriceUsd ?? 0) ?? "—"} raised of ${formatStroops(campaign.goal, xlmPriceUsd ?? 0) ?? "—"}`}</small></>}
          </div>
        </section>
        {walletBelowMinimum ? <section className={styles.empty} data-testid="cause-v1-low-balance">
          <Image src="/illustrations/empty-wallet.png" width={128} height={128} alt="" />
          <h2>{BigInt(availableStroops ?? "0") === 0n ? "Your wallet is empty" : "Your balance is under $1"}</h2>
          <p>{BigInt(availableStroops ?? "0") === 0n ? "Add money to donate to this cause." : "Donations start at $1. Add money to give to this cause."}</p>
        </section> : <section className={styles.amountCard}>
          <label htmlFor="cause-v1-donation-amount">Amount · USD</label>
          <div className={styles.amountInput}><span>$</span><input id="cause-v1-donation-amount" data-testid="cause-v1-donation-amount"
            inputMode="decimal" autoComplete="off" placeholder="0" value={amount} style={{ width: `${Math.max(1, amount.length)}ch` }}
            aria-invalid={!!amountError || amountExceedsBalance || undefined} onChange={amountChange(amount, updateAmount)} /></div>
          <p>{cents && cents > 0 && donationPrice && donationPrice > 0
            ? `≈ ${(cents / 100 / donationPrice).toLocaleString("en-US", { maximumFractionDigits: 2 })} XLM` : ""}</p>
          {amountError && amount && <small className={styles.error} role="status">{amountError}</small>}
          {amountExceedsBalance && <><small className={styles.error} role="status">{`That is more than your Salapi balance of ${availableUsd ?? formatXlm(availableStroops ?? "0")}.`}</small>
            <button type="button" className={styles.v1Link} onClick={addMoney}>Add money</button></>}
          <div className={styles.presets}>{PRESETS.map(value => <button type="button" key={value} aria-pressed={cents === value}
            onClick={() => updateAmount(String(value / 100))}>{`$${value / 100}`}</button>)}</div>
        </section>}
        <section className={styles.payFrom}><span>Pay from</span><strong>{auth === "signedIn" && spending.status === "loading" ? "Checking your wallet…"
          : auth === "signedIn" && spending.status === "unavailable" ? "Balance unavailable"
            : availableUsd ? `Salapi balance · ${availableUsd}` : "Salapi balance · Stellar Testnet XLM"}</strong></section>
        {auth === "signedIn" && spending.status === "unavailable" && <p className={styles.error} role="alert">
          Your balance could not be verified. <button type="button" className={styles.v1Link} onClick={spending.refresh}>Try again</button>
        </p>}
        {recoveryError && <p className={styles.error} role="alert">{said(recoveryError)}</p>}
        {auth === "unavailable" ? <button type="button" className={styles.v1Link} onClick={() => void retrySignInCheck()}>Retry sign-in check</button>
          : recovery === "blocked" && <button type="button" className={styles.v1Link} onClick={() => void resumePending()}>Check donation status</button>}
      </>}

      {step === "review" && <>
        {split ? <>
          <div className={styles.total}><strong>{gross}</strong><span>You pay</span></div>
          <h2 className={styles.groupLabel}>From</h2>
          <section className={styles.breakdown}><div className={styles.row}>
            <span className={styles.rowIcon}><Wallet size={20} /></span><span className={styles.rowMain}><strong>Salapi balance</strong><small>Stellar Testnet wallet</small></span>
          </div></section>
          <h2 className={styles.groupLabel}>To</h2>
          <section className={styles.breakdown}><div className={styles.row}>
            <span className={styles.person}>{organizer.startsWith("@") ? organizer.slice(1, 2).toUpperCase() : organizer.slice(0, 1)}</span>
            <span className={styles.rowMain}><span className={styles.rowName}><strong>{organizer}</strong></span><small>Organizer fee</small></span>
            <strong className={styles.value}>{organizerShare ?? "—"}<small>{`${campaign.config.organizerFeeBps / 100}%`}</small></strong>
            <button type="button" aria-label="What is the organizer fee?" aria-haspopup="dialog" onClick={event => openStory("organizer", event.currentTarget)}><Info size={18} /></button>
          </div></section>
          <section className={styles.breakdown}>
            <div className={styles.row}><span className={`${styles.rowIcon} ${styles.vaultIcon}`}><Image src="/prototype-ui/tile-vault.png" width={28} height={28} alt="" /></span>
              <span className={styles.rowMain}><strong>{t("Disaster relief")}</strong></span><strong className={styles.value}>{vaultShare ?? "—"}<small>{percentOf(split.vaultFeeStroops, split.amountStroops)}</small></strong>
              <button type="button" aria-label={t("What is the disaster relief share?")} aria-haspopup="dialog" onClick={event => openVaultInfo(event.currentTarget)}><Info size={18} /></button></div>
            <div className={styles.row}><span className={styles.rowIcon}>%</span><span className={styles.rowMain}><strong>Platform fee</strong></span>
              <strong className={styles.value}>{platformShare ?? "—"}<small>{percentOf(split.salapiFeeStroops, split.amountStroops)}</small></strong>
              <button type="button" aria-label="What is the platform fee?" aria-haspopup="dialog" onClick={event => openStory("platform", event.currentTarget)}><Info size={18} /></button></div>
          </section>
          <section className={`${styles.breakdown} ${styles.causeReceives}`}><div className={styles.row}>
            <span className={`${styles.rowIcon} ${styles.receiveIcon}`}><CheckCircle size={22} /></span><span className={styles.rowMain}><strong>Cause receives</strong></span>
            <strong className={styles.value}>{received ?? "—"}<small>{percentOf(split.netStroops, split.amountStroops)}</small></strong>
            <button type="button" aria-label="What does the cause receive?" aria-haspopup="dialog" onClick={event => openStory("cause", event.currentTarget)}><Info size={18} /></button>
          </div></section>
          <p className={styles.escrowNote}>{`USD estimates use $${split.quoteUsdPerXlm.toFixed(4)} per XLM. Network fee: ${split.feeStroops} stroops.`}</p>
        </> : <section className={styles.empty}>
          <h2>{reviewLoaded ? "This review expired" : "Loading donation review…"}</h2>
          <p>{reviewLoaded ? "Go back and review the amount again. No donation was submitted." : "Checking the saved donation review."}</p>
        </section>}
        {recoveryError && <p className={styles.error} role="alert">{said(recoveryError)}</p>}
        {auth === "unavailable" ? <button type="button" className={styles.v1Link} onClick={() => void retrySignInCheck()}>Retry sign-in check</button>
          : recovery === "blocked" && <button type="button" className={styles.v1Link} onClick={() => void resumePending()}>Check donation status</button>}
      </>}

      {step === "success" && <section className={styles.success} data-testid="cause-v1-donation-status">
        {receiptState === "confirmed" && receipt ? <>
          <CheckCircle size={66} weight="fill" />
          <h2>Thank you</h2>
          <p>Your gift is on its way. Share it and bring one more person along.</p>
          <figure className={styles.receipt}>
            {cover && <MediaImage src={cover} width={370} height={150} alt="" />}
            <strong>{formatUsd(Number(receipt.amountUsd))}</strong>
            <span>{`I gave ${formatUsd(Number(receipt.amountUsd))} to ${campaign.title}.`}</span>
            <small>{`Organized by ${organizer} · 1% goes to disaster relief.`}</small>
          </figure>
          <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${tx}`} target="_blank" rel="noreferrer">View transaction on Stellar</a>
        </> : <>
          {receiptState === "failed" ? <XCircle size={66} weight="fill" data-failed="true" />
            : <Clock size={66} weight="fill" data-pending="true" />}
          <h2>{receiptState === "pending" ? "Donation is confirming" : receiptState === "failed" ? "Donation not confirmed" : "Checking donation"}</h2>
          <p>{receiptState === "pending" ? "The transaction may still be settling. Do not submit another donation." : receiptState === "failed" ? "The transaction failed on Stellar. No donation was confirmed." : "Check the transaction status before trying again."}</p>
          {receiptError && <p role="status">{said(receiptError)}</p>}
          {tx && <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${tx}`} target="_blank" rel="noreferrer">View transaction on Stellar Testnet</a>}
        </>}
      </section>}
    </div>

    {layer && createPortal(<Guarded className={styles.actionBar} step={step}>
      {step === "amount" ? walletBelowMinimum ? <button type="button" className={styles.primaryButton} onClick={addMoney}>Add money<span>›</span></button>
        : <button type="button" className={styles.primaryButton} data-testid="cause-v1-review-donation"
        disabled={!cents || cents < 100 || !!amountError || amountExceedsBalance || busy || recovery !== "ready" || auth === "checking" || auth === "unavailable"
          || auth === "signedIn" && spending.status !== "ready"}
        onClick={() => void startReview()}>{busy ? "Preparing…" : auth === "signedOut" ? "Sign in to donate" : "Review donation"}<span>›</span></button>
        : step === "review" ? split && reviewLoaded ? <>
          <button type="button" className={styles.primaryButton} data-testid="cause-v1-confirm-donation" disabled={busy || recovery !== "ready" || !preview || auth !== "signedIn"}
            onClick={() => void confirm()}>{busy ? "Confirming…" : "Confirm donation"}</button>
          <p className={styles.arrives}>Arrives instantly.</p>
        </> : <button type="button" className={styles.primaryButton} onClick={() => router.replace(causeV1DonationPath(campaign.id, "amount", { amount }))}>Back to amount</button>
        : receiptState === "confirmed" && receipt ? <>
          <button type="button" className={styles.shareSuccess} onClick={() => void shareReceipt()}>{copied ? "Copied" : "Share"}</button>
          <Link className={styles.primaryButton} href={detailPath}>Done</Link>
        </> : receiptState === "failed" ? <button type="button" className={styles.primaryButton} onClick={() => router.replace(causeV1DonationPath(campaign.id, "amount", { amount }))}>Review again</button>
          : auth !== "signedIn" ? <button type="button" className={styles.primaryButton} disabled={auth === "checking"} onClick={() => void retrySignInCheck()}>Retry sign-in check</button>
            : !tx ? <Link className={styles.primaryButton} href={detailPath}>Back to cause</Link>
              : <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => void checkStatus()}>{busy ? "Checking…" : "Check status"}</button>}
    </Guarded>, layer)}

    {portalHost && (story || vaultInfo) && createPortal(<div className={styles.sheetBackdrop} role="presentation" onClick={closeOverlays}>
      {story && <section className={styles.storySheet} role="dialog" aria-modal="true" aria-label="Where your donation goes" onClick={event => event.stopPropagation()}>
        <div className={styles.sheetHandle} /><PrototypeFeeStory key={story} slides={storySlides}
          start={donorStoryStart[story]} ariaLabel="Where your donation goes" onDone={closeOverlays} />
      </section>}
      {vaultInfo && <section className={styles.helpSheet} role="dialog" aria-modal="true" aria-label={t("Disaster relief")} onClick={event => event.stopPropagation()}>
        <div className={styles.sheetHandle} /><figure className={styles.vaultStory}>
            <Image src="/prototype-fee-story/illo-vault.png" width={400} height={220} alt="" /><figcaption>A shared pool for the next disaster.</figcaption>
        </figure>
        <p>1% of every donation goes into a shared fund for disaster relief. Every amount in and out is public on Stellar.</p>
        <div className={styles.vaultRows}><div><span>From this donation</span><strong>{vaultShare ?? "—"}</strong></div>
          <div><span>Network</span><strong>Stellar Testnet</strong></div></div>
        <Btn onClick={closeOverlays}>Got it</Btn>
        {!VAULT_HIDDEN && <Link href="/vault" className={styles.vaultLink}>See the vault</Link>}
      </section>}
    </div>, portalHost)}
  </>;
}

function ArrowLeftIcon() { return <span aria-hidden="true">{Ico.back({ size: 20 })}</span>; }

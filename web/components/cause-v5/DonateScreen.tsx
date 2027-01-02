"use client";

// Donate to a Cause v5 (/donate/v5-<n>, and its /success). The live Donate screen (components/screens/
// CauseV2DonationScreen.tsx: K2 one screen, K1 tip, claim a username, wallet states) drawn from the same styles and
// parts, with the v5 money rules: the gift goes into the cause whole and its fees come off at each withdrawal, and the
// tip travels in the same payment. One tap prepares and confirms; the prepared figures must be the ones on screen. An
// outcome that is not known is looked up (DonateAfter.tsx), never sent again.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { RiArrowLeftSLine, RiArrowRightSLine, RiHandHeartLine, RiHeartFill, RiHeartLine, RiInformationFill, RiLoader4Line, RiWallet3Line } from "@remixicon/react";
import { myHandle } from "@/app/actions";
import AccountAvatar from "@/components/AccountAvatar";
import { CauseSheet, CauseToast, useAppFrame, useCauseToast } from "@/components/cause/CauseParts";
import DonateTipBody, { DONATE_TIP_OPEN, DONATE_TIP_RESULT, NO_TIP_AMOUNT, TipSplitLine } from "@/components/cause/DonateTipSheet";
import DonorFeeInfo, { type DonorFeeInfoKey } from "@/components/cause/DonorFeeInfo";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import YouPay from "@/components/cause/YouPay";
import { replaceInPlace } from "@/components/RouteMotion";
import AmountTapArea from "@/components/ui/AmountTapArea";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import { sparkAt } from "@/components/ui/react-bits/spark";
import UsernameOnboarding from "@/components/UsernameOnboarding";
import { SendingDots, SendingMark, useSendingArt } from "@/components/wallet/SendingMark";
import TypeInRow from "@/components/wallet/TypeInRow";
import { Guarded, PoweredBy } from "@/components/wallet/WalletKit";
import source from "@/components/cause/CauseSource.module.css";
import styles from "@/components/screens/PrototypeDonationScreen.module.css";
import { donationParams, expectConversion, trackExpected } from "@/lib/analytics";
import type { AvailableBalance } from "@/lib/available-balance";
import { CAUSE_HELD, CAUSE_HOLD_UNREAD } from "@/lib/cause-controls";
import { ENABLE_USDC_HREF } from "@/lib/cause-usdc-lines";
import { confirmCauseV2Donation, rememberCauseV2Donation } from "@/lib/cause-v2-just-donated";
import { causeV2DonatePath, DONATE_AMOUNT_DRAFT, DONATE_MIN_CENTS, donateAmountCents } from "@/lib/cause-v2-route";
import { causeDonateScreenSplit, causeDonationCents, causeDonationShares, oneSalapiFee } from "@/lib/cause-v2-view";
import type { CauseV5Gift, CauseV5GiftActions, CauseV5GiftCode, CauseV5GiftFailure, CauseV5GiftReview } from "@/lib/cause-v5-view";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { balanceMessage, balanceText } from "@/lib/i18n/insufficient-balance";
import { openPasskeyApproval, passkeyApprovalMessage, usePasskeyCustody, type PasskeyWindow } from "@/lib/passkey-approval";
import { donateTipDraft } from "@/lib/send-asset";
import { NETWORK_FEE_ESTIMATE_STROOPS } from "@/lib/spend-check";
import { amountGo, amountInput, DONATE_TOTAL, toDonateTotal } from "@/lib/ui/amount-input";
import { KEPT_FORM, takeKept, useAddMoney } from "@/lib/ui/come-back";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { keepActivityAfterWrite } from "@/lib/ui/private-read";
import { sessionCookieOwner } from "@/lib/ui/session-owner";
import { usdcShortfallLine, type UsdcShortfallFigures } from "@/lib/ui/shortfall-line";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { readCauseV5, useCauseAhead } from "@/lib/ui/useCauseAhead";
import { useNewReads } from "@/lib/ui/useNewReads";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useLocalAmount, type AmountCarried } from "@/lib/ui/useLocalAmount";
import { usePublicCauseOrganizer } from "@/lib/ui/usePublicCauseOrganizer";
import { spendingUsdc, useSpendingBalance } from "@/lib/ui/useSpendingBalance";
import { noWait } from "@/lib/ui/no-wait";
import { formatUsdcAvailable, usdCentsToUsdcUnits, USDC_UNITS_PER_CENT, USDC_UNITS_PER_DOLLAR, usdcUnitsToCents, usdCentsToText } from "@/lib/usdc-money";
import { isUsdcShortfall, USDC_BALANCE_MESSAGES, usdcSpendCheck, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import DonateAfter, { type AfterDonate } from "./DonateAfter";

export type DonateCause = {
  routeId: string; title: string; photoUrl: string | null; creator: string;
  /** The organizer's @username without the @. */
  organizer: string | null;
  organizerFeeBps: number;
  /** As the server's clock and the contract had it when the page was read (`held`: by Salapi); the server checks again at every step. */
  taking: "open" | "paused" | "held" | "closed";
};
/** Reads the route starts on the server; each stands in for the screen's first call only. */
export type DonateReads = { /** When the server started them (ms). */ readAt: number; spending: Promise<unknown> | null; pending: ReturnType<CauseV5GiftActions["pendingGift"]> | null;
  handle: Promise<string | null> | null };
/** Local preview only: a wallet that nobody owns. */
export type DonateSample = { xlm: AvailableBalance; usdc: UsdcSpendingBalance; handle: string | null };

const PRESETS = [200, 500, 1000, 2000];
const HASH = /^[a-f0-9]{64}$/;
/** The tip sheet's own closing, so the burst on the tip's button is seen (as on the live Donate). */
const TIP_SPARK_MS = 260;
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usdShort = (cents: number) => usd(cents).replace(/\.00$/, "");

/** This tab's notes, so a reload can say what a tap did: the review sent to Confirm, and whether a gift shows its donor. */
const note = {
  read: (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } },
  write: (key: string, value: string | null) => {
    try { if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch { /* Storage blocked: the server still knows an open gift. */ }
  },
};
/** The web version's Donate popup runs this screen in a frame named `data-web-popup="donate"` (WebQuickDonate). */
const noSubscribe = () => () => {};
const inDonatePopup = () => { try { return window.frameElement?.getAttribute("data-web-popup") === "donate"; } catch { return false; } };

const sentKey = (routeId: string, donor: string) => `salapi:testnet:donating:v1:${routeId}:${donor}`;
const namedKey = (hash: string) => `salapi:testnet:donated-as:v1:${hash}`;

export default function DonateScreen({ cause, actions, initialAmount = "", initialTyped = "", transactionHash = "", donor = "", donorHandle, initialReads: early = null, sample = null }: {
  cause: DonateCause; actions: CauseV5GiftActions; initialAmount?: string; transactionHash?: string;
  /** What was typed in a local currency for `initialAmount` (lib/local-amount.ts typedTag), from the address. */
  initialTyped?: string;
  /** The signed-in wallet, so another account signing in on this tab never reads this one's note. */
  donor?: string; /** Their @username (null: none), when the route knew it in time for the first paint. */ donorHandle?: string | null;
  initialReads?: DonateReads | null; sample?: DonateSample | null;
}) {
  usePasskeyCustody();
  const { routeId, title, organizerFeeBps } = cause;
  const donatePath = `/donate/${routeId}`, causePath = `/cause/${routeId}`, sentNote = sentKey(routeId, donor);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const v = useMemo(() => causeV5GiveCopy(locale), [locale]);
  const frame = useAppFrame();
  const toast = useCauseToast();
  const back = useGoBack(causePath);
  const exitFlow = useExitFlow();
  const toCause = () => exitFlow(FLOW_EXITS.donateV5(routeId), { refresh: true });

  // Thank you opens in place (replaceInPlace); Back then Forward restores this screen at `/success?tx=`, which is Thank you too.
  const addressTx = pathname?.endsWith("/success") ? search?.get("tx") ?? "" : "";
  const [startHash] = useState(() => [transactionHash, addressTx].find(tx => HASH.test(tx)) ?? "");
  const [after, setAfter] = useState<AfterDonate | null>(() => startHash ? { state: "checking", hash: startHash } : null);
  // Typed in the Currency setting (K10, lib/ui/useLocalAmount): `field.text` is what the field holds, and `amount` the exact
  // dollars it makes, which is all this screen checks, shows and sends.
  // Back from Add money, the form is as it was left: the amount, the tip and "Donate anonymously" (lib/ui/come-back).
  const [kept] = useState(() => takeKept(pathname ?? ""));
  const field = useLocalAmount(true, kept ?? { amount: DONATE_AMOUNT_DRAFT.test(initialAmount) ? initialAmount : "", typed: initialTyped });
  const amount = field.usd;
  // While the amount field has focus every figure answers at once; a quick amount or a tip rolls them (as AmountCard).
  const [typing, setTyping] = useState(false);
  // Its exact dollars, and what was typed when that was a local amount, for Edit.
  const [{ amount: tipText, typed: tipTyped }, setTipChosen] = useState<AmountCarried>(kept ? { amount: kept.tip, typed: kept.tipTyped } : NO_TIP_AMOUNT);
  const tipLine = useRef<HTMLSpanElement>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const inPopup = useSyncExternalStore(noSubscribe, inDonatePopup, () => false);
  useCauseAhead(after?.state === "confirmed" && !inPopup, routeId, signal => readCauseV5(routeId, signal));
  const [info, setInfo] = useState<DonorFeeInfoKey | null>(null);
  const [handle, setHandle] = useState<string | null>(sample?.handle ?? donorHandle ?? null);
  const [handleChecked, setHandleChecked] = useState(!!sample || donorHandle !== undefined);
  // Known before the first paint: the organizer giving to their own cause is offered no tip, so no place is kept for one.
  const [ownCause] = useState(() => !!donor && donor === cause.creator || !!cause.organizer && (sample ? sample.handle : donorHandle) === cause.organizer);
  // Owner decision (7 Dec 2026): the box starts unticked, so a donor with a @username is shown by it.
  const [anonymous, setAnonymous] = useState(kept ? kept.anonymous === "1" : search?.get("anon") === "1");
  const [named, setNamed] = useState<boolean | null>(null);
  const [claiming, setClaiming] = useState(false);
  const claimBusy = useRef(false);
  const [ready, setReady] = useState<"checking" | "ready" | "blocked">("checking");
  const [error, setError] = useState("");
  const [refused, setRefused] = useState<(UsdcShortfallFigures & { of: string }) | null>(null);
  const [busy, setBusy] = useState(!!startHash);
  const [sending, setSending] = useState<{ units: string; slow: boolean } | null>(null);
  useSendingArt();
  const lock = useRef(false);
  // An answer that lands after the donor went Back must not rewrite the address of the page they are on now.
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);

  const initialReads = useNewReads(early);
  const spending = useSpendingBalance(after ? null : "/api/account/spending", sample?.xlm ?? null, initialReads?.spending ?? null);
  const shown = spending.value ?? spending.checking ?? null;
  const rereading = !spending.value && !!spending.checking;
  const line = sample ? sample.usdc : spendingUsdc(shown);
  const available = line ? BigInt(line.availableUnits) : null;
  // Typed in rupiah, peso or dong, the balance reads in it too, then in dollars, as on Send.
  const localBalance = line && field.local ? field.available(line.availableUnits) : null;
  const blocked = !!line && !(line.trustline && line.authorized);
  const low = !blocked && available !== null && available < USDC_UNITS_PER_DOLLAR;

  const organizerRead = usePublicCauseOrganizer(cause.creator);
  const organizerName = cause.organizer ? `@${cause.organizer}` : `${cause.creator.slice(0, 6)}…${cause.creator.slice(-4)}`;
  const organizerPhoto = organizerRead?.photoUrl ?? null;
  const organizer = useMemo(() => ({ name: organizerName, handle: cause.organizer, photoUrl: organizerPhoto }), [organizerName, cause.organizer, organizerPhoto]);
  const showName = !anonymous && !!handle;

  const cents = donateAmountCents(amount);
  const amountUnits = cents ? usdCentsToUsdcUnits(BigInt(cents)) : 0n;
  const tipOffered = !!cause.organizer && !ownCause && handleChecked && handle !== cause.organizer;
  // The tip's line is there from the first paint, so no row under it moves when the donor's name is read.
  const tipSlot = !!cause.organizer && !ownCause;
  const tipNote = tipSlot && handleChecked && handle === cause.organizer ? t("You run this cause") : null;
  const tipDraft = tipOffered ? donateTipDraft(tipText) : null;
  const tipUnits = tipDraft?.units ?? 0n;
  const tipCents = Number(tipUnits / USDC_UNITS_PER_CENT);
  const totalUnits = amountUnits + tipUnits;
  const tooSmall = cents === null || cents < DONATE_MIN_CENTS;
  const gap: UsdcShortfallFigures | null = (() => {
    if (!line || !shown || blocked || amountUnits === 0n) return null;
    const check = usdcSpendCheck({ amountUnits: totalUnits, usdc: line, xlm: shown.balance,
      feeStroops: shown.networkFeeSponsored === true || sample ? 0n : NETWORK_FEE_ESTIMATE_STROOPS });
    return check.ok ? refused?.of === `${field.text}+${tipUnits}` ? refused : null : check;
  })();
  // What the fees come to when the whole gift has been withdrawn, by the contract's shares (Salapi's and the organizer's).
  const parts = oneSalapiFee(cents ? causeDonateScreenSplit(cents, organizerFeeBps) : null);
  const split = parts && cents ? causeDonationCents(cents, parts) : null;
  const shareOf = parts ?? oneSalapiFee(causeDonateScreenSplit(10_000, organizerFeeBps));
  const shares = shareOf ? causeDonationShares(shareOf, locale) : null;
  const canDonate = !tooSmall && !gap && !busy && ready === "ready" && spending.status === "ready" && !!line && handleChecked && !rereading;

  // The address keeps the dollars, what was typed and "Donate anonymously", so a reload comes back to them.
  const carry = (next: AmountCarried, hidden = anonymous) =>
    window.history.replaceState(window.history.state, "", causeV2DonatePath(routeId, "amount", { ...next, anonymous: hidden }));
  const addMoney = useAddMoney(() => ({ ...field.carried, anonymous: anonymous ? "1" : "", tip: tipText, tipTyped }),
    amountUnits > 0n && available !== null ? totalUnits - available : null);
  const update = (next: string) => {
    if (busy || !field.accepts(next, text => DONATE_AMOUNT_DRAFT.test(text))) return;
    if (ready !== "blocked") setError("");
    carry(field.edit(next));
  };
  const figure = amountInput(field.text, field.local, update);
  const localPresets = field.presets(available);

  /** Shows what a gift did. A confirmed one this tab sent counts once (lib/analytics). */
  const show = useCallback((gift: CauseV5Gift) => {
    const hash = gift.state === "confirmed" ? gift.receipt.hash : gift.hash;
    setAfter(gift);
    if (hash) {
      const as = note.read(namedKey(hash));
      setNamed(current => current ?? (as === null ? null : as === "1"));
      if (open.current) replaceInPlace(`${donatePath}/success?tx=${hash}`);
    }
    if (gift.state !== "confirmed") return;
    trackExpected(gift.receipt.hash, "donate", donationParams({ asset: "USDC", amountUsd: usdCentsToText(usdcUnitsToCents(gift.receipt.amountUnits, "floor")) }));
    void keepActivityAfterWrite(gift.receipt.hash);
    // The lists and the cause page this tab opens next have the gift at once, also from a copy made before it.
    try { confirmCauseV2Donation(sessionStorage, routeId, gift.receipt.hash, { grossStroops: gift.receipt.amountUnits, amountUsd: null }, new Date()); }
    catch { /* Storage blocked: the server's reads have it within a minute or two. */ }
  }, [donatePath, routeId]);

  /** As `show`, for a gift the server looked up. It goes on telling one that landed until this screen, which now has it,
   *  asks for it by its hash: an answer can be lost on the way. */
  const found = useCallback((gift: CauseV5Gift) => {
    show(gift);
    if (gift.state === "confirmed") void actions.checkGift(gift.receipt.hash).catch(() => undefined);
  }, [actions, show]);

  /** Reads an open gift again, and says whether there is one. It never sends anything. */
  const check = useCallback(async (hash: string | null): Promise<boolean> => {
    setBusy(true);
    const unread = () => setAfter({ state: "checking", hash, error: t("Donation status could not be checked.") });
    try {
      if (hash) { const read = await actions.checkGift(hash); if (read.ok) show(read.gift); else unread(); return read.ok; }
      const read = await actions.pendingGift(routeId);
      if (!read.ok) unread(); else if (read.gift) { note.write(sentNote, null); found(read.gift); return true; } else setAfter({ state: "lost" });
    } catch { unread(); } finally { setBusy(false); }
    return false;
  }, [actions, found, routeId, sentNote, show, t]);

  /** What a review handed to Confirm did, when its answer never came. One still unused is cancelled, so it can no longer pay. */
  const whatBecame = useCallback(async (intentId: string): Promise<CauseV5Gift | "unsent" | "lost"> => {
    if ((await actions.cancelGift(intentId).catch(() => null))?.ok) return "unsent";
    const open = await actions.pendingGift(routeId).catch(() => null);
    return open?.ok && open.gift ? open.gift : "lost";
  }, [actions, routeId]);
  const settle = useCallback((became: CauseV5Gift | "unsent" | "lost") => {
    if (became === "lost") { setAfter({ state: "lost" }); return; }
    note.write(sentNote, null);
    if (became === "unsent") setError(v("That didn't work, and nothing was sent. Try again in a moment.")); else found(became);
  }, [found, sentNote, v]);

  /** A donation still open is shown before a new one is offered. While that can't be read, the button reads it again. */
  const readPending = async (early?: DonateReads["pending"]) => {
    setReady("checking"); setError("");
    const read = await Promise.resolve(early ?? actions.pendingGift(routeId)).catch(() => null);
    if (!open.current) return;
    if (read?.ok) { if (read.gift) found(read.gift); setReady("ready"); setError(""); return; }
    if (read && "code" in read && read.code === "signed_out") { router.replace(`/signin?next=${encodeURIComponent(donatePath + window.location.search)}`); return; }
    setReady("blocked"); setError(t("Donation status could not be verified. Try again before donating."));
  };

  // On open: Thank you's own gift, else a donation whose outcome is still open, which is shown before a new one is offered.
  useEffect(() => {
    void (async () => {
      if (startHash) { await check(startHash); return; }
      const sent = note.read(sentNote);
      const became = sent ? await whatBecame(sent) : null;
      if (!open.current) return;
      if (became && became !== "unsent") { settle(became); return; }
      note.write(sentNote, null);
      await readPending(initialReads?.pending ?? undefined);
    })();
    // Read once, as the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (sample) return;
    let active = true;
    // A name claimed in the sheet meanwhile is kept if this (earlier) lookup answers without one.
    // The page's own answer is final only when it names one: Back can show a page from before a name was claimed.
    void Promise.resolve(initialReads?.handle ?? null).then(name => name ?? myHandle()).catch(() => null).then(name => { if (active) { setHandle(current => name ?? current); setHandleChecked(true); } });
    return () => { active = false; };
    // The route's own read stands in for this one, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sample]);

  /** A tip was chosen: its button takes the amount, with one small burst once the sheet over it is gone. */
  const addTip = useCallback((value: AmountCarried) => {
    setTipChosen(value); setTipOpen(false);
    window.setTimeout(() => sparkAt(tipLine.current?.firstElementChild ?? null), TIP_SPARK_MS);
  }, []);
  const tipWords = { split: v("98% goes to the organizer, 2% to Salapi."),
    whereItGoes: v("Your tip goes in the same payment as your donation. The organizer gets it after they post photos of what the money bought.") };
  /** The tip's amount: a sheet on the phone, a dialog over the web version's Donate popup, which answers in a message ("" for none). */
  const openTip = () => {
    if (!inPopup || !cause.organizer) { setTipOpen(true); return; }
    window.parent.postMessage({ type: DONATE_TIP_OPEN, handle: cause.organizer, initial: tipDraft?.usd ?? "", typed: tipTyped || field.unit, photoUrl: organizerPhoto, words: tipWords },
      window.location.origin);
  };
  useEffect(() => {
    if (!inPopup) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      const data = event.data as { type?: unknown; usd?: unknown; typed?: unknown } | null;
      if (data?.type !== DONATE_TIP_RESULT || typeof data.usd !== "string") return;
      const draft = donateTipDraft(data.usd);
      if (draft) addTip({ amount: draft.usd, typed: typeof data.typed === "string" ? data.typed : "" }); else if (data.usd === "") setTipChosen(NO_TIP_AMOUNT);
    };
    window.addEventListener("message", onMessage);
    // Opened again after Add money: the popup answers with the tip the form held then.
    window.parent.postMessage({ type: KEPT_FORM }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, [addTip, inPopup]);

  const refusal = (code: CauseV5GiftCode): string => {
    switch (code) {
      case "invalid_amount": return t("Enter $1 or more.");
      case "invalid_tip": return v("The tip can't be sent right now, and nothing was sent. You can still donate without it.");
      case "paused": return t("The organizer isn't taking donations right now.");
      case "closed": return t("It no longer takes donations.");
      case "held": return t(CAUSE_HELD);
      case "hold_unread": return t(CAUSE_HOLD_UNREAD);
      case "own_wallet": return v("This wallet belongs to the cause, so it can't donate to it.");
      case "no_wallet": return v("Your wallet could not be opened, and nothing was sent.");
      case "expired": return v("That took too long, and nothing was sent. Tap Donate again.");
      case "network_fee": return v("Salapi can't cover the network fee right now. Nothing was sent. Try again later.");
      case "too_many_reviews": return v("You've already reviewed many transactions this hour. Nothing was sent. Try again later.");
      case "passkey_signature_needed": return v("Approve this with your passkey first. No transaction was submitted.");
      default: return v("That didn't work, and nothing was sent. Try again in a moment.");
    }
  };
  /** Refused before anything was sent, or by an earlier gift still open. */
  const refuse = async (failure: CauseV5GiftFailure) => {
    if (isUsdcShortfall(failure)) { setRefused({ of: `${field.text}+${tipUnits}`, reason: failure.reason, availableUnits: failure.availableUnits,
      xlmAvailableStroops: failure.xlmAvailableStroops, feeStroops: failure.feeStroops }); spending.refresh(); return; }
    if ("error" in failure) { setError(balanceMessage(locale, failure.error)); return; }
    if (failure.code === "signed_out") { router.replace(`/signin?next=${encodeURIComponent(causeV2DonatePath(routeId, "amount", { ...field.carried, anonymous }))}`); return; }
    if (failure.code === "gift_checking") {
      // From here or from another tab, and shown as it stands: this tap sent nothing.
      if (failure.gift) { note.write(sentNote, null); show(failure.gift); } else if (!await check(null)) return;
      toast.show(v("This is your earlier donation. Nothing new was sent."));
      return;
    }
    setError(refusal(failure.code));
  };

  const send = async (review: CauseV5GiftReview, passkey: PasskeyWindow | null) => {
    const as = showName;
    setSending({ units: review.amountUnits, slow: false });
    const slow = window.setTimeout(() => setSending(current => current && { ...current, slow: true }), 15_000);
    try {
      // A passkey wallet approves on wallet.salapi.app first, in the window this tap opened (lib/passkey-approval.ts).
      const outcome = passkey ? await passkey.approve(review.intentId).wait() : "signed";
      if (outcome !== "signed") { setError(t.text(passkeyApprovalMessage(outcome))); return; }
      note.write(sentNote, review.intentId);
      const result = await actions.confirmGift(review.intentId, as).finally(invalidateMoneyReads);
      if (!result.ok) { if (!("code" in result && result.code === "gift_checking")) note.write(sentNote, null); await refuse(result); return; }
      note.write(sentNote, null);
      const hash = result.gift.state === "confirmed" ? result.gift.receipt.hash : result.gift.hash;
      setNamed(as);
      if (hash) {
        note.write(namedKey(hash), as ? "1" : "0"); expectConversion(hash, "donate");
        // How this donor chose to appear, for the cause page once the gift is confirmed (lib/cause-v2-just-donated.ts).
        const ownerId = sessionCookieOwner();
        try { if (ownerId) rememberCauseV2Donation(sessionStorage, { ownerId, campaignId: routeId, transactionHash: hash, donor: as ? `@${handle}` : null, grossStroops: review.amountUnits, amountUsd: null }); }
        catch { /* Storage blocked: the cause page's server read still lists it. */ }
      }
      show(result.gift);
    } catch { settle(await whatBecame(review.intentId)); }
    finally { window.clearTimeout(slow); setSending(null); lock.current = false; setBusy(false); field.release(); }
  };

  /** One tap: prepares the figures on screen and confirms them at once, or cancels and sends nothing. */
  const donate = async () => {
    if (!canDonate || lock.current || claiming || tipOpen || cents === null) return;
    // The dollars on screen, once their rate is fresh; else the next tap, on the new figures. From here on no rate is read.
    if (field.settle() === null) return;
    field.hold();
    // Opened in this tap, before any await: a window opened later is blocked.
    const passkey = openPasskeyApproval();
    lock.current = true; setBusy(true); setError(""); setRefused(null);
    let review: CauseV5GiftReview | null = null;
    try {
      const prepared = await actions.prepareGift({ routeId, amountUsd: usdCentsToText(BigInt(cents)), tipUsd: tipDraft?.usd ?? "" });
      if (!prepared.ok) { await refuse(prepared); return; }
      if (prepared.routeId !== routeId || prepared.amountUnits !== amountUnits.toString() || prepared.tipUnits !== tipUnits.toString()
        || prepared.totalUnits !== totalUnits.toString()) {
        void actions.cancelGift(prepared.intentId).catch(() => undefined);
        setError(t("The prepared donation does not match this screen. Nothing was sent."));
        return;
      }
      review = prepared;
    } catch { setError(v("That didn't work, and nothing was sent. Try again in a moment.")); }
    finally { if (!review) { passkey?.close(); lock.current = false; setBusy(false); field.release(); } }
    if (review) await send(review, passkey);
  };

  const endClaim = (name: string | null) => {
    setClaiming(false);
    if (!name) return;
    setHandle(name); setHandleChecked(true);
    window.requestAnimationFrame(() => document.getElementById("cause-v5-anonymous")?.focus({ preventScroll: true }));
  };

  const header = <header className={styles.header}>
    <button type="button" aria-label={t("Back")} onClick={back}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
    <div className={styles.headerText}><h1>{t("Donate")}</h1><p>{title}</p></div>
  </header>;

  if (after) return <>
    <div className={`${styles.screen} ${styles.successScreen}`} data-testid="cause-v5-donate-after" data-one-page="" data-donate="">
      <DonateAfter after={after} title={title} photoUrl={cause.photoUrl} causePath={causePath} organizer={organizer} handle={handle} named={named} asksComment={!!startHash || ownCause} busy={busy}
        onCheck={() => void check(after.state === "checking" ? after.hash : null)} onDone={toCause} onToast={toast.show}
        onAgain={() => { setAfter(null); setReady("ready"); replaceInPlace(donatePath); }}
        onActivity={() => { note.write(sentNote, null); router.push("/activity"); }} />
    </div>
    <CauseToast message={toast.message} open={toast.open} />
  </>;

  // A donate link outlives the cause's state: a paused or closed cause says so here, with the way back.
  if (cause.taking !== "open") return <div className={styles.screen} data-testid="cause-v5-donate-closed">
    {header}
    <section className={source.middle} style={{ padding: "40px 4px" }}>
      <h2>{cause.taking === "closed" ? t("This cause has ended") : t("Donations are paused")}</h2>
      <p>{refusal(cause.taking)}</p>
      <div className={source.middleAction}><button type="button" onClick={toCause} className={`${source.btn} ${source.btnPrimary}`}>{t("View cause")}</button></div>
    </section>
  </div>;

  if (sending) return <div className={`${styles.screen} ${styles.sendingScreen}`} data-testid="cause-v5-donate-sending" data-donate="">
    <div className={styles.sendingTop}><PoweredBy /></div>
    <section className={styles.sendingState} role="status" aria-live="polite" aria-atomic="true">
      <SendingMark />
      <h1>{sending.slow ? t("Still sending to Stellar") : t("Sending {amount} to {title}", { amount: usdShort(Number(usdcUnitsToCents(sending.units, "floor"))), title })}</h1>
      <p>{sending.slow ? t("This is taking longer than usual. Keep this page open and don’t donate again.") : t("Keep this page open.")}</p>
      <SendingDots />
    </section>
  </div>;

  const form = !blocked && !low;
  const money = (value: number) => <MoneyFlow value={usd(value)} animated={!typing} />;
  const infoButton = (key: DonorFeeInfoKey, label: string) => <span className={styles.slot}><button type="button" className={styles.info}
    aria-label={label} aria-haspopup="dialog" onClick={() => setInfo(key)}><RiInformationFill size={18} aria-hidden="true" /></button></span>;
  const withTip = t("incl. {amount} tip", { amount: "\u0000" }).split("\u0000");
  const primary = `${source.btn} ${source.btnPrimary}`;
  return <>
    <div className={`${styles.screen} ${form ? styles.donate : ""}`} data-testid="cause-v5-donate-amount" data-one-page="" data-donate="" data-v5="">
      {header}
      {!form ? <section className={styles.empty} data-testid={blocked ? "cause-v5-usdc-blocked" : "cause-v5-low-balance"}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's empty wallet drawing */}
        <img src="/illustrations/empty-wallet.png" onLoad={noWait} width={128} height={128} alt="" />
        <h2>{blocked ? t("Enable USDC to give to this cause") : available === 0n ? t("Your wallet is empty") : t("Your balance is under $1")}</h2>
        <p>{blocked ? line?.trustline ? balanceText(locale, USDC_BALANCE_MESSAGES.unauthorized) : t("This cause takes Testnet USDC. Enable USDC for your wallet, then come back to donate.")
          : available === 0n ? t("Add money to donate to this cause.") : t("Donations start at $1. Add money to give to this cause.")}</p>
      </section> : <>
        <section className={styles.amountCard}>
          <label htmlFor="cause-donation-amount">{t("Amount · USD").replace("USD", field.code)}</label>
          <AmountTapArea className={styles.amountInput} {...figure.row}><span>{field.symbol}</span><div className={styles.field} data-rolling={typing ? undefined : ""}>
            <input id="cause-donation-amount" data-testid="cause-v5-donation-amount"
              inputMode="decimal" autoComplete="off" placeholder="0" {...figure.field} {...amountGo(canDonate ? toDonateTotal : null)} readOnly={busy}
              aria-invalid={(amount !== "" && (tooSmall || !!gap)) || undefined}
              onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} />
            {!typing && <div className={styles.roll} data-empty={field.text === "" ? "" : undefined} aria-hidden="true"><MoneyFlow value={figure.shown || "0"} point={figure.point} /></div>}
          </div></AmountTapArea>
          <p />
          <TypeInRow typed={field} units={amountUnits || null} typing={typing} disabled={busy} onFlip={() => carry(field.flip())} />
          {amount !== "" && (tooSmall || gap) && <small className={styles.error} role="status" data-shortfall={gap?.reason}>{!tooSmall && gap
            ? usdcShortfallLine(locale, gap, { balanceLine: balance => t("That is more than your Salapi balance of {balance}.", { balance: field.limit(gap.availableUnits, balance) }) })
            : field.minimum(t("Enter $1 or more."))}</small>}
          {!tooSmall && gap && <button type="button" className={styles.v1Link} onClick={addMoney}>{t("Add money")}</button>}
          <div className={styles.presets} data-local={localPresets ? "" : undefined}>{localPresets ? localPresets.map(({ label, text, off }) => <button type="button" key={text}
            aria-pressed={field.text === text} disabled={busy || off} onClick={() => update(text)}>{label}</button>)
            : PRESETS.map(value => <button type="button" key={value} aria-pressed={cents === value}
              disabled={busy || (available !== null && usdCentsToUsdcUnits(BigInt(value)) > available)} onClick={() => update(String(value / 100))}>{usdShort(value)}</button>)}</div>
          <p className={styles.balanceLine} data-local={localBalance ? "" : undefined} data-testid="cause-v5-balance"><RiWallet3Line size={16} aria-hidden="true" />
            <span>{t("Salapi balance")}</span><strong>{line ? <MoneyLine line={MONEY_SLOT} value={localBalance ?? formatUsdcAvailable(line.availableUnits)} checking={rereading} />
              : spending.status === "loading" ? t("Checking your wallet…") : t("Balance unavailable")}</strong>
            {localBalance && line && <span>· <MoneyFlow value={formatUsdcAvailable(line.availableUnits)} checking={rereading} /></span>}</p>
        </section>

        <section className={styles.breakdown} data-testid="cause-v5-donate-fees">
          <div className={styles.row} data-tall={tipSlot ? "" : undefined}>
            <span className={styles.person} aria-hidden="true">{organizerPhoto ? <AccountAvatar name={organizerName.replace(/^@/, "")} photoUrl={organizerPhoto} size={40} alt="" />
              : (cause.organizer ?? organizerName).slice(0, 2).toUpperCase()}</span>
            <span className={styles.rowMain}><span className={styles.rowName}><strong>{organizerName}</strong></span>
              <small>{organizerFeeBps > 0 ? t("Organizer fee") : t("No organizer fee")}</small>
              {tipSlot && <span ref={tipLine} className={styles.tipLine}>
                {tipNote ? <span className={`${styles.tipPill} sl-arrive`} data-note="" data-testid="cause-v5-tip-note">{tipNote}</span>
                  : <button type="button" className={styles.tipPill} data-added={tipDraft ? "" : undefined} data-testid="cause-v5-tip-pill" aria-haspopup="dialog" disabled={busy || !tipOffered}
                  onClick={openTip}>{tipDraft ? <><RiHeartFill size={16} aria-hidden="true" />{t("Extra tip {amount}", { amount: usdShort(tipCents) })}</>
                    : <><RiHeartLine size={16} aria-hidden="true" />{t("Add an extra tip")}</>}</button>}
                {tipDraft && <button type="button" className={styles.tipEdit} aria-haspopup="dialog" disabled={busy} onClick={openTip}>{t("Edit")}</button>}
              </span>}
            </span>
            <strong className={styles.value}>{money(split?.organizerFee ?? 0)}{organizerFeeBps > 0 && shares && <small>{shares.organizer}</small>}</strong>
            {infoButton("organizer", t("What is the organizer fee?"))}
            {tipDraft && cause.organizer && <TipSplitLine t={t} handle={cause.organizer} units={tipUnits} className={styles.tipSplit} />}
          </div>
          <div className={styles.row}>
            <span className={`${styles.rowIcon} ${styles.platformIcon}`} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
              <img src="/salapi-mark-prototype.svg" onLoad={noWait} width={28} height={28} alt="" /></span>
            <span className={styles.rowMain}><strong>Salapi</strong><small>{tipDraft ? t("Platform fee on your donation") : t("Platform fee")}</small></span>
            <strong className={styles.value}>{money(split?.salapi ?? 0)}{shares && <small>{shares.salapi}</small>}</strong>
            {infoButton("platform", t("What is the platform fee?"))}
          </div>
        </section>
        <section className={`${styles.breakdown} ${styles.causeReceives}`}><div className={styles.row}>
          <span className={`${styles.rowIcon} ${styles.receiveIcon}`} aria-hidden="true"><RiHandHeartLine size={22} /></span>
          <span className={styles.rowMain}><strong>{v("Cause receives")}</strong><small>{v("Fees come off at withdrawal.")}</small></span>
          <strong className={styles.value}>{money(split?.campaignReceives ?? 0)}{shares && <small>{shares.cause}</small>}</strong>
          {infoButton("cause", t("What does the cause receive?"))}
        </div></section>
        <div className={styles.showName}>
          <input id="cause-v5-anonymous" type="checkbox" checked={anonymous} disabled={!handle || busy} aria-describedby="cause-v5-anonymous-state"
            onChange={event => { setAnonymous(event.target.checked); carry(field.carried, event.target.checked); }} />
          <span><label htmlFor="cause-v5-anonymous"><strong>{t("Donate anonymously")}</strong></label>
            <small id="cause-v5-anonymous-state" role="status">{handle ? inPopup ? `· ${t("hide my name and photo")}` : t("Hide my name and photo.") : !handleChecked ? t("Checking your username…")
              : <>{t("You appear as Anonymous.")}{" "}<button type="button" className={styles.claimLink} aria-haspopup="dialog" disabled={busy}
                onClick={() => { claimBusy.current = false; setClaiming(true); }}>{t("Claim a username to show it.")}</button></>}</small></span>
        </div>
      </>}
      {spending.status === "unavailable" && <p className={styles.error} role="alert">
        {t("Your balance could not be verified.")} <button type="button" className={styles.v1Link} onClick={spending.refresh}>{t("Try again")}</button></p>}
    </div>

    {frame && createPortal(form ? <Guarded on={!info && !tipOpen && !claiming} step={ready} className={`${source.ctaBar} ${styles.payPanel}`} data-solo="" data-pay="" data-v5="">
      <div id={DONATE_TOTAL} className={styles.payTotal} tabIndex={-1}>
        <span><strong>{t("You pay")}</strong><small>{tipDraft ? <>{withTip[0]}<em>{usdShort(tipCents)}</em>{withTip[1]}</> : t("From Salapi balance")}</small></span>
        <YouPay testId="cause-v5-you-pay" value={money((cents ?? 0) + tipCents)} field={field} cents={(cents ?? 0) + tipCents} typing={typing} />
      </div>
      {/* In the panel, where it is seen: on a phone the panel covers the end of this one-screen page. */}
      {error && <span className={styles.error} role="alert" style={{ margin: 0, padding: "0 10px" }}>{error}</span>}
      {ready === "blocked" ? <button type="button" className={primary} onClick={() => void readPending()}>{t("Try again")}</button>
        : <button type="button" className={primary} data-testid="cause-v5-confirm-donation" disabled={!canDonate} aria-busy={busy || undefined}
        onClick={() => void donate()}>{busy ? t("Preparing…") : t("Donate")}{busy && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}</button>}
    </Guarded> : <div className={source.ctaBar} data-solo="">
      <button type="button" className={primary} onClick={blocked ? () => router.push(ENABLE_USDC_HREF) : addMoney}>
        {blocked ? t("Enable USDC") : t("Add money")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
    </div>, frame)}

    <DonorFeeInfo open={info} onClose={() => setInfo(null)} v5={v} />
    <CauseSheet open={tipOpen} onClose={() => setTipOpen(false)} title={t("Add an extra tip")} closeLabel={t("Close")} bare>
      {cause.organizer && <DonateTipBody t={t} handle={cause.organizer} photoUrl={organizerPhoto} initial={tipDraft?.usd ?? ""} typed={tipTyped || field.unit}
        words={tipWords} onAdd={addTip} onNoTip={() => { setTipChosen(NO_TIP_AMOUNT); setTipOpen(false); }} onClose={() => setTipOpen(false)} />}
    </CauseSheet>
    <CauseSheet open={claiming} onClose={() => { if (!claimBusy.current) endClaim(null); }} title={t("Choose a username")} closeLabel={t("Close")}>
      <UsernameOnboarding sheet={{ onClaimed: name => endClaim(name), onCancel: () => endClaim(null), onBusy: value => { claimBusy.current = value; } }} />
    </CauseSheet>
    <CauseToast message={toast.message} open={toast.open} />
  </>;
}

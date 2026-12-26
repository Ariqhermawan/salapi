"use client";

import { RiStarFill } from "@remixicon/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { CauseV2Activity } from "@/lib/cause-v2-activity";
import { stageFees } from "@/lib/cause-history";
import CausePayoutLink from "./CausePayoutLink";
import { useCauseCopy } from "./useCauseCopy";
import styles from "./CauseSource.module.css";
import WithdrawalFees, { type FeeAmount } from "./WithdrawalFees";

type Proof = { stageIndex: number; note: string; imageUrl: string; transactionHash: string; proofHash: string };
/** Proofs already read this visit, by URL: a verified proof never changes, so coming back to the tab shows it at once. */
const readProofs = new Map<string, Proof>();

/**
 * A cause's Proof of delivery card: each stage's verified proof (note, photo, hash) with its donor ratings, read from
 * the public proof route when it mounts. The cause page's Proof tab and the web Activity's cause panel show the same
 * card; `children` closes it (the cause page's Rate this cause).
 */
export default function CauseProofOfDelivery({ campaign, namespace, activity, className, feeAmount, children }: {
  campaign: Pick<CauseV2Campaign, "id" | "stages" | "config">;
  /** The cause's public API namespace (lib/cause-deployment causeApiNamespace). */
  namespace: string;
  /** The cause's Activity read, for the transaction behind "Funds released". */
  activity?: CauseV2Activity | PromiseLike<CauseV2Activity>;
  className?: string;
  /** A fee's money, when the cause does not hold USDC. */
  feeAmount?: FeeAmount;
  children?: ReactNode;
}) {
  const t = useCauseCopy();
  const [proofs, setProofs] = useState<Record<number, Proof | "unavailable">>(() => Object.fromEntries(campaign.stages.flatMap((_, index) => {
    const known = readProofs.get(`/api/public/${namespace}/${campaign.id}/proof/${index}`);
    return known ? [[index, known]] : [];
  })));
  const stagesWithProof = useMemo(() => campaign.stages.flatMap((stage, index) => stage.proofHash ? [index] : []), [campaign.stages]);
  const ratingTotals = campaign.stages.reduce((sum, stage) => ({ count: sum.count + stage.ratingsCount, total: sum.total + stage.ratingsSum }), { count: 0, total: 0 });
  const ratingAverage = ratingTotals.count ? (ratingTotals.total / ratingTotals.count).toFixed(1) : "";
  const staged = campaign.config.recurring && campaign.stages.length > 1;

  useEffect(() => {
    if (stagesWithProof.length === 0) return;
    let cancelled = false;
    for (const stageIndex of stagesWithProof) {
      const url = `/api/public/${namespace}/${campaign.id}/proof/${stageIndex}`;
      if (readProofs.has(url)) continue;
      void fetch(url, { cache: "no-store" })
        .then(response => response.json()).then((value: unknown) => {
          if (cancelled) return;
          const data = value && typeof value === "object" && (value as Record<string, unknown>).ok === true
            ? (value as Record<string, unknown>).proof as Record<string, unknown> : null;
          const proof = data && typeof data.note === "string" && typeof data.imageUrl === "string"
            && typeof data.transactionHash === "string" && typeof data.proofHash === "string"
            ? { stageIndex, note: data.note, imageUrl: data.imageUrl, transactionHash: data.transactionHash, proofHash: data.proofHash } : null;
          if (proof) readProofs.set(url, proof);
          setProofs(current => ({ ...current, [stageIndex]: proof ?? "unavailable" }));
        }).catch(() => { if (!cancelled) setProofs(current => ({ ...current, [stageIndex]: "unavailable" })); });
    }
    return () => { cancelled = true; };
  }, [campaign.id, namespace, stagesWithProof]);

  return <section className={`${styles.card} ${className ?? ""}`}>
    <div className={styles.pfHeader}>
      <h2 className={styles.cardTitle} style={{ margin: 0 }}>{t("Proof of delivery")}</h2>
      {ratingTotals.count > 0 && <span className={`${styles.pfScore} ${styles.labelSm}`}><RiStarFill size={16} aria-hidden="true" />{ratingAverage}
        <span className={styles.sub}>({ratingTotals.count})</span></span>}
    </div>
    {stagesWithProof.length === 0 ? <p className={`${styles.paraSm} ${styles.sub}`} style={{ marginTop: 8 }}>{staged
      ? t("No proof yet. The organizer sends proof for each stage, starting after the goal is reached or the deadline passes.")
      : t("No proof yet. The organizer sends it after the goal is reached or the deadline passes.")}</p>
      : <ol className={styles.pfLine}>{stagesWithProof.map(index => {
        const stage = campaign.stages[index];
        const proof = proofs[index];
        return <li key={index}>
          <p className={styles.labelSm}>{staged ? t("Stage {n} · Proof uploaded", { n: index + 1 }) : t("Proof uploaded")}</p>
          {proof && typeof proof === "object" ? <>
            <p className={`${styles.paraSm} ${styles.sub}`}>{proof.note}</p>
            <div className={styles.pfPhotos}>
              {/* eslint-disable-next-line @next/next/no-img-element -- proof image verified against its on-chain hash */}
              <img src={proof.imageUrl} alt={t("Proof photo")} loading="lazy" /></div>
            <a className={styles.hash} href={`https://stellar.expert/explorer/testnet/tx/${proof.transactionHash}`} target="_blank" rel="noreferrer">
              {t("Proof hash")} · {proof.proofHash}</a>
          </> : <p className={`${styles.paraSm} ${styles.sub}`}>{proof === "unavailable"
            ? t("The proof is anchored on Stellar and its public image is syncing.") : t("Loading proof…")}</p>}
          <p className={`${styles.paraXs} ${styles.sub}`} style={{ marginTop: 6 }}>{stage.released ? <>{t("Funds released")}<CausePayoutLink activity={activity} action="release" stageIndex={index} /></>
            : stage.approved ? t("Donors approved this proof") : t("{n} of 3 donor ratings", { n: Math.min(stage.ratingsCount, 3) })}</p>
          {stage.released && stage.funded !== "0" && <WithdrawalFees units={stage.funded} fees={stageFees(stage)} amount={feeAmount} />}
        </li>;
      })}</ol>}
    {children}
  </section>;
}

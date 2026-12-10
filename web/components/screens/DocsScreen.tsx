"use client";

// The public reviewer guide (/docs, owner decision 10 Dec 2026, option B), built from the v4.2 account kit: the
// pushed-screen top bar, cards, Learn13 accordions and NavRow rows. Source v4.2 has no Docs screen (it routes /docs to
// /learn); the README sends grant reviewers here, so the page stays. Contract ids show as "CAJB…TLBH" with copy and a
// Stellar Expert link, so a 56-character id never wraps.

import Link from "next/link";
import type { ReactNode } from "react";
import { RiArrowDownSLine, RiArrowRightSLine, RiArrowRightUpLine, RiBookOpenLine, RiFileCopyLine, RiGithubLine, RiReceiptLine, RiShieldCheckLine } from "@remixicon/react";
import { PoweredByStellar } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { isLocalPreview } from "@/lib/local-preview";
import { docsCopy, type DocsContractKey, type DocsCopy, type DocsEvidenceKey, type DocsMilestoneKey } from "@/lib/i18n/docs";
import { useGoBack } from "@/lib/ui/useGoBack";
import { Chip, ScreenHeader, accountKitStyles as kit, useToast } from "./AccountKit";
import learn from "./PrototypeLearnScreen.module.css";
import styles from "./DocsScreen.module.css";

export type DocsContract = [DocsContractKey, string];

const REPO = "https://github.com/Ariqhermawan/salapi";
const TX = "https://stellar.expert/explorer/testnet/tx/";
const RULE_LINKS = ["/causes", "/vault"];

function evidenceLinks(ref: string): [DocsEvidenceKey, string, ReactNode][] {
  return [
    ["payout", `${REPO}/blob/${ref}/docs/evidence/cause-v2-testnet-payout-20261201.md`, <RiReceiptLine key="i" size={20} />],
    ["release", `${TX}2140538af5b88b4a8f5d6b87409af6407d7e0fe9fbbf86ed90c8f11178e7faba`, <RiReceiptLine key="i" size={20} />],
    ["paths", `${REPO}/blob/${ref}/docs/operations/cause-campaign-v2-attestation.md`, <RiShieldCheckLine key="i" size={20} />],
    ["log", `${REPO}/blob/${ref}/docs/operations/deployments.md`, <RiGithubLine key="i" size={20} />],
    ["security", `${REPO}/blob/${ref}/SECURITY.md`, <RiShieldCheckLine key="i" size={20} />],
  ];
}

function milestoneLinks(ref: string): [DocsMilestoneKey, string][] {
  return [
    ["d1Report", `${REPO}/blob/${ref}/docs/instawards/week-1-d1.md`],
    ["d1Pr", `${REPO}/pull/3`],
    ["d1Tx", `${TX}a670f325bce65a8ec093499cad43699269efddcd5d939a9403ca52eafcff7579`],
    ["d2Report", `${REPO}/blob/${ref}/docs/instawards/week-2-d2.md`],
    ["d2Normal", `${TX}f83d24369795458db27a033e921ce84c261840ca29019baaa151dcb1518e50cb`],
    ["d2Timeout", `${TX}1fc95b8cbd2c5a3f54e5b44f0dad88aac55df5af30e5e1c7a0e9fb6ab5a7d0bc`],
    ["d2Fallback", `${TX}89734260b9a5c1bb099ed65f26a0f815059aea5d6b6fb8aa27f3c7c5c9a256b0`],
    ["d3Report", `${REPO}/blob/${ref}/docs/instawards/week-3-d3.md`],
    ["d3Pr", `${REPO}/pull/10`],
    ["d4Report", `${REPO}/blob/${ref}/docs/instawards/week-4-d4.md`],
    ["d4Pr", `${REPO}/pull/11`],
    ["d4Browser", `${REPO}/pull/13`],
    ["d4Payout", `${TX}443a9e58e88d2758c7f74a017505c53a759c80e84692a4503037ed0011497a87`],
    ["d4Causes", "/campaigns?mode=testnet"],
    ["d5Causes", "/campaigns?mode=recurring"],
  ];
}

function ContractRow({ contract: [key, id], copy, onCopy }: { contract: DocsContract; copy: DocsCopy; onCopy: (id: string) => void }) {
  const [name, role] = copy.contracts[key];
  return <div className={styles.contract}>
    <div className={styles.contractCopy}>
      <span className={styles.contractName}>{name}</span>
      <span className={styles.contractRole}>{role}</span>
    </div>
    <code className={styles.contractId} title={id}>{id.slice(0, 4)}…{id.slice(-4)}</code>
    <button type="button" className={styles.icon} onClick={() => onCopy(id)} aria-label={copy.copyLabel(name)}>
      <RiFileCopyLine size={18} aria-hidden="true" />
    </button>
    <a className={styles.icon} href={`https://stellar.expert/explorer/testnet/contract/${id}`} target="_blank" rel="noopener noreferrer" aria-label={copy.openLabel(name)}>
      <RiArrowRightUpLine size={18} aria-hidden="true" />
    </a>
  </div>;
}

export default function DocsScreen({ active, archive, sourceRef }: { active: DocsContract[]; archive: DocsContract[]; sourceRef: string }) {
  const back = useGoBack("/app");
  const { locale } = useT();
  const copy = docsCopy(locale);
  const [toast, showToast] = useToast();
  const copyId = (id: string) => void (navigator.clipboard?.writeText(id) ?? Promise.reject()).then(() => showToast(copy.copied), () => showToast(copy.copyFailed));

  return <div className={kit.screen}>
    <ScreenHeader title={copy.title} onBack={back} backLabel={copy.back} />

    <section className={`${kit.card} ${styles.intro}`}>
      <Chip tone="warning">{copy.chip}</Chip>
      <h2 className={styles.lead}>{copy.lead}</h2>
      <p className={styles.sub}>{copy.intro}</p>
      {isLocalPreview ? <p className={styles.sub}>{copy.preview}</p> : null}
      <div className={styles.quick}>
        <Link href="/learn" className={`${kit.btn} ${kit.btnSmall} ${kit.btnSecondary}`}><RiBookOpenLine size={16} aria-hidden="true" />{copy.howItWorks}</Link>
        <Link href="/transparency" className={`${kit.btn} ${kit.btnSmall} ${kit.btnSecondary}`}>{copy.transparency}</Link>
      </div>
    </section>

    <h2 className={kit.groupLabel}>{copy.rulesLabel}</h2>
    <div className={`${kit.card} ${learn.card}`}>
      {copy.rules.map((rule, index) => <details className={learn.guide} key={rule.title}>
        <summary>{rule.title}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
        {rule.body.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        {"link" in rule && RULE_LINKS[index] ? <Link className={`${kit.link} ${learn.link}`} href={RULE_LINKS[index]}>{rule.link}<RiArrowRightSLine size={18} aria-hidden="true" /></Link> : null}
      </details>)}
    </div>

    <h2 className={kit.groupLabel}>{copy.contractsLabel}</h2>
    <section className={kit.rows} aria-label={copy.inUse}>
      <h3 className={kit.rowsTitle}>{copy.inUse}</h3>
      {active.map(contract => <ContractRow key={contract[0]} contract={contract} copy={copy} onCopy={copyId} />)}
    </section>
    <details className={`${kit.rows} ${styles.fold}`}>
      <summary>{copy.archive(archive.length)}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
      {archive.map(contract => <ContractRow key={contract[0]} contract={contract} copy={copy} onCopy={copyId} />)}
    </details>

    <h2 className={kit.groupLabel}>{copy.evidenceLabel}</h2>
    <div className={kit.rows}>
      {evidenceLinks(sourceRef).map(([key, href, icon]) => <a key={key} className={kit.navRow} href={href} target="_blank" rel="noopener noreferrer">
        <span className={kit.badge} aria-hidden="true">{icon}</span>
        <span className={kit.navCopy}>
          <span className={kit.navTitle}>{copy.evidence[key][0]}</span>
          <span className={kit.navSub}>{copy.evidence[key][1]}</span>
        </span>
        <RiArrowRightUpLine size={20} className={kit.navChev} aria-hidden="true" />
      </a>)}
    </div>
    <details className={`${kit.rows} ${styles.fold}`}>
      <summary>{copy.milestones}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
      {milestoneLinks(sourceRef).map(([key, href]) => href.startsWith("/")
        ? <Link key={key} className={styles.linkRow} href={href}>{copy.milestone[key]}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>
        : <a key={key} className={styles.linkRow} href={href} target="_blank" rel="noopener noreferrer">{copy.milestone[key]}<RiArrowRightUpLine size={18} aria-hidden="true" /></a>)}
      <p className={styles.note}>{copy.milestonesNote}</p>
    </details>

    <h2 className={kit.groupLabel}>{copy.limitsLabel}</h2>
    <ul className={`${kit.rows} ${styles.limits}`}>
      {copy.limits.map(line => <li key={line}>{line}</li>)}
    </ul>

    <div className={learn.legal}>
      <Link href="/privacy">{copy.privacy}</Link>
      <Link href="/terms">{copy.terms}</Link>
      <a href={REPO} target="_blank" rel="noopener noreferrer">{copy.github}</a>
    </div>
    <div className={learn.powered}><PoweredByStellar /></div>
    {toast}
  </div>;
}

"use client";

// The public reviewer guide (/docs, owner decision 10 Dec 2026, option B), built from the v4.2 account kit: the
// pushed-screen top bar, cards, Learn13 accordions and NavRow rows. Source v4.2 has no Docs screen (it routes /docs to
// /learn); the README sends grant reviewers here, so the page stays. Contract ids show as "CAJB…TLBH" with copy and a
// Stellar Expert link, so a 56-character id never wraps.

import { longTitle } from "@/lib/ui/web-title";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { RiArrowDownSLine, RiArrowLeftSLine, RiArrowRightSLine, RiArrowRightUpLine, RiBookOpenLine, RiCheckLine, RiCodeSSlashLine, RiFileCopyLine, RiGithubLine,
  RiInformationLine, RiReceiptLine, RiScales3Line, RiShieldCheckLine } from "@remixicon/react";
import { useWebView } from "@/components/WebView";
import { PoweredByStellar } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { isLocalPreview } from "@/lib/local-preview";
import { docsCopy, type DocsContractKey, type DocsCopy, type DocsEvidenceKey, type DocsMilestoneKey } from "@/lib/i18n/docs";
import { useGoBack } from "@/lib/ui/useGoBack";
import { VAULT_HIDDEN } from "@/lib/vault-key";
import { Chip, ScreenHeader, accountKitStyles as kit, useToast } from "./AccountKit";
import learn from "./PrototypeLearnScreen.module.css";
import styles from "./DocsScreen.module.css";

export type DocsContract = [DocsContractKey, string];

const REPO = "https://github.com/Ariqhermawan/salapi";
const TX = "https://stellar.expert/explorer/testnet/tx/";
/** No link where the Disaster Vault is hidden (lib/vault-key.ts). */
const RULE_LINKS = ["/causes", ...VAULT_HIDDEN ? [] : ["/vault"]];

function evidenceLinks(ref: string): [DocsEvidenceKey, string, ReactNode][] {
  return [
    // The first cause paid out on the contract new causes use (/cause/v4-1): its amounts were read from Horizon, 22 Dec 2026.
    ["release", `${TX}3b5f8b541b0996d7a0d47141d58059d366b47fd11c3d24c78a36842aaaf30546`, <RiReceiptLine key="i" size={20} />],
    ["fee", `${TX}37cd650fa389b96f21665e3cf5031e711da1a4546183c415b0243fe3008952ba`, <RiReceiptLine key="i" size={20} />],
    ["paths", `${REPO}/blob/${ref}/docs/operations/cause-campaign-v2-attestation.md`, <RiShieldCheckLine key="i" size={20} />],
    ["log", `${REPO}/blob/${ref}/docs/operations/deployments.md`, <RiGithubLine key="i" size={20} />],
    ["security", `${REPO}/blob/${ref}/SECURITY.md`, <RiShieldCheckLine key="i" size={20} />],
    ["payout", `${REPO}/blob/${ref}/docs/evidence/cause-v2-testnet-payout-20261201.md`, <RiReceiptLine key="i" size={20} />],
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

function MilestoneFold({ copy, sourceRef }: { copy: DocsCopy; sourceRef: string }) {
  return <details className={`${kit.rows} ${styles.fold}`}>
    <summary>{copy.milestones}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
    {milestoneLinks(sourceRef).map(([key, href]) => href.startsWith("/")
      ? <Link key={key} className={styles.linkRow} href={href}>{copy.milestone[key]}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>
      : <a key={key} className={styles.linkRow} href={href} target="_blank" rel="noopener noreferrer">{copy.milestone[key]}<RiArrowRightUpLine size={18} aria-hidden="true" /></a>)}
    <p className={styles.note}>{copy.milestonesNote}</p>
  </details>;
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
  const copy = docsCopy(locale, active.some(([key]) => key === "causesV5"));
  const [toast, showToast] = useToast();
  const copyId = (id: string) => void (navigator.clipboard?.writeText(id) ?? Promise.reject()).then(() => showToast(copy.copied), () => showToast(copy.copyFailed));

  const web = useWebView();

  const phone = <div className={kit.screen}>
    <ScreenHeader title={copy.title} onBack={back} backLabel={copy.back} />

    <section className={`${kit.card} ${styles.intro}`}>
      <Chip tone="warning">{copy.chip}</Chip>
      <h2 className={styles.lead}>{copy.lead}</h2>
      <p className={styles.sub}>{copy.intro}</p>
      {isLocalPreview ? <p className={styles.sub}>{copy.preview}</p> : null}
      <div className={styles.quick}>
        <Link href="/learn" className={`${kit.btn} ${kit.btnSmall} ${kit.btnSecondary}`}><RiBookOpenLine size={16} aria-hidden="true" />{copy.howItWorks}</Link>
        {VAULT_HIDDEN ? null : <Link href="/transparency" className={`${kit.btn} ${kit.btnSmall} ${kit.btnSecondary}`}>{copy.transparency}</Link>}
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
    <MilestoneFold copy={copy} sourceRef={sourceRef} />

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
  // The web version on a computer (owner, 20 Dec 2026: Docs opened as the 480 px column): the Donate page's shape, the phone
  // screen kept underneath out of sight (globals.css [data-web-docs] ~ *), as Causes and the Vault do.
  return web ? <><WebDocs copy={copy} active={active} archive={archive} sourceRef={sourceRef} onBack={back} />{phone}</> : phone;
}

const SECTIONS = ["rules", "contracts", "evidence", "limits"] as const;
type Section = typeof SECTIONS[number];
const SECTION_ICONS: Record<Section, ReactNode> = {
  rules: <RiScales3Line size={20} />, contracts: <RiCodeSSlashLine size={20} />, evidence: <RiReceiptLine size={20} />, limits: <RiInformationLine size={20} />,
};

/** Docs across a computer's window: a title row like every web page, the sections in a sticky rail on the left (as Donate's
 *  Browse), and on the right the rules open side by side and the contracts as a table with their full ids. */
function WebDocs({ copy, active, archive, sourceRef, onBack }: { copy: DocsCopy; active: DocsContract[]; archive: DocsContract[]; sourceRef: string; onBack: () => void }) {
  const [current, setCurrent] = useState<Section>("rules");
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(null);
  const labels: Record<Section, string> = { rules: copy.rulesLabel, contracts: copy.contractsLabel, evidence: copy.evidenceLabel, limits: copy.limitsLabel };

  const page = useRef<HTMLDivElement>(null);
  const held = useRef(0);
  // The rail marks the last section whose title has passed the top third of the window, and Limits once the page is
  // at its end (it can never reach the top). A tap holds its own section while the smooth scroll runs.
  useEffect(() => {
    const scroller = page.current?.closest(".sl-main") ?? document.scrollingElement;
    const pick = () => {
      if (Date.now() < held.current || !scroller) return;
      const line = window.innerHeight / 3;
      let at: Section = SECTIONS[0];
      SECTIONS.forEach(section => { const node = document.getElementById(`docs-${section}`); if (node && node.getBoundingClientRect().top <= line) at = section; });
      if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) at = SECTIONS[SECTIONS.length - 1];
      setCurrent(at);
    };
    document.addEventListener("scroll", pick, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", pick, { capture: true });
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyId = (id: string) => void (navigator.clipboard?.writeText(id) ?? Promise.reject()).then(() => setCopied({ id, ok: true }), () => setCopied({ id, ok: false }));
  // The app scrolls in .sl-main, so the tap scrolls it itself (scrollIntoView moved only the window in headless Chromium).
  const go = (section: Section) => {
    held.current = Date.now() + 900;
    setCurrent(section);
    const node = document.getElementById(`docs-${section}`), scroller = page.current?.closest(".sl-main");
    if (!node) return;
    if (!scroller) return node.scrollIntoView({ behavior: "smooth", block: "start" });
    scroller.scrollTo({ top: scroller.scrollTop + node.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24, behavior: "smooth" });
  };
  const table = (rows: DocsContract[]) => <table className={styles.webTable}><tbody>{rows.map(([key, id]) => {
    const [name, role] = copy.contracts[key];
    const done = copied?.id === id && copied.ok;
    return <tr key={key}>
      <th scope="row"><span className={styles.contractName}>{name}</span><span className={styles.contractRole}>{role}</span></th>
      <td><code className={styles.webId}>{id}</code></td>
      <td className={styles.webActions}>
        <button type="button" className={styles.icon} onClick={() => copyId(id)} aria-label={copy.copyLabel(name)} data-done={done ? "" : undefined}>
          {done ? <RiCheckLine size={18} aria-hidden="true" /> : <RiFileCopyLine size={18} aria-hidden="true" />}
        </button>
        <a className={styles.icon} href={`https://stellar.expert/explorer/testnet/contract/${id}`} target="_blank" rel="noopener noreferrer" aria-label={copy.openLabel(name)}>
          <RiArrowRightUpLine size={18} aria-hidden="true" />
        </a>
      </td>
    </tr>;
  })}</tbody></table>;

  return <div ref={page} className={styles.webPage} data-web-only data-web-wide data-web-docs>
    <header className={styles.webHead}>
      <button type="button" className={styles.webBack} aria-label={copy.back} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1 data-long={longTitle(copy.title)}>{copy.title}</h1>
      <Chip tone="warning">{copy.chip}</Chip>
    </header>
    <div className={styles.webColumns}>
      <nav className={styles.webRail} aria-label={copy.onThisPage}>
        <p>{copy.onThisPage}</p>
        <ol>{SECTIONS.map(section => <li key={section}>
          <button type="button" aria-current={current === section ? "true" : undefined} onClick={() => go(section)}>
            <span aria-hidden="true">{SECTION_ICONS[section]}</span>{labels[section]}
          </button>
        </li>)}</ol>
      </nav>
      <div className={styles.webMain}>
        <section className={styles.webIntro}>
          <h2>{copy.lead}</h2>
          <p>{copy.intro}</p>
          {isLocalPreview ? <p>{copy.preview}</p> : null}
          <div className={styles.quick}>
            <Link href="/learn" className={`${kit.btn} ${kit.btnSmall} ${kit.btnSecondary}`}><RiBookOpenLine size={16} aria-hidden="true" />{copy.howItWorks}</Link>
            {VAULT_HIDDEN ? null : <Link href="/transparency" className={`${kit.btn} ${kit.btnSmall} ${kit.btnSecondary}`}>{copy.transparency}</Link>}
          </div>
        </section>

        <section id="docs-rules" className={styles.webSection}>
          <h2>{copy.rulesLabel}</h2>
          <div className={styles.webRules}>{copy.rules.map((rule, index) => <article key={rule.title} className={styles.webCard}>
            <h3>{rule.title}</h3>
            {rule.body.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            {"link" in rule && RULE_LINKS[index] ? <Link className={`${kit.link} ${learn.link}`} href={RULE_LINKS[index]}>{rule.link}<RiArrowRightSLine size={18} aria-hidden="true" /></Link> : null}
          </article>)}</div>
        </section>

        <section id="docs-contracts" className={styles.webSection}>
          <h2>{copy.contractsLabel}</h2>
          <div className={styles.webCard}><h3>{copy.inUse}</h3>{table(active)}</div>
          <details className={`${styles.webCard} ${styles.fold}`}>
            <summary>{copy.archive(archive.length)}<RiArrowDownSLine size={20} aria-hidden="true" /></summary>
            {table(archive)}
          </details>
          <p className="sr-only" aria-live="polite">{copied ? copied.ok ? copy.copied : copy.copyFailed : ""}</p>
        </section>

        <section id="docs-evidence" className={styles.webSection}>
          <h2>{copy.evidenceLabel}</h2>
          <div className={styles.webEvidence}>{evidenceLinks(sourceRef).map(([key, href, icon]) => <a key={key} className={`${kit.navRow} ${styles.webCard}`} href={href} target="_blank" rel="noopener noreferrer">
            <span className={kit.badge} aria-hidden="true">{icon}</span>
            <span className={kit.navCopy}>
              <span className={kit.navTitle}>{copy.evidence[key][0]}</span>
              <span className={kit.navSub}>{copy.evidence[key][1]}</span>
            </span>
            <RiArrowRightUpLine size={20} className={kit.navChev} aria-hidden="true" />
          </a>)}</div>
          <MilestoneFold copy={copy} sourceRef={sourceRef} />
        </section>

        <section id="docs-limits" className={styles.webSection}>
          <h2>{copy.limitsLabel}</h2>
          <ul className={`${styles.webCard} ${styles.limits}`}>{copy.limits.map(line => <li key={line}>{line}</li>)}</ul>
        </section>

        <footer className={styles.webFoot}>
          <div className={learn.legal}>
            <Link href="/privacy">{copy.privacy}</Link>
            <Link href="/terms">{copy.terms}</Link>
            <a href={REPO} target="_blank" rel="noopener noreferrer">{copy.github}</a>
          </div>
          <PoweredByStellar />
        </footer>
      </div>
    </div>
  </div>;
}

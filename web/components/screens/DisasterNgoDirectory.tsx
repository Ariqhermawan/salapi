"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, UsersThree } from "@phosphor-icons/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import {
  DISASTER_NGO_CATEGORIES,
  disasterNgoCategoryFromLink,
  type DisasterNgoCategoryId,
} from "@/lib/disaster-ngos";
import styles from "./VaultsRevamp.module.css";

type VerifiedNgo = { id: string; name: string; place: string; category: DisasterNgoCategoryId };

export default function DisasterNgoDirectory() {
  const { locale } = useT();
  const copy = disasterVaultCopy(locale);
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const section = useRef<HTMLElement>(null);
  const rawCategory = params.get("cat");
  const scrolledToLinkedCategory = useRef(false);
  // shortcut: no verified NGO registry is connected; use registry-backed entries when one exists.
  const verifiedNgos: VerifiedNgo[] = [];
  // Source ngoCategoriesInUse: a category with no NGO has no chip, so the list
  // can never be filtered down to nothing, and a link to an unused category
  // falls back to all of them.
  const categoriesInUse = DISASTER_NGO_CATEGORIES.filter(item => verifiedNgos.some(ngo => ngo.category === item.id));
  const linked = disasterNgoCategoryFromLink(rawCategory);
  const category = categoriesInUse.some(item => item.id === linked) ? linked : null;
  const ngos = category ? verifiedNgos.filter((ngo) => ngo.category === category) : verifiedNgos;

  useEffect(() => {
    if (rawCategory === null || scrolledToLinkedCategory.current) return;
    const main = document.getElementById("app-content");
    const reveal = () => section.current?.scrollIntoView({ block: "start" });
    // The app's own scroll reset for a new screen can land after this effect
    // (it waits for hydration), and would take the section back off screen.
    // For a few seconds, until the person touches the page, a reset to the top
    // brings the linked section back into view.
    let touched = false;
    const touch = () => { touched = true; };
    const onScroll = () => { if (!touched && main && main.scrollTop === 0) reveal(); };
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    events.forEach(name => main?.addEventListener(name, touch, { passive: true }));
    main?.addEventListener("scroll", onScroll, { passive: true });
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        reveal();
        scrolledToLinkedCategory.current = true;
      });
    });
    const release = () => {
      events.forEach(name => main?.removeEventListener(name, touch));
      main?.removeEventListener("scroll", onScroll);
    };
    const timer = window.setTimeout(release, 5000);
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      window.clearTimeout(timer);
      release();
    };
  }, [rawCategory]); // A category URL is a deep link to this section.

  function selectCategory(nextCategory: DisasterNgoCategoryId | null) {
    const next = new URLSearchParams(params.toString());
    next.set("tab", "progress"); // Row H: the directory lives on Progress.
    if (nextCategory) next.set("cat", nextCategory);
    else next.delete("cat");
    const query = next.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false });
  }

  return (
    <section ref={section} className={styles.vaultNgoDirectory} aria-label={copy("All NGOs")}>
      <header>
        <span className={styles.vaultNgoMark} aria-hidden="true"><UsersThree size={19} /></span>
        <span className={styles.vaultNgoTitle}>
          <strong>{copy("All NGOs")}</strong>
          <small>{copy("Who the vault pays out through")}</small>
        </span>
        <span className={styles.vaultNgoCount}>{category ? `${ngos.length} of ${verifiedNgos.length}` : verifiedNgos.length}</span>
      </header>

      <div className={styles.vaultNgoCategories} role="group" aria-label={copy("NGO category")}>
        <button type="button" aria-pressed={category === null} onClick={() => selectCategory(null)}>{copy("All")}</button>
        {categoriesInUse.map((item) => (
          <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => selectCategory(item.id)}>
            <Image src={item.art} alt="" width={20} height={20} />
            {copy(item.name)}
          </button>
        ))}
      </div>

      <div className={styles.vaultNgoList}>
        {ngos.length === 0
          ? <div role="status" className={styles.vaultNgoEmpty}>
            <p>{copy("No official registry entry is linked to an organization-held Testnet wallet in Salapi yet. Wallet acceptance alone does not verify an NGO or aid delivery.")}</p>
            <p>{copy("Check current Philippine SWDA listings and donation eligibility in the Department of Social Welfare and Development’s Kaagapay portal.")}</p>
            <a className={styles.vaultNgoSource} href="https://kaagapay.dswd.gov.ph/#beneficiaries" target="_blank" rel="noopener noreferrer">
              {copy("Check the DSWD Kaagapay directory")} <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
          : ngos.map((ngo) => {
            const ngoCategory = DISASTER_NGO_CATEGORIES.find((item) => item.id === ngo.category)!;
            return (
              <Link key={ngo.id} href={`/ngo/${ngo.id}`} className={styles.vaultNgoRow}>
                <span className={styles.vaultNgoIcon} aria-hidden="true"><Image src={ngoCategory.art} alt="" width={34} height={34} /></span>
                <span className={styles.vaultNgoCopy}>
                  <strong>{ngo.name}</strong>
                  <small>{copy(ngoCategory.name)} · {ngo.place}</small>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            );
          })}
      </div>
    </section>
  );
}

import type { CSSProperties } from "react";
import styles from "@/components/screens/VaultsRevamp.module.css";

const VAULT_NOTES = [45, 50, 42, 52, 47, 40, 49, 44, 53, 46, 41, 51, 43, 48, 52, 45];

/**
 * The vault's piggy bank as the Vault tab draws it (source Vault44): a funded vault floats, notes fall into it and its
 * coins catch the light; an empty one floats with a glass shimmer. Motion is CSS only and stops under reduced motion
 * (VaultsRevamp.module.css). The Vault tab and a contribution's receipt (board J1, owner pick 13 Dec 2026) draw this one.
 */
export default function VaultPiggyScene({ funded, className = "" }: { funded: boolean; className?: string }) {
  const poster = funded ? "/illustrations/disaster-vault-funded.webp" : "/illustrations/disaster-vault-empty.webp";
  return <div className={styles.vaultScene + className} aria-hidden="true">
    <svg width="0" height="0" className={styles.vaultOptics} aria-hidden="true">
      <filter id="disaster-vault-rim" colorInterpolationFilters="sRGB">
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -3 0 3 0 0" result="cool" />
        <feFlood style={{ floodColor: "var(--sl-primary, #3155dc)" }} />
        <feComposite in2="cool" operator="in" />
        <feComposite in2="SourceGraphic" operator="atop" />
      </filter>
    </svg>
    {funded && (
      <div className={styles.vaultNotes}>
        {VAULT_NOTES.map((left, index) => (
          <span key={index} className={styles.vaultBanknote} style={{
            left: `${left}%`,
            "--delay": `${-index * 210}ms`,
            "--drift": `${(left - 46) * 13}%`,
            "--tilt": `${(index % 5 - 2) * 8}deg`,
          } as CSSProperties} />
        ))}
      </div>
    )}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className={styles.vaultArt} src={poster} alt="" width={720} height={480} />
    {!funded && <><div className={styles.vaultGlassShimmer} /><div className={styles.vaultTwinkles}><i /><i /><i /></div></>}
    {funded && <><div className={styles.vaultCashHighlights} style={{ backgroundImage: `url("${poster}")` }} /><div className={styles.vaultTwinkles}><i /><i /><i /></div></>}
  </div>;
}

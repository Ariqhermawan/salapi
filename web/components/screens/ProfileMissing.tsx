"use client";

// v4.2 source Organizer30 / Ngo "not found": the screen's header with Back, the `missing` illustration, a title,
// one line and the way forward, in place of the bare 404.

import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { useGoBack } from "@/lib/ui/useGoBack";
import { VAULT_HIDDEN } from "@/lib/vault-key";
import { CauseScreenHeader } from "./CauseOrganizerParts";
import styles from "./ProfileMissing.module.css";

export default function ProfileMissing({ kind }: { kind: "organizer" | "ngo" }) {
  const router = useRouter();
  const { locale } = useT();
  const c = organizerProfileCopy(locale);
  const toCauses = kind === "organizer" || VAULT_HIDDEN;
  const back = useGoBack(toCauses ? "/causes" : "/vault?tab=activity");
  return <div className={styles.screen} data-web-wide="" data-web-missing="">
    <CauseScreenHeader title={kind === "organizer" ? c("Organizer") : c("NGO")} onBack={back} backLabel={c("Back")} />
    <section className={styles.empty}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={styles.art} aria-hidden="true"><img src="/illustrations/empty-missing.png" alt="" /></span>
      <h2>{kind === "organizer" ? c("Organizer not found") : c("NGO not found")}</h2>
      <p>{c("This link may be old.")}</p>
      <button type="button" onClick={() => router.replace(toCauses ? "/causes" : "/vault")}>
        {toCauses ? c("Browse causes") : c("Open the vault")}
      </button>
    </section>
  </div>;
}

"use client";

import { longTitle } from "@/lib/ui/web-title";
import Link from "next/link";
import type { ReactNode } from "react";
import { RiArrowLeftSLine, RiCheckLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { DELETE_ACCOUNT_EMAIL } from "@/lib/i18n/account-delete";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { campaignDiscoveryCopy } from "@/lib/i18n/revamp-campaign-discovery";
import { REFERRAL_HIDDEN } from "@/lib/referral";
import type { Theme } from "@/lib/ui/theme";
import styles from "./WebSettings.module.css";

export { styles as webSettingsStyles };

export type WebSettingsPage = "username" | "account" | "limits" | "delete" | "invite" | "saved" | "language" | "currency" | "appearance"
  | "notifications" | "security" | "help" | "support" | "privacy" | "terms";
type Item = [page: WebSettingsPage, label: string, href: string, doodle?: string];

/** The settings as the Settings drawer groups and names them (components/screens/SettingsScreen.tsx, view "settings"),
 *  each opening its own page. The drawer's Salapi app rows (Install, feedback, updates) stay on the phone list. Without a
 *  doodle: Limits, which belongs to Account details, and Delete account, last here as on the phone. */
function useGroups(): [string, Item[]][] {
  const { t, locale } = useT();
  const c = accountCopy(locale);
  const p = accountParityCopy(locale);
  return [
    [p.account, [["username", t("settings.username"), "/username", "username"], ["account", c.accountDetails, "/settings/account", "account-details"], ["limits", p.limits, "/you/tiers"],
      ...(REFERRAL_HIDDEN ? [] : [["invite", c.inviteFriends, "/you/invite", "invite-friends"] satisfies Item]),
      ["saved", campaignDiscoveryCopy(locale)("Saved causes"), "/saved", "saved-causes"]]],
    [t("settings.preferences"), [["language", t("settings.language"), "/settings/language", "language"], ["currency", p.currency, "/settings/currency", "currency"],
      ["appearance", c.appearance, "/settings/appearance", "appearance"], ["notifications", t("settings.notifications"), "/notifications", "notifications"],
      ["security", t("settings.security"), "/settings/security", "security"]]],
    [c.helpLegal, [["help", c.helpCenter, "/learn", "help-center"], ["support", c.contactSupport, `mailto:${DELETE_ACCOUNT_EMAIL}`, "send-feedback"],
      ["privacy", c.privacy, "/privacy", "privacy"], ["terms", c.terms, "/terms", "terms"], ["delete", c.deleteAccount, "/delete-account"]]],
  ];
}

/**
 * A settings page in the web version on a computer (owner, 20 Dec 2026: the settings pages opened as the 480 px phone
 * column, "keliatan tidak professional"): Donate's shape, as Docs has it, with a title row, every setting in a sticky rail
 * on the left (the current one lit) and the page's own title and content on the right. The page draws it before its
 * phone screen, which stays mounted out of sight (globals.css [data-web-settings] ~ *); CSS shows it only on a computer.
 */
export default function WebSettings({ current, onBack, children }: { current: WebSettingsPage; onBack: () => void; children: ReactNode }) {
  const { locale } = useT();
  const c = accountCopy(locale);
  const groups = useGroups();
  const title = groups.flatMap(([, items]) => items).find(([page]) => page === current)?.[1];
  return <div className={styles.page} data-web-only data-web-wide data-web-settings>
    <header className={styles.head}>
      <button type="button" className={styles.back} aria-label={c.back} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1 data-long={longTitle(c.settings)}>{c.settings}</h1>
    </header>
    <div className={styles.columns}>
      <nav className={styles.rail} aria-label={c.settings}>
        {groups.map(([label, items]) => <section key={label}>
          <h2>{label}</h2>
          <ul>{items.map(([page, name, href, doodle]) => <li key={page}>
            <Link href={href} aria-current={page === current ? "page" : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element -- the drawer's own 96 px doodle, drawn at 28 */}
              {doodle ? <img src={`/you-doodles/${doodle}.png`} alt="" width={28} height={28} /> : <span />}{name}
            </Link>
          </li>)}</ul>
        </section>)}
      </nav>
      <div className={styles.pane}>
        <h2 className={styles.paneTitle}>{title}</h2>
        {children}
      </div>
    </div>
  </div>;
}

export type WebOption = { key: string; title: ReactNode; sub?: ReactNode; mark?: ReactNode; preview?: ReactNode; active: boolean; onPick: () => void };

/** A picker as cards (Currency, Language: two across; Appearance: three with a preview), the phone rows' radio group. */
export function WebOptions({ label, options, looks = false }: { label: string; options: WebOption[]; looks?: boolean }) {
  return <div className={looks ? `${styles.options} ${styles.looks}` : styles.options} role="radiogroup" aria-label={label}>
    {options.map(option => <button key={option.key} type="button" role="radio" aria-checked={option.active} className={styles.option} onClick={option.onPick}>
      {option.preview}
      <span className={styles.optionLine}>
        {option.mark ? <span className={styles.mark} aria-hidden="true">{option.mark}</span> : null}
        <span className={styles.optionCopy}>
          <span className={styles.optionTitle}>{option.title}</span>
          {option.sub ? <span className={styles.optionSub}>{option.sub}</span> : null}
        </span>
        <span className={styles.radio} aria-hidden="true">{option.active ? <RiCheckLine size={16} /> : null}</span>
      </span>
    </button>)}
  </div>;
}

/** A small drawing of the app in a look, in that look's own tokens (globals.css scopes them to any [data-theme]). */
function Mini({ theme }: { theme: Theme }) {
  return <span className={styles.mini} data-theme={theme}>
    <span className={styles.miniBar}><i /><b /></span>
    <span className={styles.miniCard}><b /><b /></span>
    <span className={styles.miniRow}><i /><b /></span>
    <span className={styles.miniRow}><i /><b /></span>
  </span>;
}

/** Device draws Light and Dark side by side, as it follows the device's own setting. */
export function ThemePreview({ look }: { look: "device" | Theme }) {
  return <span className={styles.preview} data-look={look} aria-hidden="true">
    {look === "dark" ? <Mini theme="dark" /> : <Mini theme="light" />}
    {look === "device" ? <Mini theme="dark" /> : null}
  </span>;
}

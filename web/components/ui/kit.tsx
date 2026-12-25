"use client";

// Salapi design-system primitives, faithful port of salapi/primitives.jsx
// + tokens.jsx marks. Additive (does not touch components/ui/index.tsx).
// New screens compose THESE to match the Claude Design pixel language.

import type { CSSProperties, ReactNode } from "react";
import { T } from "@/lib/ui/tokens";
import { Ico } from "@/components/ui/icons";
import { useT } from "@/components/I18nProvider";
import { formatParts, formatUsdc } from "@/lib/ui/currency";
import {
  SalapiLockup,
  PoweredByStellarV2,
} from "@/components/ui/brand";

export { T, Ico };
export {
  SalapiMark,
  SalapiMarkAlt,
  SalapiLockup,
  MakerLockup,
  StellarMark,
  PoweredByStellarV2,
  TestnetPillV2,
  TestnetStrip,
  GRAD,
} from "@/components/ui/brand";

// Brand wordmark, now the real mark + "Salapi." lockup (V4). Signature kept
// so every existing call site rolls forward unchanged.
export function Wordmark({ size = 22, c = T.ink, dot = T.action }: { size?: number; c?: string; dot?: string }) {
  return <SalapiLockup size={size} c={c} dot={dot} />;
}

// "Powered by Stellar", now uses the real Stellar kinship mark, not a sparkle.
export function PoweredByStellar({ c = T.slate, size = 11 }: { c?: string; size?: number }) {
  return <PoweredByStellarV2 c={c} size={size} />;
}

export function IconButton({ children, onClick, size = 40, ariaLabel }: { children: ReactNode; onClick?: () => void; size?: number; ariaLabel?: string }) {
  // ariaLabel falls back to "button" so the Lighthouse button-name audit
  // never fails on an icon-only button; screens should pass a more
  // descriptive label (back / activity / settings / etc) when available.
  // `sl-btn`: the press scale (source `.icon-btn:active { scale: .96 }`, 150 ms); the inline style sets no transition.
  return (
      <button className="sl-btn" onClick={onClick} aria-label={ariaLabel ?? "button"} style={{ width: size, height: size, borderRadius: size / 2, border: "1px solid var(--sl-glass-hair)", background: "var(--sl-glass-fill)", color: T.ink, boxShadow: "inset 0 1px 0 var(--sl-glass-rim), 0 1px 2px rgba(14,18,27,.06), 0 4px 12px -4px rgba(14,18,27,.12)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
      {children}
    </button>
  );
}

export function AppBar({ title, leading, trailing, sub, large = false }: { title?: ReactNode; leading?: ReactNode; trailing?: ReactNode; sub?: ReactNode; large?: boolean }) {
  return (
    <header className="sl-appbar" style={{ padding: large ? "20px 20px 8px" : "12px 16px", display: "flex", flexDirection: "column", gap: large ? 8 : 0 }}>
      <div className="sl-appbar-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 36 }}>
        <div className="sl-appbar-leading" style={{ display: "flex", alignItems: "center", gap: 8 }}>{leading}</div>
        {!large && <div className="sl-appbar-title" style={{ fontSize: 15, fontWeight: 600, letterSpacing: "-0.01em" }}>{title}</div>}
        <div className="sl-appbar-trailing" style={{ display: "flex", alignItems: "center", gap: 8 }}>{trailing}</div>
      </div>
      {large && (
        <div style={{ padding: "4px 4px 12px" }}>
          <h1 style={{ fontSize: 32, fontWeight: 750, letterSpacing: "-0.035em", lineHeight: 1.08, margin: 0 }}>{title}</h1>
          {sub && <div style={{ marginTop: 8, fontSize: 14, lineHeight: 1.5, color: T.slate }}>{sub}</div>}
        </div>
      )}
    </header>
  );
}

type BtnKind = "primary" | "secondary" | "ghost" | "success" | "danger" | "quiet";
export function Btn({ children, type = "button", kind = "primary", size = "lg", full = true, leading, trailing, style = {}, onClick, disabled, loading, className }: { children: ReactNode; type?: "button" | "submit" | "reset"; kind?: BtnKind; size?: "lg" | "md" | "sm"; full?: boolean; leading?: ReactNode; trailing?: ReactNode; style?: CSSProperties; onClick?: () => void; disabled?: boolean; loading?: boolean; className?: string }) {
  const h = size === "lg" ? 52 : size === "md" ? 44 : 36;
  const fs = size === "lg" ? 16 : size === "md" ? 15 : 14;
  const kinds: Record<BtnKind, CSSProperties> = {
    primary: { background: "linear-gradient(180deg, var(--sl-grad-top), var(--sl-grad-bottom))", color: "#fff", boxShadow: "0 6px 14px -4px rgba(37,71,208,.5)" },
    secondary: { background: T.surface, color: T.ink, boxShadow: "inset 0 0 0 1px " + T.hairline },
    ghost: { background: "transparent", color: T.ink },
    success: { background: T.moneyIn, color: "#fff" },
    danger: { background: T.danger, color: "var(--sl-on-danger)" },
    quiet: { background: T.actionTint, color: T.actionInk },
  };
  return (
    <button type={type} className={["sl-btn", className].filter(Boolean).join(" ")} aria-busy={loading || undefined} onClick={onClick} disabled={disabled || loading} style={{ minHeight: h, padding: "10px 18px", borderRadius: T.rCtrl, border: "none", fontFamily: T.fontSans, fontWeight: 650, fontSize: fs, letterSpacing: "-0.005em", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, width: full ? "100%" : "auto", cursor: disabled || loading ? "not-allowed" : "pointer", transition: "scale 150ms ease-out, background .18s, box-shadow .18s", opacity: disabled ? 0.45 : 1, ...kinds[kind], ...style }}>
      {loading && <span className="sl-spin" style={{ width: 14, height: 14, borderRadius: 99, border: "2px solid currentColor", borderTopColor: "transparent" }} />}
      {!loading && leading}
      <span>{children}</span>
      {!loading && trailing}
    </button>
  );
}

export function Card({ children, p = 20, style = {}, onClick, hairline = true, elevation = false, className }: { children: ReactNode; p?: number; style?: CSSProperties; onClick?: () => void; hairline?: boolean; elevation?: boolean; className?: string }) {
  return (
    <div className={["sl-card", className].filter(Boolean).join(" ")} onClick={onClick} role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } } : undefined} style={{ background: T.surface, borderRadius: T.rCard, padding: p, boxShadow: elevation ? T.shadow + (hairline ? ", inset 0 0 0 1px " + T.hairline : "") : hairline ? "inset 0 0 0 1px " + T.hairline : "none", ...style }}>
      {children}
    </div>
  );
}

export function Row({ leading, title, sub, trailing, onClick, divider = true, style = {} }: { leading?: ReactNode; title?: ReactNode; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void; divider?: boolean; style?: CSSProperties }) {
  return (
    <div className="sl-row" role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } } : undefined} onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px", minHeight: 62, borderBottom: divider ? "1px solid " + T.hairline : "none", ...style }}>
      {leading && <div style={{ flex: "0 0 auto" }}>{leading}</div>}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.25, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>
        {sub && <div style={{ fontSize: 13, color: T.slate, marginTop: 2 }}>{sub}</div>}
      </div>
      {trailing && <div style={{ flex: "0 0 auto", display: "flex", alignItems: "center", gap: 8 }}>{trailing}</div>}
    </div>
  );
}

export type Tab = { id: string; label: ReactNode; icon: (p?: { size?: number; c?: string; active?: boolean }) => ReactNode; fab?: boolean; title?: string };
export function TabBar({ active = "home", items, label, slim, onNav }: { active?: string; items: Tab[]; label: string; slim?: boolean; onNav?: (id: string) => void }) {
  return (
    <nav aria-label={label} className="sl-tabbar" data-slim={slim || undefined}
      /* The centre (+) column is at least as wide as its one-line word and the other tabs share what is left, as in the
         source (`.tab-campaign` keeps its content width while `.tab:not(.tab-campaign)` may shrink). --at: the open place
         among those other tabs, for the web menu's sliding mark (globals.css); -1 when it is none of them. */
      style={{ gridTemplateColumns: items.map(it => it.fab ? "minmax(max-content,1fr)" : "minmax(0,1fr)").join(" "),
        "--at": items.filter(it => !it.fab).findIndex(it => it.id === active) } as CSSProperties}>
      {items.map((it) => {
        const isActive = it.id === active;
        return (
          // A real link: before the app's code has arrived the browser itself opens its address (TAB_BOOT_SCRIPT, lib/ui/app-tabs.ts).
          <a href={it.id} draggable={false} className="sl-tabbar-tab" data-create={it.fab || undefined} aria-current={isActive ? "page" : undefined} title={it.title} key={it.id}
            onClick={(event) => {
              if (!onNav || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // a new tab is the browser's
              event.preventDefault();
              onNav(it.id);
            }}>
            <span className={it.fab ? "sl-tabbar-create" : undefined} aria-hidden="true">{it.icon({ size: it.fab ? 26 : 24, c: "currentColor", active: isActive })}</span>
            {it.label}
          </a>
        );
      })}
    </nav>
  );
}

const AV_BG = ["#FDE6D9", "#DCEAF8", "#E8E3FA", "#DDF1E5", "#FBEAE0", "#E1ECF6"];
const AV_FG = ["#9C4221", "#2E5DA0", "#4C2F8A", "#1F6E48", "#9C5320", "#264965"];
export function Avatar({ name = "?", size = 36 }: { name?: string; size?: number }) {
  const idx = (name || "?").charCodeAt(0) % AV_BG.length;
  return (
    <div style={{ width: size, height: size, borderRadius: 99, background: AV_BG[idx], color: AV_FG[idx], display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 600, fontSize: size * 0.42, fontFamily: T.fontSans, flex: "0 0 auto" }}>
      {(name || "?").trim().charAt(0).toUpperCase()}
    </div>
  );
}

export function Peso({ value = 0, size = 44, color, weight = 600, sign }: { value?: number; size?: number; color?: string; weight?: number; sign?: "+" | "-" }) {
  const { currency } = useT();
  const { symbol, int, dec, dp } = formatParts(value, currency);
  return (
    <span className="sl-balance" style={{ fontSize: size, fontWeight: weight, color: color ?? T.ink, letterSpacing: "-0.025em", display: "inline-flex", alignItems: "baseline", lineHeight: 1 }}>
      <span style={{ fontSize: size * 0.62, opacity: 0.7, marginRight: 2 }}>{sign === "+" ? "+" : sign === "-" ? "-" : ""}{symbol}</span>
      <span>{int}</span>
      {dp > 0 && <span style={{ fontSize: size * 0.5, opacity: 0.55 }}>.{dec || "".padEnd(dp, "0")}</span>}
    </span>
  );
}

// Locale-aware money: primary amount in the active locale's currency, with a
// small constant "≈ X USDC" beneath (the real rail). Drop-in for Peso.
export function Money({
  value = 0,
  size = 44,
  color,
  weight = 600,
  sign,
  usdc = true,
}: {
  value?: number;
  size?: number;
  color?: string;
  weight?: number;
  sign?: "+" | "-";
  usdc?: boolean;
}) {
  const { currency } = useT();
  const { symbol, int, dec, dp } = formatParts(value, currency);
  const light = typeof color === "string" && /#fff|255,\s*255,\s*255|white/i.test(color);
  const secondary = light ? "rgba(255,255,255,0.62)" : T.slate;
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
      <span className="sl-balance" style={{ fontSize: size, fontWeight: weight, color: color ?? T.ink, letterSpacing: "-0.025em", display: "inline-flex", alignItems: "baseline" }}>
        <span style={{ fontSize: size * 0.62, opacity: 0.7, marginRight: 2 }}>
          {sign === "+" ? "+" : sign === "-" ? "-" : ""}
          {symbol}
        </span>
        <span>{int}</span>
        {dp > 0 && <span style={{ fontSize: size * 0.5, opacity: 0.55 }}>.{dec || "".padEnd(dp, "0")}</span>}
      </span>
      {usdc && (
        <span style={{ marginTop: Math.max(3, size * 0.08), fontSize: Math.max(11, size * 0.3), fontWeight: 500, color: secondary, fontFamily: T.fontMono }}>
          ≈ {formatUsdc(value)}
        </span>
      )}
    </span>
  );
}

export function Progress({ pct = 0, h = 6, color = T.action }: { pct?: number; h?: number; color?: string }) {
  return (
    <div style={{ height: h, width: "100%", background: "var(--sl-fill)", borderRadius: 99, overflow: "hidden" }}>
      <div style={{ width: Math.min(100, Math.max(0, pct)) + "%", height: "100%", background: color, borderRadius: 99, transition: "width .4s cubic-bezier(.2,.7,.3,1)" }} />
    </div>
  );
}

type ChipKind = "neutral" | "success" | "action" | "warn";
export function Chip({ children, kind = "neutral", size = "md", leading }: { children: ReactNode; kind?: ChipKind; size?: "sm" | "md"; leading?: ReactNode }) {
  const map: Record<ChipKind, { bg: string; fg: string }> = {
    neutral: { bg: "var(--sl-fill)", fg: T.ink },
    success: { bg: T.moneyInTint, fg: T.moneyIn },
    action: { bg: T.actionTint, fg: T.actionInk },
    warn: { bg: T.warnTint, fg: T.warn },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: size === "sm" ? "3px 8px" : "5px 10px", borderRadius: 99, background: map[kind].bg, color: map[kind].fg, fontSize: size === "sm" ? 11 : 12, fontWeight: 600 }}>
      {leading}
      <span>{children}</span>
    </span>
  );
}

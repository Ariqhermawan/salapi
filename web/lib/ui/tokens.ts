// Salapi design tokens, ported verbatim from the Claude Design delivery
// (salapi/tokens.jsx). Single source of truth for the design-system port.

// Colours are the --sl-* tokens of app/globals.css, which carry the v4.2 source's Light and Dark values and follow
// html[data-theme] (lib/ui/theme.ts). A colour typed here would hold in one theme only.
export const T = {
  ink: "var(--sl-ink)",
  ink80: "color-mix(in srgb, var(--sl-ink) 80%, transparent)",
  ink60: "color-mix(in srgb, var(--sl-ink) 60%, transparent)",
  slate: "var(--sl-sub)",
  hairline: "var(--sl-line)",
  canvas: "var(--sl-canvas)",
  surface: "var(--sl-surface)",
  surfaceAlt: "var(--sl-surface-alt)",
  action: "var(--sl-primary)",
  actionPress: "var(--sl-primary-pressed)",
  actionTint: "var(--sl-tint)",
  actionInk: "var(--sl-primary-ink)", // blue text on actionTint (4.5:1 in Dark too)
  moneyIn: "var(--sl-success)",
  moneyInTint: "var(--sl-success-tint)",
  // warn was #B45309 — 4.48:1 on warnTint, below the 4.5 a11y bar for
  // small text. #92400E is amber-800, ~6.5:1 on the same tint, well over.
  warn: "var(--sl-warning)",
  warnTint: "var(--sl-warning-tint)",
  danger: "var(--sl-danger)",
  fontSans:
    "var(--font-geist-sans), system-ui, -apple-system, sans-serif",
  fontMono: "var(--font-geist-mono), ui-monospace, Menlo, monospace",
  fontUni: "var(--font-geist-sans), 'Noto Sans', system-ui, sans-serif",
  rCard: 20,
  rCtrl: 999,
  rPill: 999,
  shadow:
    "var(--sl-card-shadow)",
  shadowSm: "var(--sl-shadow-sm)",
} as const;

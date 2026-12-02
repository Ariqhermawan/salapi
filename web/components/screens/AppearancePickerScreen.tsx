"use client";

// Appearance picker — opened from Kamu › Preferensi › Tampilan, ported from
// the v4.2 source screen (You57.tsx, Appearance62b). The source offers Device,
// Light and Dark; here only Light can be picked, because the app pins
// data-theme="light" until the dark theme passes its contrast audit. Device
// and Dark stay on the list, marked not available the way Security lists a
// control it cannot offer yet, so the screen never promises a theme the app
// would not honour. The pick is kept in localStorage, as the display-currency
// preference is; nothing here applies a theme.

import { useEffect, useState } from "react";
import { DeviceMobile } from "@phosphor-icons/react/dist/csr/DeviceMobile";
import { Sun } from "@phosphor-icons/react/dist/csr/Sun";
import { Moon } from "@phosphor-icons/react/dist/csr/Moon";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useT } from "@/components/I18nProvider";
import {
  T,
  Ico,
  AppBar,
  IconButton,
  PoweredByStellar,
} from "@/components/ui/kit";
import { accountCopy } from "@/lib/i18n/revamp-account";
import {
  DEFAULT_THEME_CHOICE,
  THEME_CHOICES,
  readThemeChoice,
  saveThemeChoice,
  type ThemeChoice,
} from "@/lib/ui/theme";

const BADGE: Record<ThemeChoice, (props: { size: number }) => React.ReactNode> = {
  device: (props) => <DeviceMobile size={props.size} aria-hidden="true" />,
  light: (props) => <Sun size={props.size} aria-hidden="true" />,
  dark: (props) => <Moon size={props.size} aria-hidden="true" />,
};

export default function AppearancePickerScreen() {
  const { locale } = useT();
  const c = accountCopy(locale);
  const goBack = useGoBack("/settings");
  // The stored pick decides the selected row. A value this build cannot offer
  // resolves back to Light, which is what the app actually renders.
  const [choice, setChoice] = useState<ThemeChoice>(DEFAULT_THEME_CHOICE);
  useEffect(() => setChoice(readThemeChoice()), []);

  return (
    <div style={{ fontFamily: T.fontSans, color: T.ink, minHeight: "100%" }}>
      <AppBar
        leading={
          <IconButton ariaLabel={c.back} onClick={goBack}>
            {Ico.back({})}
          </IconButton>
        }
        title={c.appearance}
      />

      <div
        style={{
          padding: "8px 16px 0",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {THEME_CHOICES.map((option) => {
          const active = option.available && option.id === choice;
          const rowStyle = {
            display: "flex",
            alignItems: "center",
            gap: 14,
            width: "100%",
            textAlign: "left" as const,
            border: "none",
            background: T.surface,
            borderRadius: 16,
            padding: "13px 16px",
            fontFamily: T.fontSans,
            boxShadow: active
              ? "inset 0 0 0 1.5px " +
                T.action +
                ", 0 8px 20px -12px rgba(37,99,235,0.55)"
              : "inset 0 0 0 1px " + T.hairline,
          };
          const body = (
            <>
              <span
                aria-hidden
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  flex: "0 0 auto",
                  background: active ? T.actionTint : T.canvas,
                  color: active ? T.action : T.slate,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {BADGE[option.id]({ size: 20 })}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span
                  style={{
                    display: "block",
                    fontSize: 16,
                    fontWeight: 600,
                    color: option.available ? T.ink : T.slate,
                  }}
                >
                  {c[option.name]}
                </span>
                {option.line ? (
                  <span
                    style={{
                      display: "block",
                      fontSize: 12.5,
                      color: T.slate,
                      marginTop: 1,
                    }}
                  >
                    {c[option.line]}
                  </span>
                ) : null}
              </span>
              {option.available
                ? active
                  ? Ico.check({ size: 20, c: T.action })
                  : null
                : <span style={{ flex: "0 0 auto", fontSize: 11, color: T.slate }}>{c.notAvailable}</span>}
            </>
          );
          return option.available ? (
            <button
              type="button"
              aria-pressed={active}
              key={option.id}
              onClick={() => {
                saveThemeChoice(option.id);
                setChoice(option.id);
              }}
              style={{
                ...rowStyle,
                cursor: "pointer",
                transition: "box-shadow .14s ease",
              }}
            >
              {body}
            </button>
          ) : (
            <div key={option.id} style={rowStyle}>
              {body}
            </div>
          );
        })}
      </div>

      <div
        style={{
          padding: "16px 20px 0",
          textAlign: "center",
          fontSize: 12,
          color: T.slate,
          lineHeight: 1.5,
        }}
      >
        {c.themeUnavailableNote}
      </div>
      <div style={{ padding: "14px 16px 0", textAlign: "center" }}>
        <PoweredByStellar />
      </div>
    </div>
  );
}

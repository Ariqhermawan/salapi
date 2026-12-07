"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { walletState, topUpSandbox } from "@/app/actions";
import { requireWalletState } from "@/lib/wallet-state";
import { useT } from "@/components/I18nProvider";
import { CountUp } from "@/components/ui/motion";
import { CURRENCY, localAmount, formatUsdc } from "@/lib/ui/currency";
import { isLocalPreview } from "@/lib/local-preview";
import MarketValue from "@/components/MarketValue";
import { arisanHref } from "@/lib/arisan-availability";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";

export default function Wallet() {
  const { t, currency } = useT();
  const [pesos, setPesos] = useState<number | null>(null);
  const [addr, setAddr] = useState("");
  const [nativeStroops, setNativeStroops] = useState<string | undefined>();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  async function refresh() {
    const s = requireWalletState(await walletState());
    setPesos(s.pesos);
    setAddr(s.address);
    setNativeStroops("nativeStroops" in s && typeof s.nativeStroops === "string" ? s.nativeStroops : undefined);
  }
  useEffect(() => {
    let active = true;
    walletState().then(requireWalletState).then((state) => {
      if (!active) return;
      setPesos(state.pesos);
      setAddr(state.address);
      setNativeStroops("nativeStroops" in state && typeof state.nativeStroops === "string" ? state.nativeStroops : undefined);
    }).catch(() => {
      if (active) setNote("Your wallet could not be loaded. Please try again.");
    });
    return () => { active = false; };
  }, []);

  return (
    <div className="px-5">
      <div
        className="mt-4 rounded-2xl p-6 text-white"
        style={{
          background:
            "linear-gradient(150deg,#1d4ed8 0%,#1e3a8a 60%,#0b1220 100%)",
          boxShadow: "0 16px 40px -16px rgba(29,78,216,0.55)",
        }}
      >
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-200">
          {t("wallet.balance")}
        </div>
        {pesos !== null ? isLocalPreview ? <CountUp
          value={localAmount(pesos, currency)}
          prefix={CURRENCY[currency].symbol}
          className="tabular mt-1.5 block text-[2.6rem] font-extrabold leading-none"
        /> : <div className="mt-1.5"><MarketValue nativeStroops={nativeStroops} size={40} color="#fff" /></div> : <p role="status">{note || t("common.loading")}</p>}
        {isLocalPreview && pesos !== null && <div className="mt-1 font-mono text-[12px] text-blue-200/80">
          ≈ {formatUsdc(pesos)}
        </div>}
        <div className="mt-2 text-[11px] text-blue-200/90">
          {addr ? `wallet ${addr.slice(0, 6)}…${addr.slice(-4)} · ` : ""}
          {t("wallet.cryptoInvisible")}
        </div>
        <button
          onClick={() =>
            start(async () => {
              try {
                const r = await topUpSandbox().finally(invalidateMoneyReads);
                setNote(r.note);
                await refresh();
              } catch {
                setNote("Your wallet could not be refreshed. Please try again.");
              }
            })
          }
          disabled={pending}
          className="mt-5 w-full rounded-xl bg-white py-3 text-sm font-bold text-[var(--color-action-deep)] disabled:opacity-60"
        >
          {pending ? t("common.processing") : t("wallet.topup")}
        </button>
      </div>

      {note && (
        <p className="s-anim-up mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-[var(--color-warn)]">
          {note}
        </p>
      )}

      <div className="mt-5 grid grid-cols-3 gap-3">
        <Act href="/send" label={t("wallet.send")} d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z" />
        <Act
          href={arisanHref("/vaults")}
          label={t("wallet.vaults")}
          d="M4 7V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2M3 7h18v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm9 5v3"
        />
        <Act
          href="/transparency"
          label={t("wallet.donate")}
          d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"
        />
      </div>
    </div>
  );
}

function Act({ href, label, d }: { href: string; label: string; d: string }) {
  return (
    <Link
      href={href}
      className="flex flex-col items-center gap-2 rounded-xl border border-[var(--color-hairline)] bg-white py-4 text-sm font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-action)]"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ color: "var(--color-action)" }}
      >
        <path d={d} />
      </svg>
      {label}
    </Link>
  );
}

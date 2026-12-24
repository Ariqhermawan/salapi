"use client";

// Step 1 of moving a wallet (MoveWallet.tsx), the only place Turnkey's kit is loaded: it makes the passkey and the
// Turnkey organization whose only root it is, with one Stellar key K inside, or finds the one made here before. Neither
// asks for a captcha or an email. The kit's short session is signed out right after: every signature later asks the
// passkey itself (lib/passkey-sign.ts), so nothing that could sign stays in this browser.
import { StrKey } from "@stellar/stellar-sdk/base";
import { ClientState, TurnkeyProvider, useTurnkey, type CreateSubOrgParams, type TurnkeyProviderConfig } from "@turnkey/react-wallet-kit";
import { useState } from "react";
import type { PasskeyIssue, PasskeyWords } from "@/lib/i18n/passkey-wallet";
import type { PasskeyKey as Key } from "@/lib/passkey-page";
import { PasskeyProblem } from "@/lib/passkey-sign";
import { Action, Problem, TextAction } from "./WalletPage";

const stellarKey: CreateSubOrgParams = {
  customWallet: { walletName: "Salapi Stellar", walletAccounts: [
    { addressFormat: "ADDRESS_FORMAT_XLM", curve: "CURVE_ED25519", pathFormat: "PATH_FORMAT_BIP32", path: "m/44'/148'/0'/0'/0" },
  ] },
};

type Props = { t: PasskeyWords; name: string; disabled: boolean; onKey: (made: Key) => void; onProblem: (issue: PasskeyIssue | null) => void };
export type PasskeyKeyProps = Props & { organizationId: string; authProxyConfigId: string };

/** A prompt the person closed, however deep the kit wrapped it. */
function issueOf(error: unknown): PasskeyIssue {
  if (error instanceof PasskeyProblem) return error.issue;
  for (let at = error, depth = 0; at && depth < 6; at = (at as { cause?: unknown }).cause, depth++) {
    const { name, code } = at as { name?: unknown; code?: unknown };
    if (name === "NotAllowedError" || name === "AbortError" || code === "SELECT_PASSKEY_CANCELLED") return "passkey_cancelled";
  }
  return "passkey_unavailable";
}

function Choices({ t, name, disabled, onKey, onProblem }: Props) {
  const { clientState, signUpWithPasskey, loginWithPasskey, getSession, refreshWallets, logout } = useTurnkey();
  const [busy, setBusy] = useState<"create" | "have" | null>(null);

  async function run(how: "create" | "have") {
    setBusy(how); onProblem(null);
    let made: Key | null = null;
    try {
      if (typeof PublicKeyCredential === "undefined") throw new PasskeyProblem("passkey_unsupported");
      if (how === "create") await signUpWithPasskey({ passkeyDisplayName: name, createSubOrgParams: stellarKey }); else await loginWithPasskey();
      const [session, wallets] = await Promise.all([getSession(), refreshWallets()]);
      const key = wallets.flatMap(wallet => wallet.accounts).find(account => account.addressFormat === "ADDRESS_FORMAT_XLM")?.address;
      if (!session?.organizationId || !key || !StrKey.isValidEd25519PublicKey(key)) throw new PasskeyProblem("wrong_passkey");
      made = { key, subOrgId: session.organizationId };
    } catch (error) { onProblem(issueOf(error)); }
    await logout().catch(() => undefined);
    setBusy(null);
    if (made) onKey(made);
  }

  if (clientState === ClientState.Error)
    return <><Problem t={t} issue="passkey_unavailable" /><Action onClick={() => window.location.reload()}>{t("again")}</Action></>;
  const wait = disabled || clientState !== ClientState.Ready;
  return <>
    <Action busy={busy === "create"} busyLabel={t("working")} disabled={wait || !!busy} onClick={() => void run("create")}>{t("create")}</Action>
    <TextAction disabled={wait || !!busy} onClick={() => void run("have")}>{t("have")}</TextAction>
  </>;
}

export default function PasskeyKey({ organizationId, authProxyConfigId, ...props }: PasskeyKeyProps) {
  // The provider reads its config once; a new object on each render would set its client up again.
  const [config] = useState<TurnkeyProviderConfig>(() => ({ organizationId, authProxyConfigId,
    auth: { createSuborgParams: { passkeyAuth: stellarKey }, autoRefreshSession: false } }));
  return <TurnkeyProvider config={config}><Choices {...props} /></TurnkeyProvider>;
}

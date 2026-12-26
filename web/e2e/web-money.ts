import { existsSync, readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { RampOrder } from "@/lib/ramp";

// A computer with the web version, a balance, and Send, Add money and Withdraw answered here: nothing is signed or sent.

const manifest = () => JSON.parse(readFileSync(process.env.E2E_SERVER_ACTION_MANIFEST
  ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!, "utf8")) as { node: Record<string, { exportedName: string }> };

export const orderId = "11111111-1111-4111-8111-111111111111";
/** Another USDC withdrawal than the one under review here. */
const earlierId = "22222222-2222-4222-8222-222222222222";
const hash = "ab".repeat(32), wallet = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND";

export const rampOrder = (kind: RampOrder["kind"], stage: RampOrder["stage"], more: Partial<RampOrder> = {}): RampOrder => ({ id: orderId, kind, stage, currency: "IDR",
  method: kind === "deposit" ? "qris" : "bank", payUnits: "50000000", feeUnits: "5000000", getUnits: "45000000", partnerOrderId: "9f3c21ab-7d04-4aaa-8bbb-0123456789ab",
  transactionHash: null, createdAt: new Date().toISOString(), completedAt: null, payBy: kind === "withdraw" ? new Date(Date.now() + 25 * 60_000).toISOString() : null, ...more });

/** What a confirmed USDC withdrawal became, as far as the server knows. */
type Withdrawal = "unknown" | "landed" | "nothing";

/** A wallet USDC can go to. */
export const otherWallet = "GAQAA5L65LSYH7CQ3VTJ7F3HHLGCL3DSLAR2Y47263D56MNNGHSQSTVY";

/** `calls` names every write asked for, `order` is what the partner says now, and `hold` keeps a payment on its way until
 *  it is let go. `withdrawal` is the USDC withdrawal the server knows of, `becomes` what a Confirm makes of it, and with
 *  `lost` no answer to that Confirm comes back. `earlier`: it is another one, so a Confirm is refused because of it;
 *  `unheard`: it landed and no device was told yet. */
export async function webMoney(page: Page, url: string, cookies: Record<string, string> = {}) {
  const context = page.context();
  await context.addCookies(Object.entries({ salapi_view: "web", salapi_welcome: "1", salapi_e2e_ramp: "1", salapi_e2e_phase: "default", salapi_e2e_usdc: "250000000",
    salapi_e2e_balance: "110000000:10000000", ...cookies }).map(([name, value]) => ({ name, value, url })));
  const server = { order: null as RampOrder | null, calls: [] as string[], hold: null as Promise<unknown> | null,
    withdrawal: null as Withdrawal | null, becomes: "landed" as Withdrawal, lost: false, earlier: false, unheard: false };
  // The whole context, so the popup's frame is answered too.
  await context.route("**/api/market-prices*", route => {
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
      xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5200 }, updatedAt: now },
      usdc: { prices: { usd: 1, php: 61, idr: 17_820, vnd: 26_300, eur: 0.86, sgd: 1.29 }, updatedAt: now } } } });
  });
  await context.route("**/api/transfers/recipient-identity*", route => {
    const username = new URL(route.request().url()).searchParams.get("username");
    return route.fulfill({ json: { ok: true, username, address: wallet, handle: username, photoUrl: null } });
  });
  await context.route("**/api/transfers/recipient-suggestions*", route => {
    const prefix = new URL(route.request().url()).searchParams.get("prefix") ?? "";
    return route.fulfill({ json: { ok: true, suggestions: prefix.length >= 3 ? [{ username: prefix, wallet }] : [] } });
  });
  await context.route("**/api/ramp/orders", route => route.fulfill({ json: { ok: true, open: server.order && server.order.stage !== "done" ? [server.order] : [], lost: null } }));
  await context.route("**/api/ramp/orders/*", route => server.order ? route.fulfill({ json: { ok: true, order: server.order } })
    : route.fulfill({ status: 404, json: { ok: false, code: "not_found" } }));
  await context.route("**/*", async route => {
    const request = route.request(), action = request.headers()["next-action"];
    if (request.method() !== "POST" || !action) return route.fallback();
    const name = manifest().node[action]?.exportedName ?? "unknown", args = JSON.parse(request.postData() ?? "[]");
    let result: unknown = { ok: false, error: "Not in this test" };
    if (name === "myHandle") result = "ariqhermawan";
    else if (name === "walletUsdcState") result = { ok: true, address: wallet, trustlineEnabled: true, trustlineAuthorizationBlocked: false, balance: "25.0000000",
      balanceUnits: "250000000", networkFeeReady: true, trustlineSetupReady: true, withdrawalAvailable: true, withdrawalUnavailable: "" };
    else if (name === "unresolvedSendReceipt") result = null;
    else if (name === "prepareWalletUsdcWithdrawal") result = { ok: true, intentId: orderId, sender: wallet, recipient: args[0].recipient, amountUnits: "50000000", amountUsdc: "5", feeUsdc: "0.25",
      feeDestination: wallet, receiveUsdc: "4.75", expiresAt: "2099-01-01T00:00:00.000Z" };
    else if (name === "confirmWalletUsdcWithdrawal" || name === "checkWalletUsdcWithdrawal") {
      const confirming = name === "confirmWalletUsdcWithdrawal", unasked = !confirming && (args[0] ?? "$undefined") === "$undefined", intentId = server.earlier ? earlierId : orderId;
      const news = unasked && server.unheard;
      if (confirming) { server.calls.push(name); server.withdrawal = server.becomes; if (server.lost) return route.abort(); await server.hold; }
      if (news) server.unheard = false;
      result = server.withdrawal === "unknown" ? { ok: false, pending: true, intentId, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, recipient: otherWallet, amountUsdc: "5", error: "Your money may already be on its way. Salapi will not send it twice. Tap Check again in a few minutes." }
        // One whose result is known is told to who asks for it by its number, and once to who does not.
        : unasked && !news || !server.withdrawal ? null
        : server.withdrawal === "nothing" ? { ok: false, error: "This withdrawal did not go through. Nothing was sent, so you can try again." }
        : { ok: true, intentId, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, at: Date.now(), recipient: otherWallet, memo: "", amountUsdc: "5", feeUsdc: "0.25", feeDestination: wallet, receiveUsdc: "4.75", activityLabelSaved: true };
    }
    else if (name === "lookupRecipient") result = { ok: true, username: args[0], address: wallet };
    else if (name === "prepareUsernameSend") result = { ok: true, asset: "USDC", intentId: orderId, sender: wallet, username: args[0], recipient: args[2],
      amountUnits: String(Math.round(Number(args[1].usd) * 100) * 100_000), feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
    else if (name === "confirmUsernameSend" || /Ramp/.test(name)) {
      server.calls.push(name);
      if (name !== "prepareRampWithdraw") await server.hold;
      if (name === "confirmUsernameSend") result = { ok: true, asset: "USDC", to: wallet, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, amountUnits: "50000000" };
      else result = { ok: true, order: server.order = name === "prepareRampWithdraw" ? rampOrder("withdraw", "review")
        : name === "confirmRampWithdraw" ? rampOrder("withdraw", "sending", { transactionHash: hash }) : rampOrder("deposit", "processing") };
    }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` }).catch(() => {});
  });
  return server;
}

/** The popup and its frame. */
export const moneyPopup = (page: Page) => ({ dialog: page.getByTestId("web-money"), inside: page.frameLocator('[data-testid="web-money"] iframe') });

/** A plain link on the page, as Home, Activity and a receipt have (Home's own depend on who is signed in). */
export const pageLink = (page: Page, href: string) => page.evaluate(to => {
  document.querySelector("#e2e-link")?.remove();
  const link = Object.assign(document.createElement("a"), { id: "e2e-link", href: to, textContent: "Open" });
  link.style.cssText = "position:fixed;top:8px;left:50%;z-index:99;padding:8px;background:#fff;color:#000";
  document.body.append(link);
}, href).then(() => page.locator("#e2e-link"));

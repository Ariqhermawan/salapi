import type { Locale } from "./i18n/config.ts";

/*
 * The sentences a USDC cause answers with when a payout recipient cannot receive USDC (DESIGN.md §1.5, PR-08/PR-09),
 * client-safe. The server returns the English line (lib/server/causeUsdcLines.ts); screens show it through
 * `causeUsdcLineText`, which translates only these lines, so every other Cause v2 message reads exactly as before.
 * English is the key; each row is [Tagalog, Indonesian, Vietnamese].
 */

export type CauseUsdcRecipient = "beneficiary" | "organizer" | "salapi" | "donor";
export type CauseUsdcLineReason = "no_trustline" | "unauthorized" | "unavailable";

export const CAUSE_USDC_LINE_MESSAGES = {
  beneficiary: {
    no_trustline: "The payout wallet can't receive USDC yet. Enable USDC for it, then claim again. Nothing was sent.",
    unauthorized: "Circle has not authorized the payout wallet's USDC, so this claim can't be paid. Nothing was sent.",
    unavailable: "The payout wallet's USDC could not be checked. Nothing was sent. Try again.",
  },
  organizer: {
    no_trustline: "Your wallet can't receive the organizer fee in USDC yet. Enable USDC, then claim again. Nothing was sent.",
    unauthorized: "Circle has not authorized your wallet's USDC, so the organizer fee can't be paid. Nothing was sent.",
    unavailable: "Your wallet's USDC could not be checked. Nothing was sent. Try again.",
  },
  salapi: {
    no_trustline: "Salapi's fee wallet can't receive USDC right now, so this claim would fail. Try again later. Nothing was sent.",
    unauthorized: "Salapi's fee wallet can't receive USDC right now, so this claim would fail. Try again later. Nothing was sent.",
    unavailable: "Salapi's fee wallet could not be checked. Nothing was sent. Try again.",
  },
  donor: {
    no_trustline: "Your wallet can't receive this USDC refund yet. Enable USDC, then claim the refund. Nothing was sent.",
    unauthorized: "Circle has not authorized your wallet's USDC, so the refund can't arrive. Nothing was sent.",
    unavailable: "Your wallet's USDC could not be checked. Nothing was sent. Try again.",
  },
} as const satisfies Record<CauseUsdcRecipient, Record<CauseUsdcLineReason, string>>;

export type CauseUsdcLineMessage = (typeof CAUSE_USDC_LINE_MESSAGES)[CauseUsdcRecipient][CauseUsdcLineReason];

/**
 * Lines a USDC cause shows that are not refusals: Manage's early warning and Create's launch notes. `archivedCreate` is
 * the Create refusal; it is translated with the organizer's copy (lib/i18n/cause-organizer.ts), as Create shows it.
 */
export const CAUSE_USDC_NOTES = {
  payoutWarning: "Your payout wallet can't receive USDC yet.",
  payoutWarningBody: "Enable USDC before your first payout, or the claim can't be paid.",
  enableUsdc: "Enable USDC",
  missingAccount: "Your payout wallet isn't on Stellar Testnet yet. Fund it and enable USDC before your first payout.",
  archivedCreate: "Causes on Testnet XLM are archived. New causes are created in USDC.",
  usdcCreateClosed: "New causes in USDC aren't open for this account right now. Start the cause again from Create cause.",
} as const;

export const CAUSE_USDC_LINE_COPY = {
  "The payout wallet can't receive USDC yet. Enable USDC for it, then claim again. Nothing was sent.": [
    "Hindi pa makakatanggap ng USDC ang payout wallet. I-enable ang USDC para dito, saka mag-claim ulit. Walang naipadala.",
    "Wallet pencairan belum bisa menerima USDC. Aktifkan USDC untuknya, lalu klaim lagi. Tidak ada yang dikirim.",
    "Ví nhận chi trả chưa thể nhận USDC. Hãy bật USDC cho ví đó rồi nhận lại. Chưa có gì được gửi.",
  ],
  "Circle has not authorized the payout wallet's USDC, so this claim can't be paid. Nothing was sent.": [
    "Hindi pa inaawtorisa ng Circle ang USDC ng payout wallet, kaya hindi maibabayad ang claim na ito. Walang naipadala.",
    "Circle belum mengotorisasi USDC wallet pencairan, jadi klaim ini tidak bisa dibayar. Tidak ada yang dikirim.",
    "Circle chưa cấp quyền USDC cho ví nhận chi trả, nên không thể chi trả khoản nhận này. Chưa có gì được gửi.",
  ],
  "The payout wallet's USDC could not be checked. Nothing was sent. Try again.": [
    "Hindi masuri ang USDC ng payout wallet. Walang naipadala. Subukan ulit.",
    "USDC wallet pencairan tidak dapat diperiksa. Tidak ada yang dikirim. Coba lagi.",
    "Không kiểm tra được USDC của ví nhận chi trả. Chưa có gì được gửi. Hãy thử lại.",
  ],
  "Your wallet can't receive the organizer fee in USDC yet. Enable USDC, then claim again. Nothing was sent.": [
    "Hindi pa matatanggap ng wallet mo ang organizer fee sa USDC. I-enable ang USDC, saka mag-claim ulit. Walang naipadala.",
    "Wallet kamu belum bisa menerima biaya penyelenggara dalam USDC. Aktifkan USDC, lalu klaim lagi. Tidak ada yang dikirim.",
    "Ví của bạn chưa thể nhận phí người tổ chức bằng USDC. Hãy bật USDC rồi nhận lại. Chưa có gì được gửi.",
  ],
  "Circle has not authorized your wallet's USDC, so the organizer fee can't be paid. Nothing was sent.": [
    "Hindi pa inaawtorisa ng Circle ang USDC ng wallet mo, kaya hindi maibabayad ang organizer fee. Walang naipadala.",
    "Circle belum mengotorisasi USDC wallet kamu, jadi biaya penyelenggara tidak bisa dibayar. Tidak ada yang dikirim.",
    "Circle chưa cấp quyền USDC cho ví của bạn, nên không thể trả phí người tổ chức. Chưa có gì được gửi.",
  ],
  "Your wallet's USDC could not be checked. Nothing was sent. Try again.": [
    "Hindi masuri ang USDC ng wallet mo. Walang naipadala. Subukan ulit.",
    "USDC wallet kamu tidak dapat diperiksa. Tidak ada yang dikirim. Coba lagi.",
    "Không kiểm tra được USDC trong ví của bạn. Chưa có gì được gửi. Hãy thử lại.",
  ],
  "Salapi's fee wallet can't receive USDC right now, so this claim would fail. Try again later. Nothing was sent.": [
    "Hindi makakatanggap ng USDC ang fee wallet ng Salapi ngayon, kaya mabibigo ang claim na ito. Subukan ulit mamaya. Walang naipadala.",
    "Wallet biaya Salapi sedang tidak bisa menerima USDC, jadi klaim ini akan gagal. Coba lagi nanti. Tidak ada yang dikirim.",
    "Ví phí của Salapi hiện không thể nhận USDC, nên khoản nhận này sẽ thất bại. Hãy thử lại sau. Chưa có gì được gửi.",
  ],
  "Salapi's fee wallet could not be checked. Nothing was sent. Try again.": [
    "Hindi masuri ang fee wallet ng Salapi. Walang naipadala. Subukan ulit.",
    "Wallet biaya Salapi tidak dapat diperiksa. Tidak ada yang dikirim. Coba lagi.",
    "Không kiểm tra được ví phí của Salapi. Chưa có gì được gửi. Hãy thử lại.",
  ],
  "Your wallet can't receive this USDC refund yet. Enable USDC, then claim the refund. Nothing was sent.": [
    "Hindi pa matatanggap ng wallet mo ang USDC refund na ito. I-enable ang USDC, saka i-claim ang refund. Walang naipadala.",
    "Wallet kamu belum bisa menerima refund USDC ini. Aktifkan USDC, lalu klaim refund-nya. Tidak ada yang dikirim.",
    "Ví của bạn chưa thể nhận khoản hoàn tiền USDC này. Hãy bật USDC rồi nhận hoàn tiền. Chưa có gì được gửi.",
  ],
  "Circle has not authorized your wallet's USDC, so the refund can't arrive. Nothing was sent.": [
    "Hindi pa inaawtorisa ng Circle ang USDC ng wallet mo, kaya hindi darating ang refund. Walang naipadala.",
    "Circle belum mengotorisasi USDC wallet kamu, jadi refund tidak bisa masuk. Tidak ada yang dikirim.",
    "Circle chưa cấp quyền USDC cho ví của bạn, nên khoản hoàn tiền không thể đến. Chưa có gì được gửi.",
  ],
  "Your payout wallet can't receive USDC yet.": [
    "Hindi pa makakatanggap ng USDC ang payout wallet mo.",
    "Wallet pencairan kamu belum bisa menerima USDC.",
    "Ví nhận chi trả của bạn chưa thể nhận USDC.",
  ],
  "Enable USDC before your first payout, or the claim can't be paid.": [
    "I-enable ang USDC bago ang unang payout mo, kung hindi ay hindi maibabayad ang claim.",
    "Aktifkan USDC sebelum pencairan pertama kamu, atau klaimnya tidak bisa dibayar.",
    "Hãy bật USDC trước lần chi trả đầu tiên, nếu không khoản nhận sẽ không thể được trả.",
  ],
  "Enable USDC": ["I-enable ang USDC", "Aktifkan USDC", "Bật USDC"],
  "Your payout wallet isn't on Stellar Testnet yet. Fund it and enable USDC before your first payout.": [
    "Wala pa sa Stellar Testnet ang payout wallet mo. Lagyan ito ng pondo at i-enable ang USDC bago ang unang payout mo.",
    "Wallet pencairan kamu belum ada di Stellar Testnet. Isi saldonya dan aktifkan USDC sebelum pencairan pertama kamu.",
    "Ví nhận chi trả của bạn chưa có trên Stellar Testnet. Hãy nạp tiền và bật USDC trước lần chi trả đầu tiên.",
  ],
} as const satisfies Record<string, readonly [string, string, string]>;

/** Where "Enable USDC" goes: the Top up · USDC screen, which adds the Circle trustline. */
export const ENABLE_USDC_HREF = "/topup?method=usdc-faucet&cur=usdc";

const column = (locale: Locale | undefined) => locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;

/** One of the lines above in the reader's language; any other text is returned exactly as it came. */
export function causeUsdcLineText(locale: Locale | undefined, text: string): string {
  const index = column(locale);
  if (index === -1 || !Object.hasOwn(CAUSE_USDC_LINE_COPY, text)) return text;
  return CAUSE_USDC_LINE_COPY[text as keyof typeof CAUSE_USDC_LINE_COPY][index];
}

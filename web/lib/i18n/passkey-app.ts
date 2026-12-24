import type { Locale } from "./config";

// What the app says about a passkey wallet: its row in Security (components/screens/SecurityScreen.tsx) and a Confirm the
// passkey did not approve (lib/passkey-approval.ts). Apart from passkey-wallet.ts, so no money screen loads the words of
// the pages on wallet.salapi.app. Each row is [English, Tagalog, Indonesian, Vietnamese].
const COPY = {
  // Security
  rowTitle: ["Passkey wallet (beta)", "Passkey wallet (beta)", "Wallet passkey (beta)", "Ví passkey (beta)"],
  rowMove: ["Only your passkey can send your money", "Passkey mo lang ang makakapagpadala ng pera mo", "Hanya passkey kamu yang bisa mengirim uangmu", "Chỉ passkey của bạn gửi được tiền của bạn"],
  rowFinish: ["Finish moving your wallet", "Tapusin ang paglipat ng wallet mo", "Selesaikan pemindahan wallet kamu", "Hoàn tất việc chuyển ví"],
  rowDone: ["Your wallet uses your passkey", "Passkey mo na ang gamit ng wallet mo", "Wallet kamu sudah pakai passkey", "Ví của bạn đã dùng passkey"],
  rowAway: ["The passkey page can't be reached right now. Try again later.", "Hindi maabot ang passkey page ngayon. Subukan ulit mamaya.", "Halaman passkey sedang tidak bisa dibuka. Coba lagi nanti.", "Hiện không mở được trang passkey. Hãy thử lại sau."],

  // A Confirm whose passkey did not approve
  blocked: ["Allow pop-ups for salapi.app to approve with your passkey. Nothing was sent.", "Payagan ang pop-ups para sa salapi.app para maka-approve gamit ang passkey mo. Walang naipadala.", "Izinkan pop-up untuk salapi.app supaya bisa menyetujui dengan passkey. Tidak ada yang terkirim.", "Hãy cho phép cửa sổ bật lên cho salapi.app để duyệt bằng passkey. Chưa gửi gì."],
  approvalExpired: ["This review expired before your passkey approved it. Nothing was sent. Review it again.", "Nag-expire ang review bago ito na-approve ng passkey mo. Walang naipadala. I-review ulit.", "Tinjauan ini kedaluwarsa sebelum passkey kamu menyetujuinya. Tidak ada yang terkirim. Tinjau lagi.", "Bản xem lại hết hạn trước khi passkey duyệt. Chưa gửi gì. Hãy xem lại."],
  approvalClosed: ["The passkey window closed before you approved. Nothing was sent.", "Nagsara ang passkey window bago ka naka-approve. Walang naipadala.", "Jendela passkey tertutup sebelum kamu menyetujui. Tidak ada yang terkirim.", "Cửa sổ passkey đã đóng trước khi bạn duyệt. Chưa gửi gì."],
} as const satisfies Record<string, readonly [string, string, string, string]>;

const COLUMN: Record<Locale, 0 | 1 | 2 | 3> = { en: 0, tl: 1, id: 2, vi: 3 };
export const passkeyAppCopy = (locale: Locale) => (key: keyof typeof COPY): string => COPY[key][COLUMN[locale]];

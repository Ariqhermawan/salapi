import type { CAUSE_HELD, CAUSE_HOLD_UNREAD } from "../cause-controls.ts";

/** What people read about a cause Salapi holds (lib/server/causeControls.ts), spread into every dictionary that can say it:
 *  the cause page, Donate, Manage and Your causes. English is the key; each row is [Tagalog, Indonesian, Vietnamese]. */
export const CAUSE_HOLD_COPY = {
  "Salapi paused this cause while it checks something. Donations and withdrawals wait. Refunds are not affected.": ["Pinause muna ng Salapi ang fundraiser na ito habang may chine-check. Naka-hold ang donations at withdrawals. Hindi apektado ang refunds.", "Salapi menjeda galang dana ini selama memeriksa sesuatu. Donasi dan penarikan menunggu. Refund tidak terpengaruh.", "Salapi tạm dừng mục đích này để kiểm tra. Quyên góp và rút tiền phải chờ. Việc hoàn tiền không bị ảnh hưởng."],
  "Whether this cause is on hold could not be checked. Nothing was sent. Try again.": ["Hindi ma-check kung naka-hold ang fundraiser na ito. Walang na-send. Subukan ulit.", "Belum bisa dicek apakah galang dana ini sedang ditahan. Belum ada yang terkirim. Coba lagi.", "Chưa kiểm tra được mục đích này có đang bị tạm giữ hay không. Chưa có gì được gửi. Vui lòng thử lại."],
} as const satisfies Record<typeof CAUSE_HELD | typeof CAUSE_HOLD_UNREAD, readonly [string, string, string]>;

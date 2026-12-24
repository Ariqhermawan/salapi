/** Where a cause stands, as its organizer reads it: [Tagalog, Indonesian, Vietnamese]. On its own, so the profile does
 *  not carry the whole organizer dictionary (33 KB on the wire) for a chip. */
export const CAUSE_STATUS_COPY = {
  "Live": ["Live", "LIVE", "LIVE"],
  "Paused": ["Naka-pause", "Dijeda", "Tạm dừng"],
  "Hidden from search": ["Hidden sa search", "Disembunyikan dari pencarian", "Ẩn khỏi tìm kiếm"],
  "Ended": ["Tapos na", "Berakhir", "Đã kết thúc"],
  "Closed": ["Sarado na", "Ditutup", "Đã đóng"],
  "Stopped": ["Itinigil", "Dihentikan", "Đã dừng"],
  "Awaiting proof": ["Hinihintay ang proof", "Menunggu bukti", "Đang chờ bằng chứng"],
  "In review": ["Nire-review", "Sedang ditinjau", "Đang đánh giá"],
  "Proof approved": ["Approved ang proof", "Bukti disetujui", "Bằng chứng đã được duyệt"],
  "Next stage scheduled": ["Naka-schedule na ang susunod na stage", "Tahap berikutnya sudah dijadwalkan", "Đã lên lịch giai đoạn tiếp theo"],
  "Refunds open": ["Bukas ang refund", "Refund dibuka", "Đang mở hoàn tiền"],
  "Released": ["Na-release na", "Sudah dicairkan", "Đã giải ngân"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type CauseStatusPhrase = keyof typeof CAUSE_STATUS_COPY;

export function causeStatusCopy(locale: string, status: CauseStatusPhrase): string {
  const row = CAUSE_STATUS_COPY[status];
  return locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : status;
}

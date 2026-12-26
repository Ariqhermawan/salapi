/** The history of one cause's money, as its organizer, its donors and the public read it: [Tagalog, Indonesian,
 *  Vietnamese]. On its own, so the profile does not carry the cause page's dictionary for one list. */
export const CAUSE_HISTORY_COPY = {
  "Loading…": ["Naglo-load…", "Memuat…", "Đang tải…"],
  "The history couldn't be loaded right now.": ["Hindi ma-load ang kasaysayan ngayon.", "Riwayatnya belum bisa dimuat sekarang.", "Hiện chưa tải được lịch sử."],
  "Try again": ["Subukan ulit", "Coba lagi", "Thử lại"],
  "{amount} withdrawn": ["{amount} na-withdraw", "{amount} ditarik", "Đã rút {amount}"],
  "Fees: Salapi 2% {salapi} · organizer {organizer}": ["Fees: Salapi 2% {salapi} · organizer {organizer}", "Biaya: Salapi 2% {salapi} · penggalang dana {organizer}", "Phí: Salapi 2% {salapi} · người tổ chức {organizer}"],
  "Fees: Salapi 2% {salapi} · {organizer} back to donors": ["Fees: Salapi 2% {salapi} · {organizer} ibabalik sa donors", "Biaya: Salapi 2% {salapi} · {organizer} kembali ke donatur", "Phí: Salapi 2% {salapi} · {organizer} trả lại người quyên góp"],
  "Fees: Salapi 2% {salapi}": ["Fees: Salapi 2% {salapi}", "Biaya: Salapi 2% {salapi}", "Phí: Salapi 2% {salapi}"],
  "The fees of this withdrawal can't be shown right now.": ["Hindi maipakita ang fees nito ngayon.", "Biaya penarikan ini belum bisa ditampilkan.", "Hiện chưa hiển thị được phí của lần rút này."],
  "{amount} on its way": ["{amount} papunta na", "{amount} dalam perjalanan", "{amount} đang chuyển"],
  "{amount} goes back to donors": ["Ibabalik sa mga donor ang {amount}", "{amount} kembali ke donatur", "{amount} được trả lại cho người quyên góp"],
  "Salapi stopped it before it reached the organizer": ["Itinigil ito ng Salapi bago umabot sa organizer", "Dihentikan Salapi sebelum sampai ke penggalang dana", "Salapi đã dừng lại trước khi đến tay người tổ chức"],
  "Has not arrived yet": ["Hindi pa dumarating", "Belum sampai", "Chưa đến nơi"],
  "{amount} moved to Personal": ["{amount} nailipat sa Personal", "{amount} dipindahkan ke Personal", "Đã chuyển {amount} sang Personal"],
  "{amount} fee paid to you": ["{amount} na fee, bayad na sa iyo", "Fee {amount} dibayarkan ke kamu", "Đã trả phí {amount} cho bạn"],
  "{amount} sent to your exchange": ["{amount} naipadala sa exchange mo", "{amount} dikirim ke exchange kamu", "Đã gửi {amount} đến sàn của bạn"],
  "Stage {n}": ["Stage {n}", "Tahap {n}", "Giai đoạn {n}"],
  "Receipt": ["Receipt", "Bukti transaksi", "Biên lai"],
  "Photos added": ["Na-add na ang photos", "Foto ditambahkan", "Đã thêm ảnh"],
  "These photos can't be shown right now.": ["Hindi maipakita ang photos na ito ngayon.", "Foto ini belum bisa ditampilkan.", "Hiện chưa hiển thị được các ảnh này."],
  "Show all {n}": ["Ipakita lahat ({n})", "Tampilkan semua ({n})", "Hiện tất cả ({n})"],
  "Open photo {n} of {total}": ["Buksan ang photo {n} sa {total}", "Buka foto {n} dari {total}", "Mở ảnh {n}/{total}"],
  "Photo {n} of {total}": ["Photo {n} sa {total}", "Foto {n} dari {total}", "Ảnh {n}/{total}"],
  "{n} of {total}": ["{n} sa {total}", "{n} dari {total}", "{n}/{total}"],
  "Close photos": ["Isara ang photos", "Tutup foto", "Đóng ảnh"],
  "Previous photo": ["Nakaraang photo", "Foto sebelumnya", "Ảnh trước"],
  "Next photo": ["Susunod na photo", "Foto berikutnya", "Ảnh tiếp theo"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type CauseHistoryPhrase = keyof typeof CAUSE_HISTORY_COPY;

export function causeHistoryCopy(locale: string) {
  const index = ["tl", "id", "vi"].indexOf(locale);
  return (phrase: CauseHistoryPhrase, vars: Record<string, string | number> = {}): string =>
    (index < 0 ? phrase : CAUSE_HISTORY_COPY[phrase][index]).replace(/\{(\w+)\}/g, (hole, key: string) => key in vars ? String(vars[key]) : hole);
}

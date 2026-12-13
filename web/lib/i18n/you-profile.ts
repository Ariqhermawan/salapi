import type { Locale } from "./config";

/** You as a profile (owner decision 14 Dec 2026, boards Y1v2 and Y3; not in source v4.2). English is the key; each row
 *  is [Tagalog, Indonesian, Vietnamese]. `{name}` holes are filled by `youCopy`. */
export const YOU_COPY = {
  "You": ["Ikaw", "Kamu", "Bạn"],
  "Settings": ["Mga Setting", "Pengaturan", "Cài đặt"],
  "Close": ["Isara", "Tutup", "Đóng"],
  "Followers": ["Followers", "Pengikut", "Người theo dõi"],
  "Following": ["Fina-follow", "Mengikuti", "Đang theo dõi"],
  "Causes supported": ["Cause na tinulungan", "Galang dana didukung", "Mục đã ủng hộ"],
  "Edit profile": ["I-edit ang profile", "Edit profil", "Sửa hồ sơ"],
  "Public view": ["Public view", "Tampilan publik", "Xem công khai"],
  "Share profile": ["I-share ang profile", "Bagikan profil", "Chia sẻ hồ sơ"],
  "Profile link copied": ["Nakopya ang link ng profile", "Link profil disalin", "Đã sao chép liên kết hồ sơ"],
  "Could not share. Try again.": ["Hindi ma-share. Subukan ulit.", "Gagal membagikan. Coba lagi.", "Chưa chia sẻ được. Thử lại nhé."],
  "Set a username to get a public profile.": ["Gumawa ng username para magkaroon ng public profile.", "Buat username dulu agar punya profil publik.", "Tạo tên người dùng để có hồ sơ công khai."],
  "Social links": ["Mga social link", "Tautan sosial", "Liên kết mạng xã hội"],
  "Add social links": ["Magdagdag ng social links", "Tambah tautan sosial", "Thêm liên kết mạng xã hội"],
  "Your giving": ["Ang iyong pagbibigay", "Donasimu", "Bạn đã ủng hộ"],
  "Only you": ["Ikaw lang", "Hanya kamu", "Chỉ bạn"],
  "On your profile": ["Nasa profile mo", "Di profilmu", "Trên hồ sơ của bạn"],
  "Given all time": ["Kabuuang naibigay", "Total donasi", "Tổng đã ủng hộ"],
  "Across {count} causes · since {month}": ["Sa {count} cause · mula {month}", "Di {count} galang dana · sejak {month}", "Cho {count} mục · từ {month}"],
  "Across 1 cause · since {month}": ["Sa 1 cause · mula {month}", "Di 1 galang dana · sejak {month}", "Cho 1 mục · từ {month}"],
  "Plus {amount} XLM from earlier causes": ["Dagdag ang {amount} XLM mula sa mga naunang cause", "Ditambah {amount} XLM dari galang dana sebelumnya", "Cộng thêm {amount} XLM từ các mục trước đây"],
  "This month": ["Ngayong buwan", "Bulan ini", "Tháng này"],
  "Tips given": ["Naibigay na tip", "Tip diberikan", "Tiền tip đã tặng"],
  "No gifts yet": ["Wala pang donasyon", "Belum ada donasi", "Chưa có khoản ủng hộ nào"],
  "Your giving can't be loaded right now.": ["Hindi ma-load ngayon ang iyong pagbibigay.", "Donasimu belum bisa dimuat sekarang.", "Chưa tải được thông tin ủng hộ của bạn."],
  "Show on my profile": ["Ipakita sa profile ko", "Tampilkan di profilku", "Hiện trên hồ sơ của tôi"],
  "Off by default. Turn on to let anyone who opens your profile see these totals.": ["Naka-off sa simula. I-on para makita ng sinumang magbukas ng profile mo ang mga total na ito.", "Mati secara bawaan. Nyalakan agar siapa pun yang membuka profilmu bisa melihat total ini.", "Mặc định tắt. Bật lên để bất kỳ ai mở hồ sơ của bạn đều thấy các tổng số này."],
  "Show your giving on your profile?": ["Ipakita ang iyong pagbibigay sa profile mo?", "Tampilkan donasimu di profil?", "Hiện thông tin ủng hộ trên hồ sơ của bạn?"],
  "Anyone who opens your profile will see these totals. You can turn this off any time.": ["Makikita ng sinumang magbukas ng profile mo ang mga total na ito. Puwede mo itong i-off kahit kailan.", "Siapa pun yang membuka profilmu akan melihat total ini. Kamu bisa mematikannya kapan saja.", "Bất kỳ ai mở hồ sơ của bạn sẽ thấy các tổng số này. Bạn có thể tắt bất cứ lúc nào."],
  "Shown": ["Ipinapakita", "Ditampilkan", "Được hiện"],
  "Total given, this month, tips and how many causes": ["Kabuuang naibigay, ngayong buwan, mga tip at ilang cause", "Total donasi, bulan ini, tip, dan jumlah galang dana", "Tổng đã ủng hộ, tháng này, tiền tip và số mục"],
  "Never shown": ["Hindi kailanman ipinapakita", "Tidak pernah ditampilkan", "Không bao giờ hiện"],
  "Each donation, sends, balance and wallet": ["Bawat donasyon, mga padala, balanse at wallet", "Tiap donasi, kiriman, saldo, dan wallet", "Từng khoản ủng hộ, khoản gửi, số dư và ví"],
  "Stellar Testnet": ["Stellar Testnet", "Stellar Testnet", "Stellar Testnet"],
  "Every transaction is public on the ledger, even when this is off": ["Pampubliko sa ledger ang bawat transaksyon, kahit naka-off ito", "Setiap transaksi tetap publik di ledger, walau ini mati", "Mọi giao dịch đều công khai trên sổ cái, kể cả khi tắt mục này"],
  "Not now": ["Hindi muna", "Nanti saja", "Để sau"],
  "Your giving is on your profile": ["Nasa profile mo na ang iyong pagbibigay", "Donasimu tampil di profilmu", "Thông tin ủng hộ đã hiện trên hồ sơ của bạn"],
  "Your giving is hidden from your profile": ["Nakatago na sa profile mo ang iyong pagbibigay", "Donasimu disembunyikan dari profilmu", "Thông tin ủng hộ đã ẩn khỏi hồ sơ của bạn"],
  "Could not save. Try again.": ["Hindi ma-save. Subukan ulit.", "Gagal menyimpan. Coba lagi.", "Chưa lưu được. Thử lại nhé."],
  "Giving": ["Pagbibigay", "Donasi", "Ủng hộ"],
  "@{handle} chose to show these totals.": ["Pinili ni @{handle} na ipakita ang mga total na ito.", "@{handle} memilih menampilkan total ini.", "@{handle} đã chọn hiện các tổng số này."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type YouPhrase = keyof typeof YOU_COPY;

export function youCopy(locale: Locale | string | undefined, phrase: YouPhrase, vars: Record<string, string | number> = {}): string {
  const row = YOU_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}

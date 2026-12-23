import type { Locale } from "./config";

/** Home's "Choose your username" popup (components/UsernameAtWork.tsx; Ariq picked mockup B, 23 Dec 2026). English is the
 *  key; each row is [Tagalog, Indonesian, Vietnamese]. Loaded with the popup, never with Home. */
export const AT_WORK_COPY = {
  "Choose your username": ["Piliin ang username mo", "Pilih username kamu", "Chọn tên người dùng của bạn"],
  "See where it shows up as you type.": ["Tingnan kung saan ito lalabas.", "Lihat di mana nama ini akan muncul.", "Xem tên này xuất hiện ở đâu khi bạn gõ."],
  // Allowed in a username, so the example link stays a real shape.
  "yourname": ["pangalanmo", "namakamu", "tencuaban"],
  "Checking…": ["Chine-check…", "Memeriksa…", "Đang kiểm tra…"],
  "Available": ["Puwedeng gamitin", "Bisa dipakai", "Dùng được"],
  "Taken. Try another.": ["May gumagamit na. Subukan ang iba.", "Sudah dipakai. Coba yang lain.", "Đã có người dùng. Hãy thử tên khác."],
  "You can't change it after you claim it.": ["Hindi na ito mapapalitan kapag na-claim na.", "Tidak bisa diganti setelah diklaim.", "Bạn không thể đổi tên sau khi đăng ký."],
  "Claiming…": ["Kine-claim…", "Mengklaim…", "Đang đăng ký…"],
  // The three places, marked as an example while it is typed and after the claim
  "Example": ["Halimbawa", "Contoh", "Ví dụ"],
  "A friend sends you money": ["Pinapadalhan ka ng pera ng kaibigan", "Teman mengirim uang ke kamu", "Bạn bè gửi tiền cho bạn"],
  "To @{name}": ["Para kay @{name}", "Ke @{name}", "Tới @{name}"],
  "No wallet address to copy or share.": ["Hindi na kailangan ng wallet address.", "Tanpa perlu alamat wallet.", "Không cần sao chép hay chia sẻ địa chỉ ví."],
  "You give to a cause": ["Nagbibigay ka sa isang cause", "Kamu berdonasi ke galang dana", "Bạn quyên góp cho một chiến dịch"],
  "LIVE": ["LIVE", "LIVE", "LIVE"],
  "gave {amount}": ["nagbigay ng {amount}", "memberi {amount}", "đã tặng {amount}"],
  "Show your name, or stay anonymous.": ["Ipakita ang name mo, o maging anonymous.", "Tampilkan namamu, atau tetap anonim.", "Hiện tên của bạn, hoặc ẩn danh."],
  "You share your page": ["Isine-share mo ang page mo", "Kamu membagikan halamanmu", "Bạn chia sẻ trang của mình"],
  "One link to your profile and your causes.": ["Isang link sa profile at mga cause mo.", "Satu tautan ke profil dan galang danamu.", "Một liên kết đến hồ sơ và chiến dịch của bạn."],
  // After the claim
  "View on Stellar Expert": ["Tingnan sa Stellar Expert", "Lihat di Stellar Expert", "Xem trên Stellar Expert"],
  "Transaction {hash}": ["Transaction {hash}", "Transaksi {hash}", "Giao dịch {hash}"],
  // The account had this name already, so no transaction was sent here: the link opens the contract that keeps every name.
  "Salapi's username registry": ["Username registry ng Salapi", "Daftar username Salapi", "Sổ đăng ký tên người dùng Salapi"],
  "Done": ["Tapos na", "Selesai", "Xong"],
} as const;

export type AtWorkPhrase = keyof typeof AT_WORK_COPY;

/** The phrase in `locale`, with `{name}`-style holes filled. English returns the key. */
export function atWorkCopy(locale: Locale | undefined, phrase: AtWorkPhrase, vars: Record<string, string> = {}): string {
  const row = AT_WORK_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => vars[key] ?? hole);
}

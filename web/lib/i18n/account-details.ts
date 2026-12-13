import type { Locale } from "./config";
// Account details (prototype You57 Account60): the four rows only. Photo controls live on You's account card.
const en = {
  title: "Account details", back: "Back", loading: "Loading your account…", retry: "Retry",
  guest: "Sign in to see and edit your account.", signIn: "Sign in", unavailable: "Your account details could not be loaded. Try again.", username: "Username",
  socials: "Social links", socialsHint: "Shown as buttons on your organizer page. Type a username or paste your profile link.",
  socialPlaceholder: "{site} username or link", socialInvalid: "That is not a {site} profile. Type the username or paste the profile link.",
  socialFailed: "Your links could not be saved. Try again.", socialSaved: "Saved. Your organizer page shows them now.", save: "Save",
};
type Copy = typeof en;
const copies: Record<Locale, Copy> = {
  en,
  id: {
    title: "Detail akun", back: "Kembali", loading: "Memuat akunmu…", retry: "Coba lagi",
    guest: "Masuk dulu untuk lihat dan ubah akunmu.", signIn: "Masuk", unavailable: "Detail akun gagal dimuat. Coba lagi.", username: "Username",
    socials: "Tautan sosial", socialsHint: "Tampil sebagai tombol di halaman penggalang danamu. Ketik username atau tempel link profilmu.",
    socialPlaceholder: "Username atau link {site}", socialInvalid: "Itu bukan profil {site}. Ketik username atau tempel link profilnya.",
    socialFailed: "Tautanmu gagal disimpan. Coba lagi.", socialSaved: "Tersimpan. Halaman penggalang danamu sudah menampilkannya.", save: "Simpan",
  },
  tl: {
    title: "Account details", back: "Bumalik", loading: "Nilo-load ang account mo…", retry: "Subukan ulit",
    guest: "Mag-sign in para makita at ma-edit ang account mo.", signIn: "Mag-sign in", unavailable: "Hindi ma-load ang account details mo. Subukan ulit.", username: "Username",
    socials: "Mga social link", socialsHint: "Lalabas bilang mga button sa organizer page mo. I-type ang username o i-paste ang link ng profile mo.",
    socialPlaceholder: "Username o link sa {site}", socialInvalid: "Hindi iyan profile sa {site}. I-type ang username o i-paste ang link ng profile.",
    socialFailed: "Hindi na-save ang mga link mo. Subukan ulit.", socialSaved: "Na-save. Makikita na ito sa organizer page mo.", save: "I-save",
  },
  vi: {
    title: "Chi tiết tài khoản", back: "Quay lại", loading: "Đang tải tài khoản…", retry: "Thử lại",
    guest: "Đăng nhập để xem và sửa tài khoản.", signIn: "Đăng nhập", unavailable: "Không thể tải chi tiết tài khoản. Vui lòng thử lại.", username: "Tên người dùng",
    socials: "Liên kết mạng xã hội", socialsHint: "Hiện thành nút trên trang người tổ chức của bạn. Nhập tên người dùng hoặc dán liên kết hồ sơ.",
    socialPlaceholder: "Tên người dùng hoặc liên kết {site}", socialInvalid: "Đó không phải hồ sơ {site}. Nhập tên người dùng hoặc dán liên kết hồ sơ.",
    socialFailed: "Không lưu được liên kết. Vui lòng thử lại.", socialSaved: "Đã lưu. Trang người tổ chức của bạn đã hiện các liên kết này.", save: "Lưu",
  },
};
export function accountDetailsCopy(locale: Locale): Copy { return copies[locale] ?? en; }

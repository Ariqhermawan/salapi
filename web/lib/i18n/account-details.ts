import type { Locale } from "./config";
// Account details (prototype You57 Account60): the four rows only. Photo controls live on You's account card.
const en = {
  title: "Account details", back: "Back", loading: "Loading your account…", retry: "Retry",
  guest: "Sign in to see and edit your account.", signIn: "Sign in", unavailable: "Your account details could not be loaded. Try again.", username: "Username",
};
type Copy = typeof en;
const copies: Record<Locale, Copy> = {
  en,
  id: {
    title: "Detail akun", back: "Kembali", loading: "Memuat akun Anda…", retry: "Coba lagi",
    guest: "Login untuk melihat dan mengubah akun Anda.", signIn: "Login", unavailable: "Detail akun gagal dimuat. Coba lagi.", username: "Username",
  },
  tl: {
    title: "Detalye ng account", back: "Bumalik", loading: "Nilo-load ang account…", retry: "Subukan muli",
    guest: "Mag-sign in upang makita at baguhin ang account.", signIn: "Mag-sign in", unavailable: "Hindi ma-load ang detalye ng account. Subukan muli.", username: "Username",
  },
  vi: {
    title: "Chi tiết tài khoản", back: "Quay lại", loading: "Đang tải tài khoản…", retry: "Thử lại",
    guest: "Đăng nhập để xem và sửa tài khoản.", signIn: "Đăng nhập", unavailable: "Không thể tải chi tiết tài khoản. Vui lòng thử lại.", username: "Tên người dùng",
  },
};
export function accountDetailsCopy(locale: Locale): Copy { return copies[locale] ?? en; }

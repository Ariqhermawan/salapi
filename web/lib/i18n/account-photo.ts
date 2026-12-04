import type { Locale } from "./config";

const en = {
  title: "Profile photo", description: "Other people see this photo wherever you appear in Salapi: transfer receipts, Send, causes you organize and donations you show your @username on. Your Google photo is used until you choose one.",
  upload: "Choose a photo", restore: "Use Google photo", remove: "Remove photo", cancel: "Cancel", edit: "Change profile photo",
  saving: "Saving photo…", saved: "Profile photo saved.", restored: "Your Google photo is shown again.", removed: "Photo removed. People now see your initials.",
  hint: "JPEG, PNG or WebP, up to 512 KB. Images are resized and location metadata is removed.",
  alt: "Your profile photo", retry: "Retry", unavailable: "Account photo could not be loaded. Try again.",
  unauthenticated: "Sign in to change your account photo.", account_changed: "Your account changed. Reload before changing the photo.",
  invalid_file: "Choose a valid, still JPEG, PNG or WebP image up to 512 KB.",
  storage_unavailable: "Photo storage is unavailable or not configured. Your previous photo has not been changed.",
  save_failed: "The photo change could not be confirmed. Reload to check your account before trying again.",
  google_unavailable: "This account has no Google photo to restore.",
};
type PhotoCopy = typeof en;
const copies: Record<Locale, PhotoCopy> = {
  en,
  id: {
    title: "Foto profil", description: "Orang lain melihat foto ini di mana pun Anda muncul di Salapi: bukti transfer, Kirim, galang dana yang Anda selenggarakan, dan donasi yang menampilkan @username Anda. Foto Google dipakai sampai Anda memilih foto.",
    upload: "Pilih foto", restore: "Pakai foto Google", remove: "Hapus foto", cancel: "Batal", edit: "Ganti foto profil",
    saving: "Menyimpan foto…", saved: "Foto profil tersimpan.", restored: "Foto Google Anda ditampilkan lagi.", removed: "Foto dihapus. Orang lain kini melihat inisial Anda.",
    hint: "JPEG, PNG atau WebP, maksimal 512 KB. Ukuran foto disesuaikan dan metadata lokasi dihapus.",
    alt: "Foto profil Anda", retry: "Coba lagi", unavailable: "Foto akun tidak dapat dimuat. Silakan coba lagi.",
    unauthenticated: "Masuk untuk mengganti foto akun.", account_changed: "Akun Anda berubah. Muat ulang sebelum mengganti foto.",
    invalid_file: "Pilih foto JPEG, PNG atau WebP yang valid, tidak bergerak, maksimal 512 KB.",
    storage_unavailable: "Penyimpanan foto tidak tersedia atau belum dikonfigurasi. Foto sebelumnya tidak diubah.",
    save_failed: "Perubahan foto belum dapat dikonfirmasi. Muat ulang untuk memeriksa akun sebelum mencoba lagi.",
    google_unavailable: "Akun ini tidak memiliki foto Google untuk dipulihkan.",
  },
  tl: {
    title: "Larawan ng profile", description: "Nakikita ng ibang tao ang larawang ito saanman ka lumabas sa Salapi: mga resibo ng transfer, Send, mga cause na inoorganisa mo at mga donasyong nagpapakita ng @username mo. Ang larawan mo sa Google ang gamit hangga't wala kang pinipili.",
    upload: "Pumili ng larawan", restore: "Gamitin ang larawan sa Google", remove: "Alisin ang larawan", cancel: "Kanselahin", edit: "Palitan ang larawan ng profile",
    saving: "Sine-save ang larawan…", saved: "Na-save ang larawan ng profile.", restored: "Ipinapakita ulit ang larawan mo sa Google.", removed: "Inalis ang larawan. Initials mo na ang nakikita ng iba.",
    hint: "JPEG, PNG o WebP, hanggang 512 KB. Inaayos ang laki at inaalis ang metadata ng lokasyon.",
    alt: "Larawan ng iyong profile", retry: "Subukan muli", unavailable: "Hindi ma-load ang larawan. Subukan muli.",
    unauthenticated: "Mag-sign in para palitan ang larawan ng account.", account_changed: "Nagbago ang account. I-reload bago palitan ang larawan.",
    invalid_file: "Pumili ng wastong JPEG, PNG o WebP na hindi gumagalaw, hanggang 512 KB.",
    storage_unavailable: "Hindi available o hindi pa naka-configure ang storage. Hindi nabago ang dating larawan.",
    save_failed: "Hindi makumpirma ang pagbabago. I-reload para suriin ang account bago subukan muli.",
    google_unavailable: "Walang larawan sa Google na maibabalik para sa account na ito.",
  },
  vi: {
    title: "Ảnh hồ sơ", description: "Người khác thấy ảnh này ở mọi nơi bạn xuất hiện trên Salapi: biên nhận chuyển tiền, Gửi, các mục gây quỹ bạn tổ chức và các khoản quyên góp hiện @username của bạn. Ảnh Google được dùng cho đến khi bạn chọn ảnh.",
    upload: "Chọn ảnh", restore: "Dùng ảnh Google", remove: "Xóa ảnh", cancel: "Hủy", edit: "Đổi ảnh hồ sơ",
    saving: "Đang lưu ảnh…", saved: "Đã lưu ảnh hồ sơ.", restored: "Ảnh Google của bạn được hiển thị lại.", removed: "Đã xóa ảnh. Mọi người giờ thấy chữ viết tắt tên bạn.",
    hint: "JPEG, PNG hoặc WebP, tối đa 512 KB. Ảnh được đổi kích thước và xóa siêu dữ liệu vị trí.",
    alt: "Ảnh hồ sơ của bạn", retry: "Thử lại", unavailable: "Không thể tải ảnh tài khoản. Vui lòng thử lại.",
    unauthenticated: "Đăng nhập để đổi ảnh tài khoản.", account_changed: "Tài khoản đã thay đổi. Tải lại trước khi đổi ảnh.",
    invalid_file: "Chọn ảnh JPEG, PNG hoặc WebP hợp lệ, không động, tối đa 512 KB.",
    storage_unavailable: "Bộ nhớ ảnh không khả dụng hoặc chưa được cấu hình. Ảnh trước chưa thay đổi.",
    save_failed: "Chưa thể xác nhận thay đổi. Tải lại để kiểm tra tài khoản trước khi thử lại.",
    google_unavailable: "Tài khoản này không có ảnh Google để khôi phục.",
  },
};
export function accountPhotoCopy(locale: Locale) { return copies[locale] ?? en; }

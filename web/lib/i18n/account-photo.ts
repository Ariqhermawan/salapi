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
    title: "Foto profil", description: "Foto ini terlihat oleh orang lain di mana pun kamu muncul di Salapi: bukti transfer, Kirim, galang dana yang kamu buat, dan donasi yang menampilkan @username kamu. Sebelum kamu pilih foto, Salapi pakai foto Google kamu.",
    upload: "Pilih foto", restore: "Pakai foto Google", remove: "Hapus foto", cancel: "Batal", edit: "Ganti foto profil",
    saving: "Menyimpan foto…", saved: "Foto profil tersimpan.", restored: "Foto Google kamu dipakai lagi.", removed: "Foto dihapus. Sekarang orang lain melihat inisial kamu.",
    hint: "JPEG, PNG atau WebP, maks. 512 KB. Ukuran foto disesuaikan dan data lokasinya dihapus.",
    alt: "Foto profil kamu", retry: "Coba lagi", unavailable: "Foto akun gagal dimuat. Coba lagi, ya.",
    unauthenticated: "Masuk dulu untuk ganti foto akun.", account_changed: "Akun kamu berubah. Muat ulang dulu sebelum ganti foto.",
    invalid_file: "Pilih foto JPEG, PNG atau WebP yang valid, bukan animasi, maks. 512 KB.",
    storage_unavailable: "Penyimpanan foto belum tersedia atau belum diatur. Foto lama kamu tidak berubah.",
    save_failed: "Perubahan foto belum bisa dikonfirmasi. Muat ulang untuk cek akun kamu sebelum coba lagi.",
    google_unavailable: "Akun ini tidak punya foto Google untuk dipakai lagi.",
  },
  tl: {
    title: "Profile photo mo", description: "Makikita ng iba ang photo na ito saan ka man lumabas sa Salapi: mga resibo ng transfer, Send, mga cause na inoorganisa mo at mga donasyong may @username mo. Google photo mo muna ang gagamitin hangga't wala kang pinipili.",
    upload: "Pumili ng photo", restore: "Gamitin ang Google photo", remove: "Alisin ang photo", cancel: "Cancel", edit: "Palitan ang profile photo",
    saving: "Sine-save ang photo…", saved: "Na-save na ang profile photo.", restored: "Google photo mo na ulit ang makikita.", removed: "Inalis na ang photo. Initials mo na ang makikita ng iba.",
    hint: "JPEG, PNG o WebP, hanggang 512 KB. Ina-adjust ang size at tinatanggal ang location metadata.",
    alt: "Ang profile photo mo", retry: "Subukan ulit", unavailable: "Hindi ma-load ang photo. Subukan ulit.",
    unauthenticated: "Mag-sign in para palitan ang photo ng account.", account_changed: "Nagbago ang account mo. I-reload muna bago palitan ang photo.",
    invalid_file: "Pumili ng valid na JPEG, PNG o WebP na hindi animated, hanggang 512 KB.",
    storage_unavailable: "Hindi available o hindi pa naka-set up ang photo storage. Hindi nagbago ang dati mong photo.",
    save_failed: "Hindi makumpirma ang pagpalit ng photo. I-reload para i-check ang account mo bago subukan ulit.",
    google_unavailable: "Walang Google photo na maibabalik sa account na ito.",
  },
  vi: {
    title: "Ảnh đại diện", description: "Mọi người sẽ thấy ảnh này ở mọi nơi bạn xuất hiện trên Salapi: biên nhận chuyển tiền, Gửi, các mục đích bạn tổ chức và các khoản quyên góp có hiện @username của bạn. Salapi dùng ảnh Google của bạn cho đến khi bạn chọn ảnh khác.",
    upload: "Chọn ảnh", restore: "Dùng ảnh Google", remove: "Xóa ảnh", cancel: "Hủy", edit: "Đổi ảnh đại diện",
    saving: "Đang lưu ảnh…", saved: "Đã lưu ảnh đại diện.", restored: "Đã dùng lại ảnh Google của bạn.", removed: "Đã xóa ảnh. Giờ mọi người sẽ thấy chữ cái đầu tên bạn.",
    hint: "JPEG, PNG hoặc WebP, tối đa 512 KB. Ảnh sẽ được thu nhỏ và xóa thông tin vị trí.",
    alt: "Ảnh đại diện của bạn", retry: "Thử lại", unavailable: "Không tải được ảnh tài khoản. Vui lòng thử lại.",
    unauthenticated: "Đăng nhập để đổi ảnh tài khoản.", account_changed: "Tài khoản đã thay đổi. Vui lòng tải lại trước khi đổi ảnh.",
    invalid_file: "Chọn ảnh JPEG, PNG hoặc WebP hợp lệ, ảnh tĩnh, tối đa 512 KB.",
    storage_unavailable: "Chưa thể lưu ảnh vì bộ nhớ ảnh chưa sẵn sàng hoặc chưa được thiết lập. Ảnh cũ của bạn vẫn giữ nguyên.",
    save_failed: "Chưa xác nhận được việc đổi ảnh. Vui lòng tải lại để kiểm tra tài khoản trước khi thử lại.",
    google_unavailable: "Tài khoản này không có ảnh Google để dùng lại.",
  },
};
export function accountPhotoCopy(locale: Locale) { return copies[locale] ?? en; }

import type { Locale } from "./config";

// You, Account details, Security, pickers, feedback and KYC words added for v4.2 parity (You57,
// Verify63, FeedbackSheet). Order: en, tl, id, vi.
const rows = {
  account: ["Account", "Account", "Akun", "Tài khoản"],
  currency: ["Currency", "Currency", "Mata uang", "Tiền tệ"],
  language: ["Language", "Wika", "Bahasa", "Ngôn ngữ"],
  signOutQuestion: ["Sign out?", "Mag-sign out?", "Keluar?", "Đăng xuất?"],
  cancel: ["Cancel", "Kanselahin", "Batal", "Hủy"],
  signedOut: ["Signed out", "Naka-sign out ka na", "Kamu sudah keluar", "Đã đăng xuất"],
  copyAddressFailed: ["Couldn't copy the address", "Hindi makopya ang address", "Alamat tidak bisa disalin", "Không thể sao chép địa chỉ"],
  // Account details (Account60).
  walletAddress: ["Wallet address", "Wallet address", "Alamat wallet", "Địa chỉ ví"],
  claim: ["Claim", "I-claim", "Klaim", "Nhận"],
  limits: ["Limits", "Mga limitasyon", "Batas", "Hạn mức"],
  levelZero: ["Level 0", "Level 0", "Level 0", "Cấp 0"],
  invitedBy: ["Invited by", "Inimbitahan ni", "Diundang oleh", "Được mời bởi"],
  joinedVia: ["Joined via", "Sumali sa pamamagitan ng", "Bergabung lewat", "Tham gia qua"],
  // Security (Security59).
  security: ["Security", "Seguridad", "Keamanan", "Bảo mật"],
  faceId: ["Face ID", "Face ID", "Face ID", "Face ID"],
  passcode: ["Passcode", "Passcode", "Kode sandi", "Mật mã"],
  hideBalance: ["Hide balance", "Itago ang balanse", "Sembunyikan saldo", "Ẩn số dư"],
  hideBalanceSub: ["Masks your balance on Home", "Itinatago ang balanse mo sa Home", "Menyamarkan saldo di Beranda", "Che số dư trên Trang chủ"],
  notAvailable: ["Not available", "Hindi available", "Belum tersedia", "Chưa có"],
  faceIdSub: ["Biometric sign-in is not supported in this web app", "Hindi suportado ang biometric sign-in sa web app na ito", "Masuk dengan biometrik belum didukung di aplikasi web ini", "Ứng dụng web này chưa hỗ trợ đăng nhập sinh trắc học"],
  passcodeSub: ["An app passcode is not available yet", "Hindi pa available ang passcode ng app", "Kode sandi aplikasi belum tersedia", "Chưa có mật mã cho ứng dụng"],
  securityNote: ["Your wallet is managed by Salapi. Hiding the balance is a display preference; it does not lock the app or change wallet access.", "Pinamamahalaan ng Salapi ang wallet mo. Display preference lang ang pagtatago ng balanse; hindi nito nila-lock ang app o binabago ang access sa wallet.", "Wallet-mu dikelola Salapi. Menyembunyikan saldo hanya preferensi tampilan; tidak mengunci aplikasi atau mengubah akses wallet.", "Ví của bạn do Salapi quản lý. Ẩn số dư chỉ là tùy chọn hiển thị; không khóa ứng dụng hay thay đổi quyền truy cập ví."],
  signInSecurity: ["Sign in to change your security settings.", "Mag-sign in para baguhin ang security settings mo.", "Masuk untuk mengubah pengaturan keamanan.", "Đăng nhập để thay đổi cài đặt bảo mật."],
  signIn: ["Sign in", "Mag-sign in", "Masuk", "Đăng nhập"],
  checking: ["Checking your account…", "Sinusuri ang account mo…", "Memeriksa akunmu…", "Đang kiểm tra tài khoản…"],
  // Pickers (Language61, Currency62).
  languageNotReady: ["This language is not ready yet, so Salapi stays in English. Your choice is saved.", "Hindi pa handa ang wikang ito, kaya mananatiling English ang Salapi. Naka-save ang pinili mo.", "Bahasa ini belum siap, jadi Salapi tetap memakai bahasa Inggris. Pilihanmu disimpan.", "Ngôn ngữ này chưa sẵn sàng nên Salapi vẫn dùng tiếng Anh. Lựa chọn của bạn đã được lưu."],
  currencyAuto: ["Default (US Dollar)", "Default (US Dollar)", "Bawaan (Dolar AS)", "Mặc định (Đô la Mỹ)"],
  // Feedback (FeedbackSheet).
  feedbackKinds: ["Kind of feedback", "Uri ng feedback", "Jenis masukan", "Loại phản hồi"],
  rateFirst: ["Tap a star first", "Pumili muna ng bituin", "Pilih bintang dulu", "Hãy chọn sao trước"],
  ratePoor: ["Poor", "Hindi maganda", "Buruk", "Tệ"],
  rateNeedsWork: ["Needs work", "Kailangang ayusin", "Perlu perbaikan", "Cần cải thiện"],
  rateFine: ["Fine", "Ayos lang", "Cukup", "Tạm được"],
  rateGood: ["Good", "Maganda", "Bagus", "Tốt"],
  rateLove: ["Love it", "Gustong-gusto ko", "Suka sekali", "Rất thích"],
  askBug: ["What went wrong?", "Ano ang nagkamali?", "Apa yang salah?", "Đã xảy ra lỗi gì?"],
  hintBug: ["What were you doing, and what happened? The more detail, the faster we find it.", "Ano ang ginagawa mo, at ano ang nangyari? Mas maraming detalye, mas mabilis namin itong mahahanap.", "Apa yang sedang kamu lakukan, dan apa yang terjadi? Makin detail, makin cepat kami temukan.", "Bạn đang làm gì và điều gì đã xảy ra? Càng chi tiết, chúng tôi càng tìm ra nhanh."],
  askIdea: ["What is your idea?", "Ano ang ideya mo?", "Apa idemu?", "Ý tưởng của bạn là gì?"],
  hintIdea: ["What would make Salapi better for you? We read every one.", "Ano ang makakabuti pa sa Salapi para sa iyo? Binabasa namin ang bawat isa.", "Apa yang bisa membuat Salapi lebih baik untukmu? Kami membaca semuanya.", "Điều gì sẽ giúp Salapi tốt hơn cho bạn? Chúng tôi đọc từng ý kiến."],
  askRate: ["Tell us why", "Sabihin kung bakit", "Ceritakan alasannya", "Hãy cho chúng tôi biết lý do"],
  hintRate: ["A few words on why you picked that rating (optional)", "Ilang salita kung bakit iyon ang rating mo (opsyonal)", "Beberapa kata tentang alasan nilai itu (opsional)", "Vài lời về lý do bạn chọn mức đánh giá đó (không bắt buộc)"],
  techInfo: ["Technical info is sent along, so we can find the problem", "Kasama sa ipapadala ang technical info para mahanap namin ang problema", "Info teknis ikut dikirim agar kami bisa menemukan masalahnya", "Thông tin kỹ thuật được gửi kèm để chúng tôi tìm ra vấn đề"],
  techVersion: ["App version", "Bersyon ng app", "Versi aplikasi", "Phiên bản ứng dụng"],
  techScreen: ["Screen", "Screen", "Layar", "Màn hình"],
  techLanguage: ["Language", "Wika", "Bahasa", "Ngôn ngữ"],
  techDisplay: ["Display", "Display", "Tampilan", "Hiển thị"],
  send: ["Send", "Ipadala", "Kirim", "Gửi"],
  // KYC (Verify63).
  tierLadder: ["Tier ladder", "Mga level", "Tingkatan level", "Các cấp"],
  tierLadderSub: ["What each tier would unlock", "Ano ang mabubuksan ng bawat level", "Apa yang dibuka tiap level", "Mỗi cấp sẽ mở khóa những gì"],
  whatYouSend: ["What you send", "Ang ipapadala mo", "Yang kamu kirim", "Những gì bạn gửi"],
  sendDocument: ["Document", "Dokumento", "Dokumen", "Giấy tờ"],
  sendDocumentValue: ["A government ID, captured in the Sumsub step", "Isang government ID, kinukuha sa Sumsub step", "Kartu identitas resmi, diambil di langkah Sumsub", "Giấy tờ tùy thân, chụp trong bước Sumsub"],
  sendCompanyDocument: ["Registration document, captured in the Sumsub step", "Registration document, kinukuha sa Sumsub step", "Dokumen pendaftaran, diambil di langkah Sumsub", "Giấy đăng ký, chụp trong bước Sumsub"],
  sendSelfie: ["Selfie", "Selfie", "Swafoto", "Ảnh selfie"],
  sendSelfieValue: ["1 photo, in the Sumsub step", "1 photo, sa Sumsub step", "1 foto, di langkah Sumsub", "1 ảnh, trong bước Sumsub"],
  sendRepresentative: ["Representative", "Kinatawan", "Perwakilan", "Người đại diện"],
  sendRepresentativeValue: ["The person who signs, in the Sumsub step", "Ang taong pipirma, sa Sumsub step", "Orang yang menandatangani, di langkah Sumsub", "Người ký, trong bước Sumsub"],
} as const satisfies Record<string, readonly [string, string, string, string]>;

export type AccountParityKey = keyof typeof rows;
const index: Record<Locale, number> = { en: 0, tl: 1, id: 2, vi: 3 };
const COPY = Object.fromEntries(Object.entries(index).map(([locale, i]) =>
  [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[i]]))])) as Record<Locale, Record<AccountParityKey, string>>;

export function accountParityCopy(locale: Locale): Readonly<Record<AccountParityKey, string>> {
  return COPY[locale] ?? COPY.en;
}

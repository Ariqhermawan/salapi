import type { Locale } from "./config";

// You, Account details, Security, pickers, feedback and KYC words added for v4.2 parity (You57,
// Verify63, FeedbackSheet). Order: en, tl, id, vi.
const rows = {
  account: ["Account", "Account", "Akun", "Tài khoản"],
  currency: ["Currency", "Currency", "Mata uang", "Tiền tệ"],
  language: ["Language", "Wika", "Bahasa", "Ngôn ngữ"],
  signOutQuestion: ["Sign out?", "Mag-sign out?", "Keluar?", "Đăng xuất?"],
  cancel: ["Cancel", "Cancel", "Batal", "Hủy"],
  signedOut: ["Signed out", "Naka-sign out ka na", "Kamu sudah keluar", "Đã đăng xuất"],
  copyAddressFailed: ["Couldn't copy the address", "Hindi makopya ang address", "Alamat gagal disalin", "Không sao chép được địa chỉ"],
  // Settings: the owner's own receipts as a file (app/api/receipts/export).
  receipts: ["Download receipts", "I-download ang receipts", "Unduh bukti transaksi", "Tải xuống biên lai"],
  // Not in the file: a withdrawal from the person's own balance, and a Send from before its receipts were saved (17 Dec 2026).
  receiptsSub: ["Saved receipts for Send, tips and causes (CSV)", "Mga na-save na receipt ng Send, tip at fundraiser (CSV)", "Bukti tersimpan untuk Kirim, tip, dan galang dana (CSV)", "Biên lai đã lưu cho gửi tiền, tip và mục đích gây quỹ (CSV)"],
  receiptsSaving: ["Preparing your file…", "Inihahanda ang file mo…", "Menyiapkan file…", "Đang chuẩn bị tệp…"],
  receiptsFailed: ["Could not download your receipts. Try again.", "Hindi ma-download ang receipts mo. Subukan ulit.", "Bukti transaksi gagal diunduh. Coba lagi.", "Chưa tải xuống được biên lai. Hãy thử lại."],
  // Account details (Account60).
  walletAddress: ["Wallet address", "Wallet address", "Alamat wallet", "Địa chỉ ví"],
  claim: ["Claim", "I-claim", "Klaim", "Nhận"],
  limits: ["Limits", "Mga limit", "Batas", "Hạn mức"],
  levelZero: ["Level 0", "Level 0", "Level 0", "Cấp 0"],
  invitedBy: ["Invited by", "Inimbitahan ni", "Diundang oleh", "Được mời bởi"],
  joinedVia: ["Joined via", "Sumali gamit ang", "Bergabung lewat", "Tham gia qua"],
  // Security (Security59).
  security: ["Security", "Security", "Keamanan", "Bảo mật"],
  faceId: ["Face ID", "Face ID", "Face ID", "Face ID"],
  passcode: ["Passcode", "Passcode", "Kode sandi", "Mật mã"],
  hideBalance: ["Hide balance", "Itago ang balance", "Sembunyikan saldo", "Ẩn số dư"],
  hideBalanceSub: ["Masks your balance on Home", "Itinatago ang balance mo sa Home", "Saldo kamu disamarkan di Beranda", "Che số dư trên Trang chủ"],
  notAvailable: ["Not available", "Hindi available", "Belum tersedia", "Chưa có"],
  faceIdSub: ["Biometric sign-in is not supported in this web app", "Hindi pa supported ang biometric sign-in sa web app na ito", "Masuk pakai biometrik belum bisa di aplikasi web ini", "Ứng dụng web này chưa hỗ trợ đăng nhập sinh trắc học"],
  passcodeSub: ["An app passcode is not available yet", "Wala pang passcode para sa app", "Kode sandi aplikasi belum tersedia", "Ứng dụng chưa có mật mã"],
  securityNote: ["Your wallet is managed by Salapi. Hiding the balance is a display preference; it does not lock the app or change wallet access.", "Salapi ang nagma-manage ng wallet mo. Display setting lang ang pagtago ng balance; hindi nito nila-lock ang app o binabago ang access sa wallet.", "Wallet kamu dikelola Salapi. Sembunyikan saldo cuma mengubah tampilan; aplikasi tidak terkunci dan akses wallet tidak berubah.", "Ví của bạn do Salapi quản lý. Ẩn số dư chỉ thay đổi cách hiển thị, không khóa ứng dụng hay thay đổi quyền truy cập ví."],
  signInSecurity: ["Sign in to change your security settings.", "Mag-sign in para baguhin ang security settings mo.", "Masuk dulu untuk mengubah pengaturan keamanan.", "Đăng nhập để thay đổi cài đặt bảo mật."],
  signIn: ["Sign in", "Mag-sign in", "Masuk", "Đăng nhập"],
  checking: ["Checking your account…", "Sinusuri ang account mo…", "Mengecek akun kamu…", "Đang kiểm tra tài khoản…"],
  // Pickers (Language61, Currency62).
  currencyAuto: ["Default (US Dollar)", "Default (US Dollar)", "Default (Dolar AS)", "Mặc định (Đô la Mỹ)"],
  // Feedback (FeedbackSheet).
  feedbackKinds: ["Kind of feedback", "Uri ng feedback", "Jenis masukan", "Loại phản hồi"],
  rateFirst: ["Tap a star first", "Pumili muna ng star", "Pilih bintangnya dulu", "Chọn số sao trước nhé"],
  ratePoor: ["Poor", "Pangit", "Jelek", "Tệ"],
  rateNeedsWork: ["Needs work", "Kulang pa", "Masih kurang", "Cần cải thiện"],
  rateFine: ["Fine", "Okay lang", "Lumayan", "Tạm được"],
  rateGood: ["Good", "Maganda", "Bagus", "Tốt"],
  rateLove: ["Love it", "Gustong-gusto ko", "Suka banget", "Rất thích"],
  askBug: ["What went wrong?", "Ano ang nagka-problema?", "Ada masalah apa?", "Bạn gặp lỗi gì?"],
  hintBug: ["What were you doing, and what happened? The more detail, the faster we find it.", "Ano ang ginagawa mo, at ano ang nangyari? Mas detalyado, mas mabilis namin itong mahahanap.", "Kamu lagi ngapain, dan apa yang terjadi? Makin detail, makin cepat kami menemukannya.", "Bạn đang làm gì và chuyện gì đã xảy ra? Càng chi tiết, chúng tôi càng tìm ra lỗi nhanh."],
  askIdea: ["What is your idea?", "Ano ang ideya mo?", "Apa ide kamu?", "Bạn có ý tưởng gì?"],
  hintIdea: ["What would make Salapi better for you? We read every one.", "Ano pa ang magpapaganda sa Salapi para sa iyo? Binabasa namin lahat.", "Apa yang bikin Salapi lebih baik buat kamu? Kami baca semuanya.", "Điều gì sẽ giúp Salapi tốt hơn cho bạn? Chúng tôi đọc hết mọi góp ý."],
  askRate: ["Tell us why", "Sabihin sa amin kung bakit", "Ceritakan alasannya", "Cho chúng tôi biết lý do nhé"],
  hintRate: ["A few words on why you picked that rating (optional)", "Ilang salita kung bakit ito ang rating mo (optional)", "Ceritakan singkat kenapa kamu pilih nilai itu (opsional)", "Vài lời về lý do bạn chọn mức đánh giá đó (không bắt buộc)"],
  techInfo: ["Technical info is sent along, so we can find the problem", "Kasama ang technical info para mahanap namin ang problema", "Info teknis ikut dikirim supaya kami bisa menemukan masalahnya", "Thông tin kỹ thuật được gửi kèm để chúng tôi tìm ra vấn đề"],
  techVersion: ["App version", "Version ng app", "Versi aplikasi", "Phiên bản ứng dụng"],
  techScreen: ["Screen", "Screen", "Layar", "Màn hình"],
  techLanguage: ["Language", "Wika", "Bahasa", "Ngôn ngữ"],
  techDisplay: ["Display", "Display", "Tampilan", "Hiển thị"],
  send: ["Send", "Ipadala", "Kirim", "Gửi"],
  // KYC (Verify63).
  tierLadder: ["Tier ladder", "Mga level", "Daftar level", "Các cấp"],
  tierLadderSub: ["What each tier would unlock", "Ano ang mabubuksan ng bawat level", "Yang terbuka di tiap level", "Mỗi cấp sẽ mở khóa những gì"],
  whatYouSend: ["What you send", "Ang ipapadala mo", "Yang kamu kirim", "Những gì bạn gửi"],
  sendDocument: ["Document", "Dokumento", "Dokumen", "Giấy tờ"],
  sendDocumentValue: ["A photo of your ID card", "Photo ng ID card mo", "Foto kartu identitasmu", "Ảnh giấy tờ tùy thân"],
  sendCompanyDocument: ["Proof of registration", "Patunay ng rehistrasyon", "Bukti pendaftaran", "Giấy đăng ký"],
  sendSelfie: ["Selfie", "Selfie", "Selfie", "Ảnh selfie"],
  sendSelfieValue: ["1 photo of your face", "1 photo ng mukha mo", "1 foto wajahmu", "1 ảnh khuôn mặt bạn"],
  sendRepresentative: ["Representative", "Kinatawan", "Perwakilan", "Người đại diện"],
  sendRepresentativeValue: ["The person who signs", "Ang pipirma", "Penanda tangan", "Người ký"],
} as const satisfies Record<string, readonly [string, string, string, string]>;

export type AccountParityKey = keyof typeof rows;
const index: Record<Locale, number> = { en: 0, tl: 1, id: 2, vi: 3 };
const COPY = Object.fromEntries(Object.entries(index).map(([locale, i]) =>
  [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[i]]))])) as Record<Locale, Record<AccountParityKey, string>>;

export function accountParityCopy(locale: Locale): Readonly<Record<AccountParityKey, string>> {
  return COPY[locale] ?? COPY.en;
}

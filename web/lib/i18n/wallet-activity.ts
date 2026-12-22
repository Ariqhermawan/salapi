import type { Locale } from "./config";

const copy = {
  today: ["Today", "Ngayong araw", "Hari ini", "Hôm nay"],
  yesterday: ["Yesterday", "Kahapon", "Kemarin", "Hôm qua"],
  autoUpdates: ["Updates automatically while this page is open.", "Kusang nag-a-update habang bukas ang page na ito.", "Diperbarui otomatis saat halaman ini terbuka.", "Tự động cập nhật khi trang này đang mở."],
  updating: ["Checking for new transfers…", "Tinitingnan kung may bagong transfer…", "Mengecek transfer baru…", "Đang kiểm tra giao dịch mới…"],
  checking: ["Checking your latest activity…", "Tinitingnan ang latest na aktibidad mo…", "Mengecek aktivitas terbaru kamu…", "Đang kiểm tra hoạt động mới nhất…"],
  signedOut: ["Confirmed XLM and verified USDC transfers appear here for your saved Testnet wallet.", "Dito lalabas ang confirmed na XLM at verified na USDC transfer ng naka-save mong Testnet wallet.", "Transfer XLM yang terkonfirmasi dan USDC yang terverifikasi di wallet Testnet kamu akan muncul di sini.", "Giao dịch XLM đã xác nhận và USDC đã xác minh của ví Testnet đã lưu sẽ hiện ở đây."],
  confirmed: ["XLM and Circle-issued Testnet USDC only. Testnet tokens have no monetary value.", "XLM at Testnet USDC na galing sa Circle lang. Hindi totoong pera ang Testnet tokens.", "Hanya XLM dan USDC Testnet dari Circle. Token Testnet bukan uang sungguhan.", "Chỉ gồm XLM và USDC Testnet do Circle phát hành. Token Testnet không phải tiền thật."],
  // A viewer whose money is USDC sees no XLM (owner decision, 7 Dec 2026): the same notes without naming XLM.
  confirmedUsdc: ["Circle-issued Testnet USDC and your earlier Testnet transfers. Testnet tokens have no monetary value.", "Testnet USDC na galing sa Circle at ang mga nauna mong Testnet transfer. Hindi totoong pera ang Testnet tokens.", "USDC Testnet dari Circle dan transfer Testnet kamu sebelumnya. Token Testnet bukan uang sungguhan.", "USDC Testnet do Circle phát hành và các giao dịch Testnet trước đây của bạn. Token Testnet không phải tiền thật."],
  empty: ["No activity yet", "Wala pang aktibidad", "Belum ada aktivitas", "Chưa có hoạt động"],
  activityTitle: ["Your activity", "Iyong aktibidad", "Aktivitas kamu", "Hoạt động của bạn"],
  moneyAppears: ["Money you add, send or give shows up here.", "Dito lalabas ang perang ita-top up, ise-send o ido-donate mo.", "Uang yang kamu isi, kirim, atau donasikan akan muncul di sini.", "Tiền bạn nạp, gửi hoặc quyên góp sẽ hiện ở đây."],
  addMoney: ["Add money", "Mag-top up", "Isi saldo", "Nạp tiền"],
  archiveDisclosure: ["These receipts are from an earlier deployment, not the current contract state.", "Galing sa lumang deployment ang mga receipt na ito, hindi sa kasalukuyang contract.", "Bukti transaksi ini dari deployment sebelumnya, bukan dari status kontrak sekarang.", "Các biên nhận này thuộc phiên bản triển khai trước, không phản ánh trạng thái hợp đồng hiện tại."],
  // Public proof: the four records the team picks (owner decision, 22 Dec 2026). Amounts read from Horizon that day.
  proofRelease: ["Cause paid out: $50.22 to the recipient", "Na-release sa cause: $50.22 para sa recipient", "Galang dana cair: $50.22 untuk penerima", "Đã giải ngân: $50.22 cho người nhận"],
  proofReleaseNote: ["20 Dec 2026 · $0.54 to the Vault, $0.54 to Salapi", "20 Dis 2026 · $0.54 sa Vault, $0.54 sa Salapi", "20 Des 2026 · $0.54 untuk Vault, $0.54 untuk Salapi", "20/12/2026 · $0.54 cho Vault, $0.54 cho Salapi"],
  proofFee: ["Organizer fee claimed: $2.70", "Kinuhang organizer fee: $2.70", "Bagian penggalang dana diklaim: $2.70", "Phí người tổ chức đã nhận: $2.70"],
  proofFeeNote: ["20 Dec 2026 · in its own transaction", "20 Dis 2026 · sa sarili nitong transaction", "20 Des 2026 · di transaksinya sendiri", "20/12/2026 · trong giao dịch riêng"],
  proofCause: ["Cause contract", "Cause contract", "Kontrak galang dana", "Hợp đồng gây quỹ"],
  proofCauseNote: ["Holds donations to new causes on Testnet", "Hawak ang mga donasyon sa bagong cause sa Testnet", "Menyimpan donasi galang dana baru di Testnet", "Giữ tiền quyên góp cho mục đích mới trên Testnet"],
  proofVault: ["Disaster Vault contract", "Disaster Vault contract", "Kontrak Disaster Vault", "Hợp đồng Disaster Vault"],
  proofVaultNote: ["Holds the shared pool on Testnet", "Hawak ang shared pool sa Testnet", "Menyimpan dana bersama di Testnet", "Giữ quỹ chung trên Testnet"],
  opensExplorer: ["Opens the Stellar explorer in a new tab", "Bubukas ang Stellar explorer sa bagong tab", "Membuka explorer Stellar di tab baru", "Mở trình khám phá Stellar trong tab mới"],
  howSalapiWorks: ["How Salapi works", "Paano gumagana ang Salapi", "Cara kerja Salapi", "Cách Salapi hoạt động"],
  emptyPage: ["No XLM or verified USDC transfers on this page.", "Walang XLM o verified na USDC transfer sa page na ito.", "Tidak ada transfer XLM atau USDC terverifikasi di halaman ini.", "Trang này chưa có giao dịch XLM hoặc USDC đã xác minh."],
  emptyPageUsdc: ["No verified transfers on this page.", "Walang verified na transfer sa page na ito.", "Tidak ada transfer terverifikasi di halaman ini.", "Trang này chưa có giao dịch đã xác minh."],
  sent: ["Sent {asset}", "Nagpadala ng {asset}", "Mengirim {asset}", "Đã gửi {asset}"],
  received: ["Received {asset}", "Nakatanggap ng {asset}", "Menerima {asset}", "Đã nhận {asset}"],
  "campaign-donation": ["Cause donation", "Donasyon sa fundraiser", "Donasi galang dana", "Đóng góp cho mục đích"],
  "campaign-refund": ["Donation refunded", "Na-refund na donasyon", "Donasi dikembalikan", "Đã hoàn tiền quyên góp"],
  "campaign-payout": ["Cause payout", "Payout ng fundraiser", "Pencairan galang dana", "Giải ngân mục đích"],
  "arisan-funding": ["Arisan contribution", "Ambag sa Arisan", "Setoran arisan", "Đóng góp Arisan"],
  "arisan-win": ["Arisan winnings", "Panalo sa Arisan", "Dapat arisan", "Tiền thắng Arisan"],
  "arisan-refund": ["Arisan refund", "Refund ng Arisan", "Pengembalian arisan", "Hoàn tiền Arisan"],
  "paluwagan-funding": ["Paluwagan contribution", "Ambag sa Paluwagan", "Setoran paluwagan", "Đóng góp Paluwagan"],
  "paluwagan-payout": ["Paluwagan payout", "Payout ng Paluwagan", "Pencairan paluwagan", "Chi trả Paluwagan"],
  "disaster-contribution": ["Disaster Vault contribution", "Ambag sa Disaster Vault", "Kontribusi Disaster Vault", "Đóng góp Disaster Vault"],
  "disaster-payout": ["Disaster Vault payout", "Payout ng Disaster Vault", "Pencairan Disaster Vault", "Chi trả Disaster Vault"],
  "savings-deposit": ["Savings deposit", "Deposit sa savings", "Setoran tabungan", "Gửi tiết kiệm"],
  "savings-withdrawal": ["Savings withdrawal", "Withdraw mula sa savings", "Penarikan tabungan", "Rút tiết kiệm"],
  "wallet-withdrawal": ["Wallet withdrawal", "Withdraw mula sa wallet", "Penarikan dari wallet", "Rút khỏi ví"],
  campaignName: ["Cause #{id}", "Fundraiser #{id}", "Galang dana #{id}", "Mục đích gây quỹ #{id}"],
  recurringCampaignName: ["Recurring cause #{id}", "Recurring na fundraiser #{id}", "Galang dana berulang #{id}", "Mục đích gây quỹ định kỳ #{id}"],
  arisanName: ["Room #{id} · Arisan / Paluwagan", "Room #{id} · Arisan / Paluwagan", "Room #{id} · Arisan / Paluwagan", "Phòng #{id} · Arisan / Paluwagan"],
  arisanPool: ["Arisan / Paluwagan", "Arisan / Paluwagan", "Arisan / Paluwagan", "Arisan / Paluwagan"],
  disasterPool: ["Shared disaster relief pool", "Shared pool para sa disaster relief", "Pool bersama untuk bantuan bencana", "Quỹ chung cứu trợ thiên tai"],
  savingsPool: ["Smart Savings", "Smart Savings", "Smart Savings", "Smart Savings"],
  contractWallet: ["Stellar contract", "Stellar contract", "Kontrak Stellar", "Hợp đồng Stellar"],
  purpose: ["Purpose", "Layunin", "Tujuan", "Mục đích"],
  viewPurpose: ["View cause or vault", "Tingnan ang fundraiser o vault", "Lihat galang dana atau vault", "Xem mục đích gây quỹ hoặc quỹ"],
  amount: ["Token amount", "Token amount", "Jumlah token", "Số lượng token"],
  units: ["Exact token units (7 decimals)", "Eksaktong token units (7 decimals)", "Unit token persis (7 desimal)", "Đơn vị token chính xác (7 chữ số thập phân)"],
  issuer: ["Verified issuer", "Verified issuer", "Issuer terverifikasi", "Nhà phát hành đã xác minh"],
  contract: ["Stellar Asset Contract", "Stellar Asset Contract", "Stellar Asset Contract", "Stellar Asset Contract"],
  fee: ["Network fee", "Network fee", "Biaya jaringan", "Phí mạng"],
  feePayer: ["Fee payer", "Nagbayad ng fee", "Pembayar biaya", "Người trả phí"],
  paidByYou: ["Paid by your wallet", "Binayaran ng wallet mo", "Dibayar dari wallet kamu", "Ví của bạn đã trả"],
  paidByOther: ["Paid by another wallet", "Binayaran ng ibang wallet", "Dibayar dari wallet lain", "Ví khác đã trả"],
  feeUnavailable: ["Network fee unavailable", "Hindi available ang network fee", "Biaya jaringan belum tersedia", "Chưa có phí mạng"],
  feeScope: ["This is the total fee for the transaction, not a fee per movement. It includes Soroban resource charges after refunds, where applicable.", "Ito ang kabuuang fee ng transaction, hindi fee kada galaw. Kasama na rito ang Soroban resource charges pagkatapos ng refund, kung meron.", "Ini total biaya untuk seluruh transaksi, bukan per perpindahan dana. Sudah termasuk biaya resource Soroban setelah refund, kalau ada.", "Đây là tổng phí của cả giao dịch, không tính riêng cho từng lần chuyển. Đã gồm phí tài nguyên Soroban sau khi hoàn phí (nếu có)."],
  feeMissing: ["The fee receipt could not be loaded. No zero fee or payer is assumed.", "Hindi ma-load ang fee receipt. Hindi namin ipinapalagay na zero ang fee o kung sino ang nagbayad.", "Bukti biaya belum bisa dimuat. Kami tidak menganggap biayanya nol atau menebak siapa yang membayar.", "Không tải được biên nhận phí. Chúng tôi không mặc định phí bằng 0 hay đoán người trả phí."],
  feeBump: ["Fee-bump transaction", "Fee-bump transaction", "Transaksi fee-bump", "Giao dịch fee-bump"],
  feeReceipt: ["View network fee receipt", "Tingnan ang network fee receipt", "Lihat bukti biaya jaringan", "Xem biên nhận phí mạng"],
  sender: ["Sender", "Nagpadala", "Pengirim", "Người gửi"],
  recipient: ["Recipient", "Tatanggap", "Penerima", "Người nhận"],
  contractRoutingId: ["Contract routing ID", "Contract routing ID", "ID routing kontrak", "ID định tuyến hợp đồng"],
  you: ["You", "Ikaw", "Kamu", "Bạn"],
  wallet: ["Stellar wallet", "Stellar wallet", "Wallet Stellar", "Ví Stellar"],
  from: ["From {name}", "Mula kay {name}", "Dari {name}", "Từ {name}"],
  to: ["To {name}", "Para kay {name}", "Ke {name}", "Đến {name}"],
  fromLabel: ["From", "Mula sa", "Dari", "Từ"],
  toLabel: ["To", "Para sa", "Ke", "Đến"],
  photo: ["Profile photo of {name}", "Profile photo ni {name}", "Foto profil {name}", "Ảnh đại diện của {name}"],
  equivalent: ["USDC estimate", "Estimate sa USDC", "Estimasi USDC", "Ước tính theo USDC"],
  quoteUnavailable: ["USDC equivalent unavailable", "Hindi available ang katumbas na USDC", "Estimasi USDC belum tersedia", "Chưa có giá trị tương đương USDC"],
  quoteFresh: ["Price updated {time}", "Presyo as of {time}", "Harga diperbarui {time}", "Giá cập nhật {time}"],
  quoteStale: ["Older price {time}", "Lumang presyo {time}", "Harga sebelumnya {time}", "Giá cũ {time}"],
  equivalentScope: ["Current XLM/USDC market estimate, not a historical receipt value or token conversion. The actual transferred asset remains XLM. Testnet tokens have no monetary value.", "Estimate ito batay sa kasalukuyang XLM/USDC market, hindi ang halaga noong transaction o token conversion. XLM pa rin ang talagang nailipat. Hindi totoong pera ang Testnet tokens.", "Ini estimasi harga pasar XLM/USDC saat ini, bukan nilai saat transaksi terjadi atau konversi token. Aset yang benar-benar ditransfer tetap XLM. Token Testnet bukan uang sungguhan.", "Đây là ước tính theo giá thị trường XLM/USDC hiện tại, không phải giá trị tại thời điểm giao dịch hay quy đổi token. Tài sản thực sự được chuyển vẫn là XLM. Token Testnet không phải tiền thật."],
  // PR-13, for a viewer whose money is USDC: earlier XLM rows read their dollars at the time of each transaction, never
  // today's price, and never their XLM (owner decision, 7 Dec 2026). The note names no XLM, not even for the fee.
  valueAtTimeScope: ["Earlier Testnet transfers show their dollar value at the time of each transaction: the price on Salapi's own receipt, or the market price in that hour. Never today's price. A transfer with no price from that time shows \"Value unavailable\". Testnet tokens have no monetary value.", "Naka-display ang mga lumang Testnet transfer sa dollar value noong oras ng bawat transaction: ang presyo sa sariling receipt ng Salapi, o ang market price sa oras na iyon. Hindi kailanman ang presyo ngayon. Kapag walang presyo mula sa oras na iyon, \"Hindi available ang halaga\" ang lalabas. Hindi totoong pera ang Testnet tokens.", "Transfer Testnet sebelumnya ditampilkan dengan nilai dolar saat transaksi itu terjadi: harga dari bukti transaksi Salapi, atau harga pasar di jam tersebut. Bukan harga hari ini. Kalau tidak ada harga dari waktu itu, akan tampil \"Nilai tidak tersedia\". Token Testnet bukan uang sungguhan.", "Các giao dịch Testnet trước đây hiển thị giá trị bằng đô la tại thời điểm của từng giao dịch: giá trên biên nhận của chính Salapi, hoặc giá thị trường trong giờ đó. Không bao giờ dùng giá hôm nay. Giao dịch không có giá tại thời điểm đó hiển thị \"Chưa có giá trị\". Token Testnet không phải tiền thật."],  attribution: ["Price data by", "Price data mula sa", "Data harga dari", "Dữ liệu giá từ"],
  historyDetails: ["About prices, photos and receipts", "Tungkol sa presyo, photo at receipt", "Tentang harga, foto, dan bukti", "Về giá, ảnh và biên nhận"],
  viewDetails: ["Transaction details", "Transaction details", "Detail transaksi", "Chi tiết giao dịch"],
  receiptClose: ["Close transaction details", "Isara ang transaction details", "Tutup detail transaksi", "Đóng chi tiết giao dịch"],
  recordedOnStellar: ["Recorded on Stellar", "Naitala sa Stellar", "Tercatat di Stellar", "Đã ghi trên Stellar"],
  onChainDetails: ["On-chain details", "On-chain details", "Detail on-chain", "Chi tiết on-chain"],
  onChainDetailsHint: ["Full wallet addresses and exact token units", "Buong wallet address at eksaktong token units", "Alamat wallet lengkap dan unit token persis", "Địa chỉ ví đầy đủ và đơn vị token chính xác"],
  marketEstimate: ["Market estimate", "Market estimate", "Estimasi pasar", "Ước tính thị trường"],
  amountReceived: ["Amount received", "Amount na natanggap", "Jumlah yang diterima", "Số tiền đã nhận"],
  amountSent: ["Amount sent", "Amount na ipinadala", "Jumlah yang dikirim", "Số tiền đã gửi"],
  viewCampaign: ["View cause", "Tingnan ang fundraiser", "Lihat galang dana", "Xem mục đích"],
  copyHash: ["Copy transaction hash", "Kopyahin ang transaction hash", "Salin hash transaksi", "Sao chép mã băm giao dịch"],
  hashCopied: ["Transaction hash copied", "Nakopya na ang transaction hash", "Hash transaksi berhasil disalin", "Đã sao chép mã băm giao dịch"],
  hashCopyFailed: ["Could not copy transaction hash", "Hindi makopya ang transaction hash", "Gagal menyalin hash transaksi", "Không thể sao chép mã băm giao dịch"],
  testnetDisclaimer: ["Testnet tokens have no monetary value.", "Hindi totoong pera ang Testnet tokens.", "Token Testnet bukan uang sungguhan.", "Token Testnet không phải tiền thật."],
  hideDetails: ["Hide details", "Itago ang detalye", "Tutup detail", "Ẩn chi tiết"],
  quoteStaleShort: ["Older price", "Lumang presyo", "Harga sebelumnya", "Giá cũ"],
  identityScope: ["Handles are verified on Stellar. A Salapi account shows its profile photo; other wallets use initials or a wallet icon.", "Verified sa Stellar ang mga handle. May profile photo ang Salapi account; initials o wallet icon naman ang sa ibang wallet.", "Handle diverifikasi di Stellar. Akun Salapi tampil dengan foto profilnya, sedangkan wallet lain pakai inisial atau ikon wallet.", "Tên người dùng được xác minh trên Stellar. Tài khoản Salapi hiện ảnh đại diện; ví khác hiện chữ cái đầu hoặc biểu tượng ví."],
  activityFilters: ["Filter activity", "I-filter ang activity", "Filter aktivitas", "Lọc hoạt động"],
  filterAll: ["All", "Lahat", "Semua", "Tất cả"],
  filterDonated: ["Donated", "Nag-donate", "Donasi", "Đã quyên góp"],
  filterSent: ["Sent", "Ipinadala", "Terkirim", "Đã gửi"],
  filterReceived: ["Received", "Natanggap", "Diterima", "Đã nhận"],
  filterTopup: ["Top up", "Nag-top up", "Isi saldo", "Nạp tiền"],
  filterWithdraw: ["Withdraw", "Nag-withdraw", "Penarikan", "Đã rút"],
  noFilteredActivity: ["No transfers in this category yet.", "Wala pang transfer sa kategoryang ito.", "Belum ada transfer di kategori ini.", "Chưa có giao dịch trong danh mục này."],
  noDonations: ["No donations yet", "Wala pang donasyon", "Belum ada donasi", "Chưa có khoản quyên góp nào"],
  nothingSent: ["Nothing sent yet", "Wala pang naipadala", "Belum ada yang dikirim", "Chưa gửi gì"],
  nothingReceived: ["Nothing received yet", "Wala pang natanggap", "Belum ada yang diterima", "Chưa nhận gì"],
  noTopups: ["No top ups yet", "Wala pang top up", "Belum ada isi saldo", "Chưa có lần nạp tiền nào"],
  noWithdrawals: ["No withdrawals yet", "Wala pang withdrawal", "Belum ada penarikan", "Chưa có khoản rút nào"],
  showAllActivity: ["Show all activity", "Ipakita ang lahat ng activity", "Tampilkan semua aktivitas", "Hiện tất cả hoạt động"],
  // Spoken form of a sub-cent amount ("< $0.01") on an Activity card.
  lessThan: ["less than {amount}", "mas mababa sa {amount}", "kurang dari {amount}", "dưới {amount}"],
} as const;

export function activityCopy(locale: Locale | undefined) {
  const index = locale === "tl" ? 1 : locale === "id" ? 2 : locale === "vi" ? 3 : 0;
  return (key: keyof typeof copy, variables?: Record<string, string>) => copy[key][index].replace(/\{(\w+)\}/g, (match, name: string) => variables?.[name] ?? match);
}

/** "Today", "Yesterday" or "Dec 11" in `timeZone` (the host's zone when none is given; the server passes the viewer's,
 *  lib/time-zone.ts, so its text is the phone's). */
export function activityDayLabel(value: string, locale: Locale, now = new Date(), timeZone?: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const dayOf = (at: Date) => {
    const part = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(at).map(({ type, value: text }) => [type, text]));
    return `${part.year}-${part.month}-${part.day}`;
  };
  const day = dayOf(date);
  const today = dayOf(now);
  const index = locale === "tl" ? 1 : locale === "id" ? 2 : locale === "vi" ? 3 : 0;
  if (day === today) return copy.today[index];
  const [year, month, dayOfMonth] = today.split("-").map(Number);
  if (day === new Date(Date.UTC(year, month - 1, dayOfMonth - 1)).toISOString().slice(0, 10)) return copy.yesterday[index];
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}),
  }).format(date);
}

/** One number format in every language, as the amounts beside it (source, en-US). */
export function activityEstimateLabel(amount: number) {
  const precision = amount > 0 && amount < 0.01
    ? { maximumSignificantDigits: 2 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return new Intl.NumberFormat("en-US", precision).format(amount);
}

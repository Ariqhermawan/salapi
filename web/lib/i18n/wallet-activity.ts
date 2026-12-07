import type { Locale } from "./config";

const copy = {
  today: ["Today", "Ngayong araw", "Hari ini", "Hôm nay"],
  yesterday: ["Yesterday", "Kahapon", "Kemarin", "Hôm qua"],
  autoUpdates: ["Updates automatically while this page is open.", "Awtomatikong ina-update habang bukas ang pahinang ito.", "Diperbarui otomatis saat halaman ini terbuka.", "Tự động cập nhật khi trang này đang mở."],
  updating: ["Checking for new transfers…", "Sinusuri ang mga bagong transfer…", "Memeriksa transfer baru…", "Đang kiểm tra giao dịch mới…"],
  checking: ["Checking your latest activity…", "Sinusuri ang pinakabagong aktibidad…", "Memeriksa aktivitas terbaru…", "Đang kiểm tra hoạt động mới nhất…"],
  signedOut: ["Confirmed XLM and verified USDC transfers appear here for your saved Testnet wallet.", "Dito makikita ang nakumpirmang XLM at verified USDC transfer ng naka-save na Testnet wallet.", "Transfer XLM dan USDC terverifikasi muncul di sini untuk wallet Testnet kamu.", "Giao dịch XLM và USDC đã xác minh của ví Testnet đã lưu hiển thị tại đây."],
  confirmed: ["XLM and Circle-issued Testnet USDC only. Testnet tokens have no monetary value.", "XLM at Circle-issued Testnet USDC lang. Walang halagang pera ang Testnet tokens.", "Hanya XLM dan USDC Testnet dari Circle. Token Testnet tidak bernilai uang.", "Chỉ XLM và USDC Testnet do Circle phát hành. Token Testnet không có giá trị tiền tệ."],
  // A viewer whose money is USDC sees no XLM (owner decision, 7 Dec 2026): the same notes without naming XLM.
  confirmedUsdc: ["Circle-issued Testnet USDC and your earlier Testnet transfers. Testnet tokens have no monetary value.", "Circle-issued na Testnet USDC at ang mga nauna mong Testnet transfer. Walang halagang pera ang Testnet tokens.", "USDC Testnet dari Circle dan transfer Testnet kamu sebelumnya. Token Testnet tidak bernilai uang.", "USDC Testnet do Circle phát hành và các giao dịch Testnet trước đây của bạn. Token Testnet không có giá trị tiền tệ."],
  empty: ["No activity yet", "Wala pang aktibidad", "Belum ada aktivitas", "Chưa có hoạt động"],
  activityTitle: ["Your activity", "Iyong aktibidad", "Aktivitas kamu", "Hoạt động của bạn"],
  moneyAppears: ["Money you add, send or give shows up here.", "Dito lalabas ang perang idadagdag, ipapadala o ibibigay mo.", "Uang yang kamu isi, kirim, atau donasikan akan muncul di sini.", "Tiền bạn nạp, gửi hoặc quyên góp sẽ hiển thị tại đây."],
  addMoney: ["Add money", "Magdagdag ng pera", "Isi saldo", "Nạp tiền"],
  archiveDisclosure: ["These receipts are from an earlier deployment, not the current contract state.", "Mula sa deployment noon ang mga resibong ito, hindi sa kasalukuyang contract.", "Bukti ini berasal dari deployment sebelumnya, bukan keadaan kontrak saat ini.", "Các biên nhận này thuộc bản triển khai trước, không phải trạng thái hợp đồng hiện tại."],
  howSalapiWorks: ["How Salapi works", "Paano gumagana ang Salapi", "Cara kerja Salapi", "Cách Salapi hoạt động"],
  emptyPage: ["No XLM or verified USDC transfers on this page.", "Walang XLM o verified USDC transfer sa pahinang ito.", "Tidak ada transfer XLM atau USDC terverifikasi di halaman ini.", "Không có giao dịch XLM hoặc USDC đã xác minh trên trang này."],
  emptyPageUsdc: ["No verified transfers on this page.", "Walang verified na transfer sa pahinang ito.", "Tidak ada transfer terverifikasi di halaman ini.", "Không có giao dịch đã xác minh trên trang này."],
  sent: ["Sent {asset}", "Nagpadala ng {asset}", "Mengirim {asset}", "Đã gửi {asset}"],
  received: ["Received {asset}", "Nakatanggap ng {asset}", "Menerima {asset}", "Đã nhận {asset}"],
  "campaign-donation": ["Cause donation", "Donasyon sa fundraiser", "Donasi galang dana", "Đóng góp cho mục đích"],
  "campaign-refund": ["Donation refunded", "Ibinalik na donasyon", "Pengembalian donasi", "Hoàn quyên góp"],
  "campaign-payout": ["Cause payout", "Payout ng fundraiser", "Pencairan galang dana", "Giải ngân mục đích"],
  "arisan-funding": ["Arisan contribution", "Ambag sa Arisan", "Setoran arisan", "Đóng góp Arisan"],
  "arisan-win": ["Arisan winnings", "Panalo sa Arisan", "Menang arisan", "Tiền thắng Arisan"],
  "arisan-refund": ["Arisan refund", "Refund ng Arisan", "Pengembalian arisan", "Hoàn tiền Arisan"],
  "paluwagan-funding": ["Paluwagan contribution", "Ambag sa Paluwagan", "Setoran paluwagan", "Đóng góp Paluwagan"],
  "paluwagan-payout": ["Paluwagan payout", "Payout ng Paluwagan", "Pencairan paluwagan", "Chi trả Paluwagan"],
  "disaster-contribution": ["Disaster Vault contribution", "Ambag sa Disaster Vault", "Kontribusi Disaster Vault", "Đóng góp Disaster Vault"],
  "disaster-payout": ["Disaster Vault payout", "Payout ng Disaster Vault", "Pencairan Disaster Vault", "Chi trả Disaster Vault"],
  "savings-deposit": ["Savings deposit", "Deposito sa savings", "Setoran tabungan", "Gửi tiết kiệm"],
  "savings-withdrawal": ["Savings withdrawal", "Withdrawal sa savings", "Penarikan tabungan", "Rút tiết kiệm"],
  "wallet-withdrawal": ["Wallet withdrawal", "Pag-withdraw sa wallet", "Penarikan dari wallet", "Rút khỏi ví"],
  campaignName: ["Cause #{id}", "Fundraiser #{id}", "Galang dana #{id}", "Mục đích gây quỹ #{id}"],
  recurringCampaignName: ["Recurring cause #{id}", "Paulit-ulit na fundraiser #{id}", "Galang dana berulang #{id}", "Mục đích gây quỹ định kỳ #{id}"],
  arisanName: ["Room #{id} · Arisan / Paluwagan", "Room #{id} · Arisan / Paluwagan", "Room #{id} · Arisan / Paluwagan", "Phòng #{id} · Arisan / Paluwagan"],
  arisanPool: ["Arisan / Paluwagan", "Arisan / Paluwagan", "Arisan / Paluwagan", "Arisan / Paluwagan"],
  disasterPool: ["Shared disaster relief pool", "Shared pool para sa disaster relief", "Pool bersama untuk bantuan bencana", "Quỹ chung cứu trợ thiên tai"],
  savingsPool: ["Smart Savings", "Smart Savings", "Smart Savings", "Smart Savings"],
  contractWallet: ["Stellar contract", "Stellar contract", "Kontrak Stellar", "Hợp đồng Stellar"],
  purpose: ["Purpose", "Layunin", "Tujuan", "Mục đích"],
  viewPurpose: ["View cause or vault", "Tingnan ang fundraiser o vault", "Lihat galang dana atau vault", "Xem mục đích gây quỹ hoặc kho quỹ"],
  amount: ["Token amount", "Halaga ng token", "Jumlah token", "Số lượng token"],
  units: ["Exact token units (7 decimals)", "Eksaktong token units (7 decimal)", "Unit token persis (7 desimal)", "Đơn vị token chính xác (7 chữ số thập phân)"],
  issuer: ["Verified issuer", "Verified issuer", "Issuer terverifikasi", "Nhà phát hành đã xác minh"],
  contract: ["Stellar Asset Contract", "Stellar Asset Contract", "Stellar Asset Contract", "Stellar Asset Contract"],
  fee: ["Network fee", "Network fee", "Biaya jaringan", "Phí mạng"],
  feePayer: ["Fee payer", "Nagbayad ng fee", "Pembayar biaya", "Người trả phí"],
  paidByYou: ["Paid by your wallet", "Binayaran ng iyong wallet", "Dibayar wallet kamu", "Ví của bạn trả"],
  paidByOther: ["Paid by another wallet", "Binayaran ng ibang wallet", "Dibayar wallet lain", "Ví khác trả"],
  feeUnavailable: ["Network fee unavailable", "Hindi available ang network fee", "Biaya jaringan belum tersedia", "Chưa có phí mạng"],
  feeScope: ["This is the total fee for the transaction, not a fee per movement. It includes Soroban resource charges after refunds, where applicable.", "Kabuuang fee ito ng transaksyon, hindi fee bawat movement. Kasama ang Soroban resources matapos ang refund kung naaangkop.", "Ini total biaya transaksi, bukan biaya tiap perpindahan. Termasuk biaya resource Soroban setelah refund jika berlaku.", "Đây là tổng phí giao dịch, không phải phí mỗi chuyển động. Bao gồm phí tài nguyên Soroban sau hoàn phí nếu có."],
  feeMissing: ["The fee receipt could not be loaded. No zero fee or payer is assumed.", "Hindi mabasa ang fee receipt. Walang ipinapalagay na zero fee o nagbayad.", "Bukti biaya belum dapat dimuat. Tidak diasumsikan biaya nol atau siapa pembayarnya.", "Không tải được biên nhận phí. Không giả định phí bằng 0 hoặc người trả."],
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
  photo: ["Profile photo of {name}", "Larawan ng profile ni {name}", "Foto profil {name}", "Ảnh hồ sơ của {name}"],
  equivalent: ["USDC estimate", "Tantiyang halaga sa USDC", "Estimasi USDC", "Ước tính theo USDC"],
  quoteUnavailable: ["USDC equivalent unavailable", "Hindi available ang katumbas na USDC", "Nilai setara USDC belum tersedia", "Chưa có giá trị tương đương USDC"],
  quoteFresh: ["Price updated {time}", "Na-update ang presyo {time}", "Harga diperbarui {time}", "Giá cập nhật {time}"],
  quoteStale: ["Older price {time}", "Lumang presyo {time}", "Harga sebelumnya {time}", "Giá cũ {time}"],
  equivalentScope: ["Current XLM/USDC market estimate, not a historical receipt value or token conversion. The actual transferred asset remains XLM. Testnet tokens have no monetary value.", "Kasalukuyang XLM/USDC market estimate, hindi dating halaga ng receipt o token conversion. XLM pa rin ang aktuwal na nailipat. Walang halagang pera ang Testnet tokens.", "Estimasi pasar XLM/USDC saat ini, bukan nilai historis bukti atau konversi token. Aset yang benar-benar ditransfer tetap XLM. Token Testnet tidak bernilai uang.", "Ước tính thị trường XLM/USDC hiện tại, không phải giá trị lịch sử hoặc chuyển đổi token. Tài sản thực chuyển vẫn là XLM. Token Testnet không có giá trị tiền tệ."],
  // PR-13, for a viewer whose money is USDC: earlier XLM rows read their dollars at the time of each transaction, never
  // today's price, and never their XLM (owner decision, 7 Dec 2026). The note names no XLM, not even for the fee.
  valueAtTimeScope: ["Earlier Testnet transfers show their dollar value at the time of each transaction: the price on Salapi's own receipt, or the market price in that hour. Never today's price. A transfer with no price from that time shows \"Value unavailable\". Testnet tokens have no monetary value.", "Ipinapakita ng mga naunang Testnet transfer ang halaga nito sa dolyar noong oras ng bawat transaksyon: ang presyo sa sariling receipt ng Salapi, o ang presyo sa merkado sa oras na iyon. Hindi kailanman ang presyo ngayon. \"Hindi available ang halaga\" ang ipinapakita ng transfer na walang presyo mula sa oras na iyon. Walang halagang pera ang Testnet tokens.", "Transfer Testnet sebelumnya menampilkan nilai dolarnya pada saat setiap transaksi: harga di bukti Salapi sendiri, atau harga pasar pada jam itu. Tidak pernah harga hari ini. Transfer tanpa harga dari saat itu menampilkan \"Nilai tidak tersedia\". Token Testnet tidak bernilai uang.", "Các giao dịch Testnet trước đây hiển thị giá trị bằng đô la tại thời điểm của từng giao dịch: giá trên biên nhận của chính Salapi, hoặc giá thị trường trong giờ đó. Không bao giờ dùng giá hôm nay. Giao dịch không có giá tại thời điểm đó hiển thị \"Chưa có giá trị\". Token Testnet không có giá trị tiền tệ."],  attribution: ["Price data by", "Data ng presyo mula sa", "Data harga dari", "Dữ liệu giá từ"],
  historyDetails: ["About prices, photos and receipts", "Tungkol sa presyo, larawan at receipt", "Tentang harga, foto, dan bukti", "Về giá, ảnh và biên nhận"],
  viewDetails: ["Transaction details", "Detalye ng transaksyon", "Detail transaksi", "Chi tiết giao dịch"],
  receiptClose: ["Close transaction details", "Isara ang detalye ng transaksyon", "Tutup detail transaksi", "Đóng chi tiết giao dịch"],
  recordedOnStellar: ["Recorded on Stellar", "Naitala sa Stellar", "Tercatat di Stellar", "Đã ghi trên Stellar"],
  onChainDetails: ["On-chain details", "Mga detalye sa chain", "Detail on-chain", "Chi tiết trên chuỗi"],
  onChainDetailsHint: ["Full wallet addresses and exact token units", "Buong wallet address at eksaktong token units", "Alamat wallet lengkap dan unit token persis", "Địa chỉ ví đầy đủ và đơn vị token chính xác"],
  marketEstimate: ["Market estimate", "Tantiya sa merkado", "Estimasi pasar", "Ước tính thị trường"],
  amountReceived: ["Amount received", "Halagang natanggap", "Jumlah diterima", "Số lượng đã nhận"],
  amountSent: ["Amount sent", "Halagang ipinadala", "Jumlah dikirim", "Số lượng đã gửi"],
  viewCampaign: ["View cause", "Tingnan ang fundraiser", "Lihat galang dana", "Xem mục đích"],
  copyHash: ["Copy transaction hash", "Kopyahin ang hash ng transaksyon", "Salin hash transaksi", "Sao chép mã băm giao dịch"],
  hashCopied: ["Transaction hash copied", "Nakopya ang hash ng transaksyon", "Hash transaksi disalin", "Đã sao chép mã băm giao dịch"],
  hashCopyFailed: ["Could not copy transaction hash", "Hindi nakopya ang hash ng transaksyon", "Hash transaksi gagal disalin", "Không thể sao chép mã băm giao dịch"],
  testnetDisclaimer: ["Testnet tokens have no monetary value.", "Walang halagang pera ang Testnet tokens.", "Token Testnet tidak bernilai uang.", "Token Testnet không có giá trị tiền tệ."],
  hideDetails: ["Hide details", "Itago ang detalye", "Tutup detail", "Ẩn chi tiết"],
  quoteStaleShort: ["Older price", "Lumang presyo", "Harga sebelumnya", "Giá cũ"],
  identityScope: ["Handles are verified on Stellar. A Salapi account shows its profile photo; other wallets use initials or a wallet icon.", "Verified sa Stellar ang mga handle. Ipinapakita ng Salapi account ang larawan ng profile nito; initials o wallet icon para sa ibang wallet.", "Handle diverifikasi di Stellar. Akun Salapi menampilkan foto profilnya; wallet lain memakai inisial atau ikon wallet.", "Tên được xác minh trên Stellar. Tài khoản Salapi hiển thị ảnh hồ sơ; ví khác dùng chữ cái hoặc biểu tượng ví."],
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
  noTopups: ["No top ups yet", "Wala pang top up", "Belum ada isi saldo", "Chưa có lần nạp nào"],
  noWithdrawals: ["No withdrawals yet", "Wala pang withdrawal", "Belum ada penarikan", "Chưa có khoản rút nào"],
  showAllActivity: ["Show all activity", "Ipakita ang lahat ng activity", "Tampilkan semua aktivitas", "Hiện tất cả hoạt động"],
  // Spoken form of a sub-cent amount ("< $0.01") on an Activity card.
  lessThan: ["less than {amount}", "mas mababa sa {amount}", "kurang dari {amount}", "dưới {amount}"],
} as const;

export function activityCopy(locale: Locale | undefined) {
  const index = locale === "tl" ? 1 : locale === "id" ? 2 : locale === "vi" ? 3 : 0;
  return (key: keyof typeof copy, variables?: Record<string, string>) => copy[key][index].replace(/\{(\w+)\}/g, (match, name: string) => variables?.[name] ?? match);
}

export function activityDayLabel(value: string, locale: Locale, now = new Date()): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const sameDay = (left: Date, right: Date) => left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
  const index = locale === "tl" ? 1 : locale === "id" ? 2 : locale === "vi" ? 3 : 0;
  if (sameDay(date, now)) return copy.today[index];
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(date, yesterday)) return copy.yesterday[index];
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  }).format(date);
}

export function activityEstimateLabel(amount: number, locale: Locale) {
  const precision = amount > 0 && amount < 0.01
    ? { maximumSignificantDigits: 2 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return new Intl.NumberFormat(locale, precision).format(amount);
}

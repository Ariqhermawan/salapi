import type { Locale } from "./config";
import type { LearnGuidesCopy } from "./learn-guides";

// The USDC FAQ (/learn/usdc), from the draft "FAQ USDC, user agreement, dan agreement organizer Salapi" (Ariq, 20 Dec 2026),
// whose FAQ part is cleared for the Help center because every answer holds on the Testnet today. Checked against main on
// 22 Dec 2026: signup grant on since 7 Dec (docs/usdc-migration/CONTEXT.md), Withdraw (the "Stellar wallet" method) from 1 USDC with the 0.25 USDC
// Salapi withdrawal fee (app/usdc-wallet-actions.ts; the draft said Withdraw had no fee, which is not what the code does),
// sponsor cap 100 XLM, and 50 writes or 200 XLM per wallet per 24 h in Production (docs/usdc-migration/FEE-SPONSORSHIP.md), local
// estimates from CoinGecko (lib/server/marketPrices.ts), USDC swept to the treasury before an account is deleted
// (lib/server/accountDeletion.ts). The user agreement and organizer agreement wait for a lawyer and Ariq's decisions.

const COPY: Record<Locale, LearnGuidesCopy> = {
  en: {
    title: "USDC questions", privacy: "Privacy", terms: "Terms",
    guides: [
      { title: "What is USDC?", body: [
        "USDC is a US dollar stablecoin issued by Circle. On Salapi today you use Testnet USDC on the Stellar Testnet. Testnet USDC has no money value and can't be exchanged for real money.",
      ] },
      { title: "Why does Salapi use USDC, not rupiah or pesos?", body: [
        "One currency in every country keeps gifts and transfers across borders quick, with clear amounts. Salapi doesn't take or pay out rupiah, pesos or dong. Amounts in IDR, PHP or VND in the app are only estimates from CoinGecko prices.",
      ] },
      { title: "How do I get USDC?", link: "Receive", href: "/receive", body: [
        "New sign-ups get 100 Testnet USDC from Salapi's treasury, once per Google account. You can also receive USDC from other people by @username, or from any Stellar address through Receive. Top up by card, bank, QRIS or GCash isn't connected yet.",
      ] },
      { title: "How do I take USDC out?", body: [
        "Withdraw to a “Stellar wallet” sends USDC to another Stellar address, from $1. Salapi's $0.25 fee comes out of that amount, so $1 delivers $0.75, and the wallet must already accept Circle's Testnet USDC. Enter the address and memo exactly as the recipient gives them. Withdrawals to Indonesian or Philippine bank accounts aren't connected yet. Exchanges don't accept Testnet USDC; taking money out through an exchange only works on Mainnet.",
      ] },
      { title: "Are there fees?", body: [
        "Salapi pays the network fee for your transactions, up to 100 XLM per transaction, and up to 50 transactions or 200 XLM per wallet every 24 hours. Above that limit, or when Salapi can't cover the fee, the transaction is refused and nothing is sent. The one exception is turning on USDC in the referral screen, which uses a tiny amount of your own XLM.",
        "Sending to an @username has no Salapi fee. Withdraw has a $0.25 Salapi fee. Donations include 1% for the Disaster Vault, 1% for Salapi and the organizer fee of 0–5%. Tips include 1% for the Disaster Vault and 1% for Salapi.",
      ] },
      { title: "What are the risks?", body: [], bullets: [
        "Circle, the issuer of USDC, can freeze the USDC at a given address.",
        "The value of USDC can drift away from 1 US dollar for a while.",
        "A transaction the network has accepted can't be reversed, not even by Salapi.",
        "A wrong address or a wrong memo can lose the USDC.",
      ] },
      { title: "Who holds the keys to my wallet?", body: [
        "On the Testnet today, Salapi creates a Stellar wallet when you first sign in and keeps its signing key encrypted on Salapi's servers. Salapi signs the transactions you ask for in the app. For Mainnet, Salapi plans a non-custodial wallet whose key only you hold; that isn't available yet.",
      ] },
      { title: "What happens to my USDC if I delete my account?", body: [
        "Any Testnet USDC left in your wallet goes back to Salapi first, then the account is deleted. Privacy explains what is deleted and what stays.",
      ] },
      { title: "Are my transactions public?", body: [
        "Yes. Every transaction is recorded on the Stellar network, and anyone can look it up by wallet address. In the app, a donation to a cause shows your @username unless you choose to donate anonymously. A direct gift to the Disaster Vault always shows your @username, or a short wallet address if you have none.",
      ] },
    ],
  },
  tl: {
    title: "Mga tanong tungkol sa USDC", privacy: "Privacy", terms: "Mga tuntunin",
    guides: [
      { title: "Ano ang USDC?", body: [
        "Ang USDC ay stablecoin na US dollar na inilalabas ng Circle. Sa Salapi ngayon, Testnet USDC sa Stellar Testnet ang ginagamit mo. Walang halagang pera ang Testnet USDC at hindi ito puwedeng ipagpalit sa totoong pera.",
      ] },
      { title: "Bakit USDC ang gamit ng Salapi, hindi piso o rupiah?", body: [
        "Iisang currency sa bawat bansa ang nagpapabilis sa donation at padala sa ibang bansa, at malinaw ang halaga. Hindi tumatanggap o nagbabayad ang Salapi ng piso, rupiah o dong. Ang halaga sa PHP, IDR o VND sa app ay tantiya lang mula sa presyo ng CoinGecko.",
      ] },
      { title: "Paano ako makakakuha ng USDC?", link: "Tumanggap", href: "/receive", body: [
        "Makakatanggap ang mga bagong sign-up ng 100 Testnet USDC mula sa treasury ng Salapi, isang beses para sa bawat Google account. Puwede ka ring makatanggap ng USDC mula sa ibang tao gamit ang @username, o mula sa kahit anong Stellar address sa Tumanggap. Hindi pa konektado ang top up gamit ang card, bangko, QRIS o GCash.",
      ] },
      { title: "Paano ko ilalabas ang USDC?", body: [
        "Ang Mag-withdraw sa “Stellar wallet” ay nagpapadala ng USDC sa ibang Stellar address, simula $1. Kinukuha sa halagang iyon ang $0.25 na fee ng Salapi, kaya $0.75 ang darating sa $1, at dapat tumatanggap na ang wallet ng Testnet USDC ng Circle. Ilagay ang address at memo nang eksakto gaya ng ibinigay ng tatanggap. Hindi pa konektado ang pag-withdraw sa bank account sa Pilipinas o Indonesia. Hindi tumatanggap ng Testnet USDC ang mga exchange; sa Mainnet lang gagana ang paglabas ng pera sa exchange.",
      ] },
      { title: "May bayad ba?", body: [
        "Binabayaran ng Salapi ang network fee ng mga transaksyon mo, hanggang 100 XLM bawat transaksyon, at hanggang 50 transaksyon o 200 XLM bawat wallet kada 24 oras. Lampas sa limit na iyon, o kapag hindi kayang bayaran ng Salapi ang fee, tatanggihan ang transaksyon at walang maipapadala. Isa lang ang exception: ang pag-enable ng USDC sa referral screen, na gumagamit ng kaunting sarili mong XLM.",
        "Walang fee ng Salapi ang pagpapadala sa @username. May $0.25 na fee ng Salapi ang Mag-withdraw. Kasama sa donation ang 1% para sa Disaster Vault, 1% para sa Salapi at ang 0–5% na organizer fee. Kasama sa tip ang 1% para sa Disaster Vault at 1% para sa Salapi.",
      ] },
      { title: "Ano ang mga panganib?", body: [], bullets: [
        "Puwedeng i-freeze ng Circle, ang issuer ng USDC, ang USDC sa isang partikular na address.",
        "Puwedeng pansamantalang lumayo sa 1 US dollar ang halaga ng USDC.",
        "Hindi na mababawi ang transaksyong tinanggap na ng network, kahit ng Salapi.",
        "Puwedeng mawala ang USDC kapag mali ang address o mali ang memo.",
      ] },
      { title: "Sino ang may hawak ng key ng wallet ko?", body: [
        "Sa Testnet ngayon, gumagawa ang Salapi ng Stellar wallet sa unang sign-in mo at itinatago nang naka-encrypt ang signing key nito sa mga server ng Salapi. Pinipirmahan ng Salapi ang mga transaksyong hinihingi mo sa app. Para sa Mainnet, plano ng Salapi ang non-custodial wallet na ikaw lang ang may hawak ng key; hindi pa ito available.",
      ] },
      { title: "Ano ang mangyayari sa USDC ko kapag binura ko ang account?", body: [
        "Babalik muna sa Salapi ang natitirang Testnet USDC sa wallet mo, saka buburahin ang account. Ipinapaliwanag ng Privacy kung anong data ang binubura at ano ang nananatili.",
      ] },
      { title: "Public ba ang mga transaksyon ko?", body: [
        "Oo. Nakatala sa Stellar network ang bawat transaksyon, at puwede itong tingnan ng kahit sino gamit ang wallet address. Sa app, ipinapakita ng donation sa cause ang @username mo maliban kung pinili mong mag-donate nang anonymous. Laging ipinapakita ng direktang ambag sa Disaster Vault ang @username mo, o ang pinaikling wallet address kung wala ka nito.",
      ] },
    ],
  },
  id: {
    title: "Tanya jawab USDC", privacy: "Privasi", terms: "Ketentuan",
    guides: [
      { title: "Apa itu USDC?", body: [
        "USDC adalah stablecoin dolar AS yang diterbitkan Circle. Di Salapi saat ini kamu memakai USDC Testnet di jaringan Stellar Testnet. USDC Testnet tidak punya nilai uang dan tidak bisa ditukar dengan uang sungguhan.",
      ] },
      { title: "Kenapa Salapi memakai USDC, bukan rupiah atau peso?", body: [
        "Satu mata uang yang sama di semua negara membuat donasi dan kiriman lintas negara cepat dan jumlahnya jelas. Salapi tidak menerima atau membayar rupiah, peso, atau dong. Angka dalam IDR, PHP, atau VND di aplikasi hanya perkiraan dari harga CoinGecko.",
      ] },
      { title: "Bagaimana saya mendapat USDC?", link: "Terima", href: "/receive", body: [
        "Pendaftar baru mendapat 100 USDC Testnet dari treasury Salapi, satu kali per akun Google. Kamu juga bisa menerima USDC dari pengguna lain lewat @username, atau dari alamat Stellar mana pun lewat Terima. Top up dengan kartu, bank, QRIS, atau GCash belum tersambung.",
      ] },
      { title: "Bagaimana saya mengeluarkan USDC?", body: [
        "Tarik dana ke “Wallet Stellar” mengirim USDC ke alamat Stellar lain, mulai dari $1. Biaya Salapi $0.25 dipotong dari jumlah itu, jadi $1 sampai sebagai $0.75, dan wallet tujuan harus sudah menerima USDC Testnet dari Circle. Isi alamat dan memo persis seperti yang diberikan penerima. Penarikan ke rekening bank Indonesia atau Filipina belum tersambung. Exchange tidak menerima USDC Testnet; keluar lewat exchange baru berlaku di Mainnet.",
      ] },
      { title: "Apakah ada biayanya?", body: [
        "Salapi membayar biaya jaringan transaksimu, sampai 100 XLM per transaksi, dan sampai 50 transaksi atau 200 XLM per wallet per 24 jam. Di atas batas itu, atau saat Salapi tidak bisa menanggung biayanya, transaksi ditolak tanpa terkirim. Pengecualiannya hanya mengaktifkan USDC di layar referral, yang memakai sedikit XLM milikmu sendiri.",
        "Kirim ke @username tidak dipotong biaya Salapi. Tarik dana dipotong biaya Salapi $0.25. Donasi dipotong 1% Disaster Vault, 1% Salapi, dan bagian penggalang dana 0–5%. Tip dipotong 1% Disaster Vault dan 1% Salapi.",
      ] },
      { title: "Apa risikonya?", body: [], bullets: [
        "Circle, penerbit USDC, bisa membekukan USDC di alamat tertentu.",
        "Nilai USDC bisa sementara menyimpang dari 1 dolar AS.",
        "Transaksi yang sudah diterima jaringan tidak bisa dibatalkan, termasuk oleh Salapi.",
        "Salah alamat atau salah memo bisa membuat USDC hilang.",
      ] },
      { title: "Siapa yang memegang kunci wallet saya?", body: [
        "Di Testnet saat ini, Salapi membuat wallet Stellar saat kamu pertama masuk dan menyimpan kunci tanda tangannya dalam bentuk terenkripsi di server Salapi. Salapi menandatangani transaksi yang kamu minta di aplikasi. Untuk Mainnet, Salapi berencana memakai wallet non-custodial yang kuncinya kamu pegang sendiri; fitur ini belum ada.",
      ] },
      { title: "Apa yang terjadi pada USDC saya kalau akun dihapus?", body: [
        "Sisa USDC Testnet di wallet kembali ke Salapi lebih dulu, lalu akun dihapus. Halaman Privasi menjelaskan data apa yang dihapus dan apa yang tetap ada.",
      ] },
      { title: "Apakah transaksi saya publik?", body: [
        "Ya. Setiap transaksi tercatat di jaringan Stellar dan bisa dilihat siapa saja lewat alamat wallet. Di aplikasi, donasi ke galang dana menampilkan @username kecuali kamu memilih berdonasi secara anonim. Sumbangan langsung ke Disaster Vault selalu menampilkan @username, atau alamat wallet singkat jika kamu tidak punya.",
      ] },
    ],
  },
  vi: {
    title: "Câu hỏi về USDC", privacy: "Quyền riêng tư", terms: "Điều khoản",
    guides: [
      { title: "USDC là gì?", body: [
        "USDC là stablecoin đô la Mỹ do Circle phát hành. Trên Salapi hiện nay bạn dùng USDC Testnet trên mạng Stellar Testnet. USDC Testnet không có giá trị tiền tệ và không thể đổi thành tiền thật.",
      ] },
      { title: "Vì sao Salapi dùng USDC mà không dùng đồng hay peso?", body: [
        "Một đơn vị tiền chung ở mọi quốc gia giúp quyên góp và chuyển tiền xuyên biên giới nhanh, với số tiền rõ ràng. Salapi không nhận hay chi trả đồng, peso hoặc rupiah. Số tiền bằng VND, PHP hoặc IDR trong ứng dụng chỉ là ước tính theo giá của CoinGecko.",
      ] },
      { title: "Làm sao để có USDC?", link: "Nhận", href: "/receive", body: [
        "Người mới đăng ký nhận 100 USDC Testnet từ quỹ của Salapi, một lần cho mỗi tài khoản Google. Bạn cũng có thể nhận USDC từ người khác qua @username, hoặc từ bất kỳ địa chỉ Stellar nào qua Nhận. Nạp tiền bằng thẻ, ngân hàng, QRIS hoặc GCash chưa được kết nối.",
      ] },
      { title: "Làm sao để rút USDC ra?", body: [
        "Rút tiền đến “Ví Stellar” gửi USDC đến một địa chỉ Stellar khác, từ $1. Phí $0,25 của Salapi trừ vào số tiền đó, nên $1 sẽ đến nơi là $0,75, và ví nhận phải chấp nhận USDC Testnet của Circle từ trước. Nhập địa chỉ và memo đúng như người nhận cung cấp. Rút về tài khoản ngân hàng ở Indonesia hoặc Philippines chưa được kết nối. Sàn giao dịch không nhận USDC Testnet; rút tiền qua sàn chỉ hoạt động trên Mainnet.",
      ] },
      { title: "Có mất phí không?", body: [
        "Salapi trả phí mạng cho các giao dịch của bạn, tối đa 100 XLM mỗi giao dịch, và tối đa 50 giao dịch hoặc 200 XLM mỗi ví trong 24 giờ. Vượt quá giới hạn đó, hoặc khi Salapi không thể trả phí, giao dịch bị từ chối và không có gì được gửi. Ngoại lệ duy nhất là bật USDC ở màn hình giới thiệu bạn bè, dùng một lượng rất nhỏ XLM của chính bạn.",
        "Gửi đến @username không mất phí Salapi. Rút tiền mất phí Salapi $0,25. Mỗi khoản quyên góp gồm 1% cho Disaster Vault, 1% cho Salapi và phí người tổ chức 0–5%. Mỗi khoản tip gồm 1% cho Disaster Vault và 1% cho Salapi.",
      ] },
      { title: "Có những rủi ro gì?", body: [], bullets: [
        "Circle, đơn vị phát hành USDC, có thể đóng băng USDC tại một địa chỉ nhất định.",
        "Giá trị của USDC có thể tạm thời lệch khỏi 1 đô la Mỹ.",
        "Giao dịch mà mạng đã chấp nhận thì không thể hoàn tác, kể cả Salapi.",
        "Sai địa chỉ hoặc sai memo có thể làm mất USDC.",
      ] },
      { title: "Ai giữ khóa ví của tôi?", body: [
        "Trên Testnet hiện nay, Salapi tạo một ví Stellar khi bạn đăng nhập lần đầu và lưu khóa ký của ví ở dạng mã hóa trên máy chủ của Salapi. Salapi ký các giao dịch bạn yêu cầu trong ứng dụng. Với Mainnet, Salapi dự định dùng ví non-custodial mà chỉ bạn giữ khóa; tính năng này chưa có.",
      ] },
      { title: "USDC của tôi sẽ ra sao nếu tôi xóa tài khoản?", body: [
        "USDC Testnet còn lại trong ví sẽ được trả về Salapi trước, sau đó tài khoản bị xóa. Trang Quyền riêng tư giải thích dữ liệu nào bị xóa và dữ liệu nào được giữ lại.",
      ] },
      { title: "Giao dịch của tôi có công khai không?", body: [
        "Có. Mọi giao dịch đều được ghi trên mạng Stellar và ai cũng có thể tra cứu qua địa chỉ ví. Trong ứng dụng, khoản quyên góp cho một mục đích hiển thị @username của bạn, trừ khi bạn chọn quyên góp ẩn danh. Khoản ủng hộ trực tiếp vào Disaster Vault luôn hiển thị @username, hoặc địa chỉ ví rút gọn nếu bạn chưa có.",
      ] },
    ],
  },
};

export function usdcFaqCopy(locale: Locale): LearnGuidesCopy {
  return COPY[locale] ?? COPY.en;
}

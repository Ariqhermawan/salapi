import type { Locale } from "./config";
import type { AccountDeletionCode } from "@/lib/server/accountDeletion";

// Delete account (/delete-account): Google Play's account-deletion page, also reached from You. Not in the v4.2
// source; owner decisions of 12 Dec 2026 (leftover Testnet USDC back to the treasury, contact hallo@salapi.app).
export const DELETE_ACCOUNT_EMAIL = "hallo@salapi.app";

type Copy = {
  title: string; intro: string;
  deletedHeading: string; deleted: readonly string[];
  keptHeading: string; kept: readonly string[];
  organizerHeading: string; organizer: string;
  guest: string; signIn: string;
  action: string; confirmTitle: string; confirmBody: string; confirm: string; deleting: string; cancel: string;
  errors: Record<AccountDeletionCode, string>;
  done: string;
};

const COPY: Record<Locale, Copy> = {
  en: {
    title: "Delete account",
    intro: "Deleting your Salapi account is permanent. It cannot be undone.",
    deletedHeading: "What is deleted",
    deleted: [
      "Your sign-in, profile, photo and settings. Your @username stops working: no one can send to it, and it cannot be claimed again.",
      "Your Salapi wallet and its key. Any Testnet USDC left in it goes back to Salapi first, because once the key is gone no one could use it. Any test XLM left in it is lost.",
      "Your saved causes, drafts, follows, invite code, the feedback you sent and the result of your identity check with its link.",
    ],
    keptHeading: "What stays",
    kept: [
      "Transactions already on the Stellar network are public and cannot be erased. Salapi no longer links them to your profile.",
      "Donations you made stay with the causes you gave to. A refund you have not claimed is lost, so claim it first.",
      "Salapi keeps a few records without your profile: Testnet USDC it sent to your wallet, a coded fingerprint of your Google account so that USDC is given once per Google account, network fees it paid for you, tips you sent, your Add money and Withdraw orders in a local currency, donation records on some causes, reports you filed about a cause, and error logs, which are deleted after 90 days.",
      "If you opened an identity check, what you gave Didit and its result stay at Didit, the company that runs the check, to help prevent fraud: someone who comes back with a new account can be recognised. Didit keeps them for the storage period set in Salapi's account there.",
    ],
    organizerHeading: "Organizers",
    organizer: "If you have launched a cause, we delete your account by request so its payouts and refunds are settled first. Email us from the address you sign in with:",
    guest: "Sign in to delete your account here. You can also email us from the address you sign in with, and we will delete it for you:",
    signIn: "Sign in",
    action: "Delete my account",
    confirmTitle: "Delete your account for good?",
    confirmBody: "Your Testnet USDC goes back to Salapi, your wallet key is erased and you are signed out. This cannot be undone.",
    confirm: "Delete account",
    deleting: "Deleting…",
    cancel: "Cancel",
    errors: {
      signed_out: "Your session has ended. Sign in again to delete your account.",
      organizer: "You have launched a cause, so this account is deleted by request. Email hallo@salapi.app from the address you sign in with.",
      sweep_failed: "Your Testnet USDC could not be returned yet, or a withdrawal is still being checked, so nothing was deleted. Try again later, or email hallo@salapi.app.",
      passkey: "Your wallet uses a passkey, so this account can't be deleted here yet. Nothing was deleted. Email hallo@salapi.app from the address you sign in with.",
      unavailable: "Your account could not be deleted right now. Try again later, or email hallo@salapi.app.",
    },
    done: "Your account was deleted.",
  },
  tl: {
    title: "I-delete ang account",
    intro: "Permanente ang pag-delete ng Salapi account mo. Hindi na ito maibabalik.",
    deletedHeading: "Ano ang made-delete",
    deleted: [
      "Ang sign-in, profile, larawan at settings mo. Hihinto ang @username mo: wala nang makakapagpadala rito, at hindi na ito makukuha ulit.",
      "Ang Salapi wallet mo at ang key nito. Ibabalik muna sa Salapi ang natitirang Testnet USDC dito, dahil kapag nawala na ang key, wala nang makakagamit nito. Mawawala ang natitirang test XLM dito.",
      "Ang mga naka-save na cause, draft, sinusundan mong organizer, invite code, feedback na naipadala mo at ang resulta ng identity check mo kasama ang link nito.",
    ],
    keptHeading: "Ano ang mananatili",
    kept: [
      "Pampubliko ang mga transaksyong nasa Stellar network na at hindi ito mabubura. Hindi na ito iuugnay ng Salapi sa profile mo.",
      "Mananatili sa mga cause ang mga donasyong naibigay mo. Mawawala ang refund na hindi mo pa nakukuha, kaya kunin mo muna ito.",
      "May ilang record na itinatago ang Salapi nang wala ang profile mo: ang Testnet USDC na ipinadala nito sa wallet mo, ang naka-code na fingerprint ng Google account mo para isang beses lang maibigay ang USDC na iyon sa bawat Google account, ang network fee na binayaran nito para sa iyo, ang mga tip na ipinadala mo, ang mga order mo sa Mag-top up at Mag-withdraw sa lokal na currency, ang donation records sa ilang cause, ang mga report na isinumite mo tungkol sa isang cause, at ang error logs, na binubura pagkalipas ng 90 araw.",
      "Kung nagbukas ka ng identity check, mananatili sa Didit, ang kumpanyang nagpapatakbo ng check, ang ibinigay mo rito at ang resulta nito, para makatulong na maiwasan ang panloloko: puwedeng makilala ang taong bumalik gamit ang bagong account. Itinatago ito ng Didit sa loob ng storage period na nakatakda sa account ng Salapi roon.",
    ],
    organizerHeading: "Mga organizer",
    organizer: "Kung naglunsad ka ng cause, ide-delete namin ang account mo kapag hiniling mo, para maayos muna ang mga payout at refund nito. Mag-email mula sa address na ginagamit mo sa pag-sign in sa:",
    guest: "Mag-sign in para i-delete ang account mo dito. Puwede ka ring mag-email mula sa address na ginagamit mo sa pag-sign in, at kami na ang magde-delete nito:",
    signIn: "Mag-sign in",
    action: "I-delete ang account ko",
    confirmTitle: "I-delete nang tuluyan ang account mo?",
    confirmBody: "Ibabalik sa Salapi ang Testnet USDC mo, buburahin ang key ng wallet mo at masa-sign out ka. Hindi na ito maibabalik.",
    confirm: "I-delete ang account",
    deleting: "Dine-delete…",
    cancel: "Kanselahin",
    errors: {
      signed_out: "Tapos na ang session mo. Mag-sign in ulit para i-delete ang account mo.",
      organizer: "Naglunsad ka ng cause, kaya ide-delete ang account na ito kapag hiniling. Mag-email sa hallo@salapi.app mula sa address na ginagamit mo sa pag-sign in.",
      sweep_failed: "Hindi pa maibalik ang Testnet USDC mo, o may withdrawal na chine-check pa, kaya walang na-delete. Subukan ulit mamaya, o mag-email sa hallo@salapi.app.",
      passkey: "Passkey ang gamit ng wallet mo, kaya hindi pa made-delete dito ang account na ito. Walang na-delete. Mag-email sa hallo@salapi.app mula sa address na ginagamit mo sa pag-sign in.",
      unavailable: "Hindi ma-delete ang account mo ngayon. Subukan ulit mamaya, o mag-email sa hallo@salapi.app.",
    },
    done: "Na-delete na ang account mo.",
  },
  id: {
    title: "Hapus akun",
    intro: "Menghapus akun Salapi bersifat permanen dan tidak bisa dibatalkan.",
    deletedHeading: "Yang dihapus",
    deleted: [
      "Akses masuk, profil, foto, dan pengaturanmu. @username-mu berhenti berfungsi: tidak ada yang bisa mengirim ke sana, dan nama itu tidak bisa diklaim lagi.",
      "Wallet Salapi beserta kuncinya. Sisa USDC Testnet di dalamnya dikembalikan ke Salapi lebih dulu, karena setelah kuncinya hilang tidak ada yang bisa memakainya. Sisa XLM uji coba di dalamnya hilang.",
      "Galang dana yang kamu simpan, draf, organizer yang kamu ikuti, kode undangan, masukan yang pernah kamu kirim, dan hasil pemeriksaan identitasmu beserta tautannya.",
    ],
    keptHeading: "Yang tetap ada",
    kept: [
      "Transaksi yang sudah tercatat di jaringan Stellar bersifat publik dan tidak bisa dihapus. Salapi tidak lagi menautkannya ke profilmu.",
      "Donasi yang sudah kamu berikan tetap di galang dana tujuannya. Refund yang belum kamu klaim akan hilang, jadi klaim dulu.",
      "Salapi menyimpan beberapa catatan tanpa profilmu: USDC Testnet yang dikirim ke wallet-mu, kode satu arah yang dibuat dari akun Google-mu supaya USDC itu diberikan sekali per akun Google, biaya jaringan yang dibayarkan untukmu, tip yang kamu kirim, pesanan Isi saldo dan Tarik dana-mu dalam mata uang lokal, catatan donasi di sebagian galang dana, laporan yang kamu kirim tentang sebuah galang dana, dan log galat, yang dihapus setelah 90 hari.",
      "Kalau kamu pernah membuka pemeriksaan identitas, yang kamu berikan kepada Didit dan hasilnya tetap ada di Didit, perusahaan yang menjalankan pemeriksaan, untuk membantu mencegah penipuan: orang yang datang lagi dengan akun baru bisa dikenali. Didit menyimpannya selama masa simpan yang diatur di akun Salapi di sana.",
    ],
    organizerHeading: "Penyelenggara",
    organizer: "Kalau kamu pernah meluncurkan galang dana, akunmu dihapus lewat permintaan supaya pencairan dan refund-nya beres dulu. Kirim email dari alamat yang kamu pakai untuk masuk ke:",
    guest: "Masuk untuk menghapus akunmu di sini. Kamu juga bisa mengirim email dari alamat yang kamu pakai untuk masuk, lalu kami hapuskan untukmu:",
    signIn: "Masuk",
    action: "Hapus akun saya",
    confirmTitle: "Hapus akunmu untuk selamanya?",
    confirmBody: "USDC Testnet-mu dikembalikan ke Salapi, kunci wallet-mu dihapus, dan kamu keluar. Ini tidak bisa dibatalkan.",
    confirm: "Hapus akun",
    deleting: "Menghapus…",
    cancel: "Batal",
    errors: {
      signed_out: "Sesimu sudah berakhir. Masuk lagi untuk menghapus akun.",
      organizer: "Kamu pernah meluncurkan galang dana, jadi akun ini dihapus lewat permintaan. Kirim email ke hallo@salapi.app dari alamat yang kamu pakai untuk masuk.",
      sweep_failed: "USDC Testnet-mu belum bisa dikembalikan, atau ada penarikan yang masih dicek, jadi belum ada yang dihapus. Coba lagi nanti, atau kirim email ke hallo@salapi.app.",
      passkey: "Wallet-mu memakai passkey, jadi akun ini belum bisa dihapus di sini. Tidak ada yang dihapus. Kirim email ke hallo@salapi.app dari alamat yang kamu pakai untuk masuk.",
      unavailable: "Akunmu belum bisa dihapus sekarang. Coba lagi nanti, atau kirim email ke hallo@salapi.app.",
    },
    done: "Akunmu sudah dihapus.",
  },
  vi: {
    title: "Xóa tài khoản",
    intro: "Việc xóa tài khoản Salapi là vĩnh viễn và không thể hoàn tác.",
    deletedHeading: "Những gì bị xóa",
    deleted: [
      "Thông tin đăng nhập, hồ sơ, ảnh và cài đặt của bạn. @username của bạn ngừng hoạt động: không ai gửi tiền đến đó được nữa và không thể đăng ký lại tên này.",
      "Ví Salapi và khóa của ví. Số USDC Testnet còn lại trong ví được trả về Salapi trước, vì khi khóa đã mất thì không ai dùng được số tiền đó nữa. Số XLM thử nghiệm còn lại trong ví sẽ mất.",
      "Các mục đích gây quỹ bạn đã lưu, bản nháp, người tổ chức bạn theo dõi, mã mời, góp ý bạn đã gửi và kết quả kiểm tra danh tính cùng đường dẫn của bạn.",
    ],
    keptHeading: "Những gì được giữ lại",
    kept: [
      "Các giao dịch đã có trên mạng Stellar là công khai và không thể xóa. Salapi không còn liên kết chúng với hồ sơ của bạn.",
      "Các khoản quyên góp bạn đã gửi vẫn thuộc về các mục đích gây quỹ đã nhận. Khoản hoàn tiền bạn chưa nhận sẽ mất, nên hãy nhận trước.",
      "Salapi giữ một số bản ghi không kèm hồ sơ của bạn: USDC Testnet đã gửi vào ví bạn, một dấu mã hóa của tài khoản Google của bạn để số USDC đó chỉ được tặng một lần cho mỗi tài khoản Google, phí mạng đã trả thay bạn, các khoản tip bạn đã gửi, các đơn Nạp tiền và Rút tiền bằng tiền địa phương của bạn, bản ghi quyên góp ở một số mục đích gây quỹ, các báo cáo bạn đã gửi về một mục đích gây quỹ và nhật ký lỗi, được xóa sau 90 ngày.",
      "Nếu bạn đã mở một lần kiểm tra danh tính, những gì bạn đưa cho Didit và kết quả vẫn nằm ở Didit, công ty thực hiện việc kiểm tra, để giúp ngăn gian lận: có thể nhận ra người quay lại bằng tài khoản mới. Didit giữ chúng trong thời hạn lưu trữ được đặt trong tài khoản của Salapi ở đó.",
    ],
    organizerHeading: "Người tổ chức",
    organizer: "Nếu bạn đã phát động một mục đích gây quỹ, tài khoản được xóa theo yêu cầu để các khoản chi trả và hoàn tiền được giải quyết trước. Hãy gửi email từ địa chỉ bạn dùng để đăng nhập đến:",
    guest: "Đăng nhập để xóa tài khoản tại đây. Bạn cũng có thể gửi email từ địa chỉ bạn dùng để đăng nhập và chúng tôi sẽ xóa giúp bạn:",
    signIn: "Đăng nhập",
    action: "Xóa tài khoản của tôi",
    confirmTitle: "Xóa vĩnh viễn tài khoản của bạn?",
    confirmBody: "USDC Testnet của bạn được trả về Salapi, khóa ví bị xóa và bạn sẽ được đăng xuất. Không thể hoàn tác.",
    confirm: "Xóa tài khoản",
    deleting: "Đang xóa…",
    cancel: "Hủy",
    errors: {
      signed_out: "Phiên đăng nhập đã hết. Hãy đăng nhập lại để xóa tài khoản.",
      organizer: "Bạn đã phát động một mục đích gây quỹ nên tài khoản này được xóa theo yêu cầu. Hãy gửi email đến hallo@salapi.app từ địa chỉ bạn dùng để đăng nhập.",
      sweep_failed: "Chưa thể trả lại USDC Testnet của bạn, hoặc còn một lần rút tiền đang được kiểm tra, nên chưa có gì bị xóa. Hãy thử lại sau hoặc gửi email đến hallo@salapi.app.",
      passkey: "Ví của bạn dùng passkey nên chưa thể xóa tài khoản này tại đây. Chưa có gì bị xóa. Hãy gửi email đến hallo@salapi.app từ địa chỉ bạn dùng để đăng nhập.",
      unavailable: "Hiện chưa thể xóa tài khoản của bạn. Hãy thử lại sau hoặc gửi email đến hallo@salapi.app.",
    },
    done: "Tài khoản của bạn đã được xóa.",
  },
};

export function deleteAccountCopy(locale: Locale): Copy {
  return COPY[locale] ?? COPY.en;
}

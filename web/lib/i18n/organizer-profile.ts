import type { Locale } from "./config";

// Copy for the public organizer page and the NGO wallet page (v4.2 source Organizer30, Ngo). English is the key;
// each row is [Tagalog, Indonesian, Vietnamese]. Tagalog and Indonesian follow the prototype's own i18n files.
export const ORGANIZER_PROFILE_COPY = {
  "Organizer": ["Organizer", "Penggalang", "Người tổ chức"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  "Organizer profile": ["Profile ng organizer", "Profil penggalang", "Hồ sơ người tổ chức"],
  "Example organizer": ["Halimbawang organizer", "Contoh penggalang", "Người tổ chức mẫu"],
  "Stellar Testnet": ["Stellar Testnet", "Stellar Testnet", "Stellar Testnet"],
  "View organizer wallet": ["Tingnan ang wallet ng organizer", "Lihat dompet penggalang", "Xem ví của người tổ chức"],
  "Follow": ["Sundan", "Ikuti", "Theo dõi"],
  "Following": ["Sinusundan", "Mengikuti", "Đang theo dõi"],
  "Following @{handle}": ["Sinusundan mo na si @{handle}", "Mengikuti @{handle}", "Đang theo dõi @{handle}"],
  "Unfollowed": ["Hindi mo na sinusundan", "Berhenti mengikuti", "Đã bỏ theo dõi"],
  // Followers are accounts (organizer_follows); the profile shows only how many (prototype Organizer30 `og-follow`).
  "1 follower": ["1 tagasunod", "1 pengikut", "1 người theo dõi"],
  "{count} followers": ["{count} tagasunod", "{count} pengikut", "{count} người theo dõi"],
  "Following could not be updated. Try again.": ["Hindi ma-update ang pagsunod. Subukan muli.", "Status mengikuti tidak dapat diperbarui. Coba lagi.", "Không cập nhật được trạng thái theo dõi. Hãy thử lại."],
  "Too many follow changes. Try again in a few minutes.": ["Masyadong maraming pagbabago sa pagsunod. Subukan muli makalipas ang ilang minuto.", "Terlalu sering mengubah status mengikuti. Coba lagi beberapa menit lagi.", "Bạn đã thay đổi theo dõi quá nhiều lần. Hãy thử lại sau vài phút."],
  "You can follow up to 500 organizers.": ["Hanggang 500 organizer lang ang puwede mong sundan.", "Kamu bisa mengikuti hingga 500 penggalang.", "Bạn có thể theo dõi tối đa 500 người tổ chức."],
  // The old Follow was a per-device flag; a signed-in visitor is asked once whether to keep it on their account.
  "You followed @{handle} on this device before. Follow with your Salapi account?": ["Sinundan mo ang @{handle} sa device na ito dati. Sundan ito gamit ang iyong Salapi account?", "Kamu pernah mengikuti @{handle} di perangkat ini. Ikuti dengan akun Salapi-mu?", "Trước đây bạn đã theo dõi @{handle} trên thiết bị này. Theo dõi bằng tài khoản Salapi của bạn?"],
  "No thanks": ["Huwag na", "Tidak, terima kasih", "Không, cảm ơn"],
  "Donate": ["Mag-donate", "Donasi", "Quyên góp"],
  "Report this organizer": ["I-report ang organizer na ito", "Laporkan penggalang ini", "Báo cáo người tổ chức này"],
  "Total raised": ["Kabuuang nalikom", "Total terkumpul", "Tổng đã gây quỹ"],
  "How Total raised adds up": ["Paano nabuo ang kabuuang nalikom", "Rincian total terkumpul", "Tổng đã gây quỹ được tính thế nào"],
  "Across every cause on this page": ["Mula sa lahat ng fundraiser sa page na ito", "Dari semua galang dana di halaman ini", "Từ mọi mục đích trên trang này"],
  "Across the example causes shown": ["Mula sa mga halimbawang fundraiser na ipinapakita", "Dari contoh galang dana yang ditampilkan", "Từ các mục đích mẫu đang hiển thị"],
  "Causes finished": ["Mga natapos na fundraiser", "Galang dana selesai", "Mục đích đã hoàn thành"],
  "Proofs documented": ["Mga naidokumentong patunay", "Bukti terdokumentasi", "Bằng chứng đã ghi nhận"],
  "Rating": ["Rating", "Penilaian", "Đánh giá"],
  "None": ["Wala", "Belum ada", "Chưa có"],
  "market estimate": ["tantiya sa merkado", "estimasi pasar", "ước tính thị trường"],
  "Market estimate unavailable": ["Hindi makuha ang tantiya sa merkado", "Perkiraan pasar tidak tersedia", "Không có ước tính thị trường"],
  "Running": ["Tumatakbo", "Berjalan", "Đang chạy"],
  "Completed": ["Nakumpleto", "Selesai", "Đã hoàn thành"],
  "Trust": ["Tiwala", "Kepercayaan", "Độ tin cậy"],
  "Why this profile can be trusted": ["Bakit mapagkakatiwalaan ang profile na ito", "Kenapa profil ini bisa dipercaya", "Vì sao hồ sơ này đáng tin"],
  "Example profile": ["Halimbawang profile", "Contoh profil", "Hồ sơ mẫu"],
  "This profile contains sample data.": ["May sample na data ang profile na ito.", "Profil ini berisi data contoh.", "Hồ sơ này chứa dữ liệu mẫu."],
  "Stellar username registered": ["Nakarehistro ang Stellar username", "Username Stellar terdaftar", "Tên người dùng Stellar đã đăng ký"],
  "The username resolves to the organizer’s public wallet.": ["Tumuturo ang username sa pampublikong wallet ng organizer.", "Username ini mengarah ke dompet publik penggalang.", "Tên người dùng trỏ tới ví công khai của người tổ chức."],
  "No proof documented yet": ["Wala pang naidokumentong patunay", "Belum ada bukti terdokumentasi", "Chưa có bằng chứng nào được ghi nhận"],
  "1 proof documented": ["1 patunay ang naidokumento", "1 bukti terdokumentasi", "1 bằng chứng đã ghi nhận"],
  "{count} proofs documented": ["{count} patunay ang naidokumento", "{count} bukti terdokumentasi", "{count} bằng chứng đã ghi nhận"],
  "Example proof records.": ["Halimbawang mga tala ng patunay.", "Contoh catatan bukti.", "Hồ sơ bằng chứng mẫu."],
  "Proof commitments appear on each cause’s public payout history.": ["Lumalabas ang mga patunay sa pampublikong kasaysayan ng payout ng bawat fundraiser.", "Bukti tercatat di riwayat pencairan publik tiap galang dana.", "Bằng chứng xuất hiện trong lịch sử chi trả công khai của từng mục đích."],
  "No donor ratings yet": ["Wala pang rating mula sa donor", "Belum ada penilaian donatur", "Chưa có đánh giá từ nhà hảo tâm"],
  "Rated {figure} · {count} donor rating": ["Rating na {figure} · {count} rating mula sa donor", "Dinilai {figure} · {count} penilaian donatur", "Được đánh giá {figure} · {count} lượt đánh giá"],
  "Rated {figure} · {count} donor ratings": ["Rating na {figure} · {count} rating mula sa mga donor", "Dinilai {figure} · {count} penilaian donatur", "Được đánh giá {figure} · {count} lượt đánh giá"],
  "Example donor ratings.": ["Halimbawang mga rating ng donor.", "Contoh penilaian donatur.", "Đánh giá mẫu của nhà hảo tâm."],
  "Eligible donors rate the proof for each payout stage on Stellar.": ["Nire-rate ng mga kwalipikadong donor ang patunay ng bawat yugto ng payout sa Stellar.", "Donatur yang memenuhi syarat menilai bukti tiap tahap pencairan di Stellar.", "Nhà hảo tâm đủ điều kiện đánh giá bằng chứng của từng giai đoạn chi trả trên Stellar."],
  "Cause layout": ["Ayos ng mga fundraiser", "Tampilan galang dana", "Bố cục mục đích"],
  "Grid view": ["Grid na view", "Tampilan kisi", "Dạng lưới"],
  "List view": ["Listahang view", "Tampilan daftar", "Dạng danh sách"],
  "No completed causes yet": ["Wala pang nakumpletong fundraiser", "Belum ada galang dana selesai", "Chưa có mục đích nào hoàn thành"],
  "Work being supported now": ["Mga sinusuportahan ngayon", "Yang sedang didukung sekarang", "Đang được ủng hộ"],
  "Funds, the organizer benefit, proof and donor comments can be read before you give.": ["Mababasa ang pondo, benepisyo ng organizer, patunay at mga komento ng donor bago ka mag-donate.", "Dana, imbalan penggalang, bukti, dan komentar donatur bisa dibaca sebelum kamu berdonasi.", "Bạn có thể xem quỹ, phần lợi ích của người tổ chức, bằng chứng và bình luận của nhà hảo tâm trước khi góp."],
  "Running causes": ["Mga tumatakbong fundraiser", "Galang dana yang berjalan", "Các mục đích đang chạy"],
  "Choose a running cause": ["Pumili ng tumatakbong fundraiser", "Pilih galang dana yang berjalan", "Chọn một mục đích đang chạy"],
  "Cause {n} of {total}": ["Fundraiser {n} ng {total}", "Galang dana {n} dari {total}", "Mục đích {n} / {total}"],
  "No live causes": ["Walang live na fundraiser", "Tidak ada galang dana aktif", "Không có mục đích đang mở"],
  "Nothing from this organizer is open right now.": ["Walang bukas na fundraiser mula sa organizer na ito ngayon.", "Belum ada galang dana terbuka dari penggalang ini.", "Hiện người tổ chức này không có mục đích nào đang mở."],
  "Loading organizer causes…": ["Nilo-load ang mga fundraiser ng organizer…", "Memuat galang dana penggalang…", "Đang tải các mục đích của người tổ chức…"],
  "Showing part of this organizer’s public cause history. The totals cover only the causes shown and an overall rating is unavailable.": ["Bahagi lang ng pampublikong kasaysayan ng organizer ang ipinapakita. Ang mga kabuuan ay para lang sa mga fundraiser na ipinapakita at walang pangkalahatang rating.", "Hanya sebagian riwayat galang dana publik penggalang ini yang ditampilkan. Total hanya mencakup galang dana yang tampil dan penilaian keseluruhan tidak tersedia.", "Chỉ hiển thị một phần lịch sử mục đích công khai của người tổ chức này. Các tổng chỉ tính những mục đích đang hiển thị và không có đánh giá tổng thể."],
  "Published cause history is temporarily unavailable.": ["Pansamantalang hindi makuha ang kasaysayan ng mga na-publish na fundraiser.", "Riwayat galang dana yang terbit sementara tidak tersedia.", "Lịch sử mục đích đã đăng tạm thời không khả dụng."],
  "Retry": ["Subukan muli", "Coba lagi", "Thử lại"],
  "Earlier Testnet causes could not be loaded.": ["Hindi ma-load ang mga naunang Testnet fundraiser.", "Galang dana Testnet sebelumnya tidak dapat dimuat.", "Không tải được các mục đích Testnet trước đó."],
  "Loading earlier Testnet causes…": ["Nilo-load ang mga naunang Testnet fundraiser…", "Memuat galang dana Testnet sebelumnya…", "Đang tải các mục đích Testnet trước đó…"],
  "Reviews": ["Mga review", "Ulasan", "Đánh giá"],
  "Reviews · {count}": ["Mga review · {count}", "Ulasan · {count}", "Đánh giá · {count}"],
  "Written reviews are temporarily unavailable.": ["Pansamantalang hindi makuha ang mga nakasulat na review.", "Ulasan tertulis sementara tidak tersedia.", "Đánh giá bằng chữ tạm thời không khả dụng."],
  "Anonymous": ["Anonimo", "Anonim", "Ẩn danh"],
  "{count} confirmed donor rating": ["{count} kumpirmadong rating ng donor", "{count} penilaian donatur terkonfirmasi", "{count} đánh giá đã xác nhận của nhà hảo tâm"],
  "{count} confirmed donor ratings": ["{count} kumpirmadong rating ng mga donor", "{count} penilaian donatur terkonfirmasi", "{count} đánh giá đã xác nhận của nhà hảo tâm"],
  // A cause's ratings beyond its written comments (star-only, or hidden by moderation).
  "{count} more confirmed donor rating": ["{count} pang kumpirmadong rating ng donor", "{count} penilaian donatur terkonfirmasi lainnya", "Thêm {count} đánh giá đã xác nhận của nhà hảo tâm"],
  "{count} more confirmed donor ratings": ["{count} pang kumpirmadong rating ng mga donor", "{count} penilaian donatur terkonfirmasi lainnya", "Thêm {count} đánh giá đã xác nhận của nhà hảo tâm"],
  "No reviews yet": ["Wala pang review", "Belum ada ulasan", "Chưa có đánh giá"],
  "Donors can rate a cause once it is finished.": ["Puwedeng i-rate ng mga donor ang fundraiser kapag tapos na ito.", "Donatur bisa menilai galang dana setelah selesai.", "Nhà hảo tâm có thể đánh giá mục đích sau khi hoàn thành."],
  "Loading reviews…": ["Nilo-load ang mga review…", "Memuat ulasan…", "Đang tải đánh giá…"],
  "What each cause on this page has raised, and the sum.": ["Ang nalikom ng bawat fundraiser sa page na ito, at ang kabuuan.", "Jumlah yang terkumpul tiap galang dana di halaman ini, dan totalnya.", "Số tiền mỗi mục đích trên trang này đã gây quỹ, và tổng cộng."],
  "Total · {count} cause": ["Kabuuan · {count} fundraiser", "Total · {count} galang dana", "Tổng · {count} mục đích"],
  "Total · {count} causes": ["Kabuuan · {count} fundraiser", "Total · {count} galang dana", "Tổng · {count} mục đích"],
  "Got it": ["Sige", "Mengerti", "Đã hiểu"],
  "Sign-in status could not be verified. Try opening the report again.": ["Hindi ma-verify ang status ng pag-sign in. Subukang buksan muli ang report.", "Status masuk tidak dapat diverifikasi. Coba buka laporan lagi.", "Không xác minh được trạng thái đăng nhập. Hãy thử mở lại báo cáo."],
  "The report form could not be opened.": ["Hindi mabuksan ang form ng report.", "Formulir laporan tidak dapat dibuka.", "Không mở được biểu mẫu báo cáo."],
  "Saved. It is in You, Saved causes": ["Na-save. Nasa Ikaw, Mga naka-save na fundraiser ito", "Tersimpan. Ada di Kamu, Galang dana tersimpan", "Đã lưu. Xem trong Bạn, Mục đích đã lưu"],
  "Removed from saved": ["Inalis sa naka-save", "Dihapus dari simpanan", "Đã bỏ khỏi mục đã lưu"],
  "Saved causes could not be updated. Try again.": ["Hindi ma-update ang mga naka-save na fundraiser. Subukan muli.", "Galang dana tersimpan tidak dapat diperbarui. Coba lagi.", "Không cập nhật được mục đích đã lưu. Hãy thử lại."],
  "Verify your account email to save causes.": ["I-verify ang email ng account mo para makapag-save ng fundraiser.", "Verifikasi email akunmu untuk menyimpan galang dana.", "Hãy xác minh email tài khoản để lưu mục đích."],
  // An organizer link that resolves to nobody, or a registry that cannot be read.
  "Organizer not found": ["Hindi nakita ang organizer", "Penggalang tidak ditemukan", "Không tìm thấy người tổ chức"],
  "This link may be old.": ["Maaaring luma na ang link na ito.", "Tautan ini mungkin sudah lama.", "Liên kết này có thể đã cũ."],
  "Browse causes": ["Mag-browse ng fundraiser", "Jelajahi galang dana", "Khám phá các mục đích"],
  "This organizer can't be loaded right now.": ["Hindi ma-load ang organizer na ito ngayon.", "Penggalang ini tidak dapat dimuat sekarang.", "Hiện không tải được người tổ chức này."],
  "The username registry on Stellar Testnet did not answer. Try again in a moment.": ["Hindi sumagot ang username registry sa Stellar Testnet. Subukan muli mamaya.", "Registri username di Stellar Testnet tidak merespons. Coba lagi sebentar lagi.", "Sổ đăng ký tên người dùng trên Stellar Testnet không phản hồi. Hãy thử lại sau giây lát."],
  "Try again": ["Subukan muli", "Coba lagi", "Thử lại"],
  // The NGO wallet page (source Ngo).
  "NGO": ["NGO", "LSM", "Tổ chức phi chính phủ"],
  "NGO not found": ["Hindi nahanap ang NGO", "LSM tidak ditemukan", "Không tìm thấy tổ chức"],
  "Open the vault": ["Buksan ang vault", "Buka Dana Bencana", "Mở quỹ"],
  "Release {reference}": ["Release {reference}", "Pencairan {reference}", "Đợt chi {reference}"],
  "Every payout the current Disaster Vault sent to this wallet, read from the vault contract on Stellar Testnet. It does not verify an organization’s identity or the real-world delivery of aid.": ["Bawat payout na ipinadala ng kasalukuyang Disaster Vault sa wallet na ito, mula mismo sa vault contract sa Stellar Testnet. Hindi nito bine-verify ang pagkakakilanlan ng organisasyon o ang aktuwal na paghahatid ng tulong.", "Setiap pencairan yang dikirim Dana Bencana saat ini ke dompet ini, dibaca dari kontrak vault di Stellar Testnet. Ini tidak memverifikasi identitas organisasi atau penyaluran bantuan di lapangan.", "Mọi khoản chi mà Quỹ Thiên tai hiện tại gửi tới ví này, đọc từ hợp đồng quỹ trên Stellar Testnet. Điều này không xác minh danh tính tổ chức hay việc trao viện trợ thực tế."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type OrganizerProfilePhrase = keyof typeof ORGANIZER_PROFILE_COPY;
export type OrganizerProfileCopy = (phrase: OrganizerProfilePhrase, vars?: Record<string, string | number>) => string;

const column = (locale: Locale | undefined) => locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;
const fill = (text: string, vars?: Record<string, string | number>) =>
  vars ? Object.entries(vars).reduce((out, [key, value]) => out.replaceAll(`{${key}}`, String(value)), text) : text;

export function organizerProfileCopy(locale: Locale | undefined): OrganizerProfileCopy {
  const index = column(locale);
  return (phrase, vars) => fill(index === -1 ? phrase : ORGANIZER_PROFILE_COPY[phrase][index], vars);
}

import type { Locale } from "./config";

// Copy for the settings of a Cause v5 (components/cause-v5/CauseSettings.tsx, CauseEdit.tsx). The switches, End and
// Edit say what the older causes' say (cause-organizer.ts); Edit takes those words from there. English is the key; each row is [Tagalog, Indonesian, Vietnamese].
export const CAUSE_V5_SETTINGS_COPY = {
  "Settings": ["Settings", "Pengaturan", "Cài đặt"],
  "Accept donations": ["Tumanggap ng donations", "Terima donasi", "Nhận quyên góp"],
  "Donors can give to this cause.": ["Puwedeng mag-donate ang mga donor sa fundraiser na ito.", "Donatur bisa berdonasi ke galang dana ini.", "Người quyên góp có thể ủng hộ mục đích này."],
  "Appear in search": ["Lumabas sa search", "Tampil di pencarian", "Hiện trong tìm kiếm"],
  "The cause appears in lists and search.": ["Lumalabas ang fundraiser sa mga listahan at search.", "Galang dana muncul di daftar dan pencarian.", "Mục đích hiện trong danh sách và kết quả tìm kiếm."],

  // How the cause stands, and what a switch just did.
  "Paused": ["Naka-pause", "Dijeda", "Tạm dừng"],
  "Hidden from search": ["Hidden sa search", "Disembunyikan dari pencarian", "Ẩn khỏi tìm kiếm"],
  "Ended": ["Tapos na", "Berakhir", "Đã kết thúc"],
  "Donations are off": ["Naka-off ang donations", "Donasi dimatikan", "Đã tắt nhận quyên góp"],
  "Donations are on": ["Naka-on ang donations", "Donasi diaktifkan", "Đã bật nhận quyên góp"],
  "Showing in search": ["Lumalabas sa search", "Tampil di pencarian", "Đang hiện trong tìm kiếm"],
  "Saving. This takes a few seconds.": ["Sine-save. Ilang segundo lang ito.", "Menyimpan. Butuh beberapa detik.", "Đang lưu. Mất vài giây."],
  "Still checking with Stellar. This can take up to 3 minutes. You don't need to do it again.": ["Chine-check pa sa Stellar. Maaaring umabot ito ng 3 minuto. Hindi mo na kailangang ulitin.", "Masih dicek di Stellar. Bisa sampai 3 menit. Kamu tidak perlu mengulanginya.", "Vẫn đang kiểm tra với Stellar. Có thể mất đến 3 phút. Bạn không cần làm lại."],
  "That change didn't go through, so nothing changed. You can try again.": ["Hindi natuloy ang pagbabago, kaya walang nabago. Puwede mong subukan ulit.", "Perubahan itu tidak berhasil, jadi tidak ada yang berubah. Kamu bisa coba lagi.", "Thay đổi đó không thành công nên không có gì thay đổi. Bạn có thể thử lại."],
  "An earlier change is still being checked, so this one wasn't sent. Try again in a few minutes.": ["Chine-check pa ang naunang pagbabago, kaya hindi ito naipadala. Subukan ulit mamaya.", "Perubahan sebelumnya masih dicek, jadi yang ini belum dikirim. Coba lagi dalam beberapa menit.", "Thay đổi trước vẫn đang được kiểm tra nên thay đổi này chưa được gửi. Hãy thử lại sau vài phút."],
  "Your cause changed in the meantime, so nothing was sent. Check the settings and try again.": ["May nabago sa fundraiser mo, kaya walang naipadala. I-check ang settings at subukan ulit.", "Galang danamu sudah berubah sementara itu, jadi tidak ada yang dikirim. Cek pengaturannya lalu coba lagi.", "Mục đích của bạn vừa thay đổi nên chưa gửi gì cả. Hãy kiểm tra cài đặt rồi thử lại."],

  // Editing what donors read.
  "Donors see the new goal right away.": ["Makikita agad ng mga donor ang bagong goal.", "Donatur langsung melihat target baru.", "Người quyên góp sẽ thấy mục tiêu mới ngay."],
  "The story can't be read right now, so only the goal can be changed. Open this page again in a moment.": ["Hindi mabasa ang kuwento ngayon, kaya goal lang ang mababago. Buksan ulit ang page na ito mamaya.", "Ceritanya belum bisa dibaca, jadi hanya target yang bisa diubah. Buka lagi halaman ini sebentar lagi.", "Hiện chưa đọc được câu chuyện nên chỉ sửa được mục tiêu. Hãy mở lại trang này sau giây lát."],

  // Ending it.
  "End this cause": ["Tapusin ang fundraiser na ito", "Akhiri galang dana ini", "Kết thúc mục đích này"],
  "Ending stops all donations for good. To pause, turn off Accept donations.": ["Kapag tinapos, hihinto nang tuluyan ang lahat ng donations. Para mag-pause, i-off ang Tumanggap ng donations.", "Kalau diakhiri, semua donasi berhenti permanen. Untuk menjeda, matikan Terima donasi.", "Kết thúc sẽ dừng hẳn mọi khoản quyên góp. Muốn tạm dừng, hãy tắt Nhận quyên góp."],
  "End this cause?": ["Tapusin ang fundraiser na ito?", "Akhiri galang dana ini?", "Kết thúc mục đích này?"],
  "Donors can no longer give, and the cause can't be reopened. The page and its receipts stay public.": ["Hindi na makakapag-donate ang mga donor, at hindi na mabubuksan ulit ang fundraiser. Mananatiling public ang page at mga resibo nito.", "Donatur tidak bisa berdonasi lagi, dan galang dana tidak bisa dibuka kembali. Halaman dan bukti terimanya tetap bisa dilihat publik.", "Người quyên góp sẽ không thể ủng hộ nữa và mục đích không thể mở lại. Trang và biên nhận vẫn được công khai."],
  "Refunds start 60 days from now. You can still withdraw until then. After that, donors can take back what is left.": ["Magsisimula ang refund 60 araw mula ngayon. Puwede ka pang mag-withdraw hanggang doon. Pagkatapos noon, puwedeng bawiin ng mga donor ang natitira.", "Refund mulai 60 hari dari sekarang. Sampai saat itu kamu masih bisa menarik donasi. Setelahnya, donatur bisa mengambil kembali sisanya.", "Việc hoàn tiền bắt đầu sau 60 ngày kể từ bây giờ. Đến lúc đó bạn vẫn có thể rút tiền. Sau đó, người quyên góp có thể lấy lại phần còn lại."],
  "End cause": ["Tapusin ang fundraiser", "Akhiri galang dana", "Kết thúc mục đích"],
  "Ending…": ["Tinatapos…", "Mengakhiri…", "Đang kết thúc…"],
  "Keep it live": ["Panatilihing live", "Biarkan tetap LIVE", "Tiếp tục gây quỹ"],
  "This cause has ended.": ["Tapos na ang fundraiser na ito.", "Galang dana ini sudah berakhir.", "Mục đích này đã kết thúc."],
  "You can withdraw until {date}. After that, donors can take back what is left.": ["Puwede kang mag-withdraw hanggang {date}. Pagkatapos noon, puwedeng bawiin ng mga donor ang natitira.", "Kamu bisa menarik donasi sampai {date}. Setelahnya, donatur bisa mengambil kembali sisanya.", "Bạn có thể rút tiền đến {date}. Sau đó, người quyên góp có thể lấy lại phần còn lại."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type CauseV5SettingsPhrase = keyof typeof CAUSE_V5_SETTINGS_COPY;

export function causeV5SettingsCopy(locale: Locale | undefined): (phrase: CauseV5SettingsPhrase, vars?: Record<string, string>) => string {
  const index = locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;
  return (phrase, vars) => {
    const text: string = index === -1 ? phrase : CAUSE_V5_SETTINGS_COPY[phrase][index];
    return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => vars[name] ?? match) : text;
  };
}

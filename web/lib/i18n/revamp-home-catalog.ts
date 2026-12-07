import type { Locale } from "./config";

export const HOME_CATALOG_COPY = {
  "Cause tools": ["Mga tool para sa fundraiser", "Alat galang dana", "Công cụ cho mục đích"],
  "Fictional causes · no payment.": ["Fictional na fundraiser · walang bayad.", "Galang dana fiktif · tanpa pembayaran.", "Mục đích hư cấu · không thanh toán."],
  "Fictional causes · Testnet XLM only.": ["Fictional na fundraiser · Testnet XLM lang.", "Galang dana fiktif · khusus XLM Testnet.", "Mục đích hư cấu · chỉ XLM Testnet."],
  "Fictional causes · Testnet XLM only. No real money.": ["Fictional na fundraiser · Testnet XLM lang. Hindi totoong pera.", "Galang dana fiktif · khusus XLM Testnet. Bukan uang sungguhan.", "Mục đích hư cấu · chỉ XLM Testnet. Không phải tiền thật."],
  "All causes": ["Lahat ng fundraiser", "Semua galang dana", "Tất cả mục đích"],
  "Escrow and public proof on Stellar Testnet. No real money.": ["Escrow at public proof sa Stellar Testnet. Hindi totoong pera.", "Escrow dan bukti publik di Stellar Testnet. Bukan uang sungguhan.", "Ký quỹ và bằng chứng công khai trên Stellar Testnet. Không phải tiền thật."],
  "Checking other Testnet causes": ["Chine-check ang iba pang fundraiser sa Testnet", "Lagi cek galang dana Testnet lainnya", "Đang kiểm tra các mục đích Testnet khác"],
  "Fictional causes · AI photos · Testnet donations when linked.": ["Fictional na fundraiser · AI photos · Testnet donation kapag naka-link.", "Galang dana fiktif · foto AI · donasi Testnet kalau terhubung.", "Mục đích hư cấu · ảnh AI · quyên góp Testnet khi đã liên kết."],
  "CROWDFUNDING · PROTOTYPE": ["FUNDRAISING · PROTOTYPE", "GALANG DANA · PROTOTIPE", "GÂY QUỸ · NGUYÊN MẪU"],
  "Fictional causes · AI illustrations · no payment.": ["Fictional na fundraiser · AI illustrations · walang bayad.", "Galang dana fiktif · ilustrasi AI · tanpa pembayaran.", "Mục đích hư cấu · minh họa AI · không thanh toán."],
  "Fictional causes · AI photos · example ratings · no payment.": ["Fictional na fundraiser · AI photos · sample rating · walang bayad.", "Galang dana fiktif · foto AI · contoh rating · tanpa pembayaran.", "Mục đích hư cấu · ảnh AI · đánh giá mẫu · không thanh toán."],
  "Category": ["Kategorya", "Kategori", "Danh mục"],
  "Example rating": ["Halimbawang rating", "Rating contoh", "Đánh giá mẫu"],
  "{count} example reviews": ["{count} halimbawang review", "{count} ulasan contoh", "{count} nhận xét mẫu"],
  "Example causes carousel": ["Mga sample fundraiser", "Contoh galang dana", "Danh sách mục đích mẫu"],
  "Previous example cause": ["Naunang sample fundraiser", "Contoh galang dana sebelumnya", "Mục đích mẫu trước"],
  "Next example cause": ["Susunod na sample fundraiser", "Contoh galang dana berikutnya", "Mục đích mẫu tiếp theo"],
  "{current} of {count} example causes": ["{current} sa {count} sample fundraiser", "{current} dari {count} contoh galang dana", "{current} trên {count} mục đích mẫu"],
  "Example progress": ["Sample progress", "Contoh progres", "Tiến độ mẫu"],
  "{percent}% example progress. No donations collected.": ["{percent}% sample progress. Wala pang nalikom na donation.", "{percent}% contoh progres. Belum ada donasi terkumpul.", "{percent}% tiến độ mẫu. Chưa nhận quyên góp."],
  "Donate · local demo": ["Mag-donate · local demo", "Donasi · simulasi lokal", "Quyên góp · demo trên máy"],
  "View example cause: {title}": ["Tingnan ang sample fundraiser: {title}", "Lihat contoh galang dana: {title}", "Xem mục đích mẫu: {title}"],
  "D4 Testnet causes": ["Mga fundraiser sa D4 Testnet", "Galang dana D4 Testnet", "Mục đích D4 Testnet"],
  "Separate on-chain escrow and proof-review flow. Not the fictional examples above.": ["Hiwalay na on-chain escrow at proof review. Hindi ito ang mga fictional na sample sa itaas.", "Escrow on-chain dan review bukti terpisah. Bukan contoh fiktif di atas.", "Quy trình ký quỹ on-chain và duyệt bằng chứng riêng. Không phải các ví dụ hư cấu ở trên."],
  "Separate escrow and proof-review flow. Local sample data here, not these example causes.": ["Hiwalay na escrow at proof review. Local sample data ito, hindi ang mga fundraiser na ito.", "Escrow dan review bukti terpisah. Ini data contoh lokal, bukan contoh galang dana ini.", "Quy trình ký quỹ và duyệt bằng chứng riêng. Đây là dữ liệu mẫu trên máy, không phải các mục đích mẫu này."],
  "Start a cause": ["Magsimula ng fundraiser", "Mulai galang dana", "Tạo mục đích gây quỹ"],
  "Browse all example causes": ["Tingnan lahat ng sample fundraiser", "Lihat semua contoh galang dana", "Xem tất cả mục đích mẫu"],
} as const satisfies Record<string, readonly [string, string, string]>;
export type HomeCatalogKey = keyof typeof HOME_CATALOG_COPY;
export function homeCatalogCopy(locale: Locale | undefined, key: HomeCatalogKey, vars?: Record<string, string | number>): string {
  const row = HOME_CATALOG_COPY[key];
  const value = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : key;
  return vars ? value.replace(/\{(\w+)\}/g, (match, name: string) => name in vars ? String(vars[name]) : match) : value;
}

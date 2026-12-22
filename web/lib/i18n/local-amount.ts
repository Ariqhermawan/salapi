import type { Locale } from "./config";

/** The lines under an amount typed in the Currency setting (components/wallet/TypeInRow.tsx), on Send, Donate, tips and the
 *  Vault. The English key is the English text; a screen's own label and errors stay in its own copy. */
const COPY = {
  "Type in {currency}": ["I-type sa {currency}", "Ketik dalam {currency}", "Nhập bằng {currency}"],
  "Loading the CoinGecko quote…": ["Kinukuha ang rate mula sa CoinGecko…", "Memuat kurs CoinGecko…", "Đang tải tỷ giá CoinGecko…"],
  "A fresh CoinGecko quote is unavailable.": ["Wala pang bagong rate mula sa CoinGecko.", "Kurs terbaru CoinGecko lagi nggak tersedia.", "Chưa có tỷ giá mới từ CoinGecko."],
  "Refresh quote": ["I-refresh ang rate", "Muat ulang kurs", "Làm mới tỷ giá"],
} as const satisfies Record<string, readonly [string, string, string]>;

export function localAmountText(locale: Locale | undefined, key: keyof typeof COPY, currency = ""): string {
  const row = COPY[key];
  return (locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : key).replace("{currency}", currency);
}

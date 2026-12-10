// Port of src/components/BrandMarks.tsx: the brands a method works with, each as its own logo on a white tile,
// or its name on its own colour where no logo file could be sourced (ShopeePay). Logos are in
// public/prototype-payment-logos (sources and licences in its README).
import { walletStyles as styles } from "./WalletKit";

export type Brand =
  | "GoPay" | "OVO" | "DANA" | "ShopeePay" | "QRIS" | "GCash" | "BCA" | "Mandiri" | "BNI" | "BRI"
  | "BDO" | "BPI" | "Metrobank" | "UnionBank" | "Visa" | "Mastercard" | "Amex" | "JCB";

const LOGO: Partial<Record<Brand, string>> = {
  GoPay: "gopay", OVO: "ovo", DANA: "dana", QRIS: "qris", GCash: "gcash", BCA: "bca", Mandiri: "mandiri", BNI: "bni", BRI: "bri",
  BDO: "bdo", BPI: "bpi", Metrobank: "metrobank", UnionBank: "unionbank", Visa: "visa", Mastercard: "mastercard", Amex: "amex", JCB: "jcb",
};

export const E_WALLETS: Brand[] = ["GoPay", "OVO", "DANA", "ShopeePay"];
export const ID_BANKS: Brand[] = ["BCA", "Mandiri", "BNI", "BRI"];
export const PH_BANKS: Brand[] = ["BDO", "BPI", "Metrobank", "UnionBank"];
export const CARDS: Brand[] = ["Visa", "Mastercard"];
/** The Global row on Top up (owner decision 10 Dec 2026, not in source v4.2). */
export const GLOBAL_CARDS: Brand[] = ["Visa", "Mastercard", "Amex", "JCB"];

/** One brand: its logo on a white tile, or its name chip when no logo file exists. */
export function BrandMark({ name }: { name: Brand }) {
  const logo = LOGO[name];
  // eslint-disable-next-line @next/next/no-img-element
  return logo ? <span className={styles.logo} data-brand={logo} aria-hidden><img src={`/prototype-payment-logos/${logo}.svg`} alt="" /></span>
    : <span data-w={name.toLowerCase()} aria-hidden>{name}</span>;
}

/** A row of brands under a method's note. `label` says what the row is, for a screen reader. */
export function BrandMarks({ brands, label }: { brands: Brand[]; label: string }) {
  return <span className={styles.marks} role="img" aria-label={`${label} ${brands.join(", ")}`}>
    {brands.map(name => <BrandMark key={name} name={name} />)}
  </span>;
}

/** A method that is a brand shows the brand's own mark in the round icon spot: the QRIS letters, the GCash "G". */
export function BrandBadge({ name }: { name: "QRIS" | "GCash" }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <span className={styles.brandBadge} data-brand={name.toLowerCase()} aria-hidden><img src={`/prototype-payment-logos/${name.toLowerCase()}-mark.svg`} alt="" /></span>;
}

import type { Locale } from "./config";
const copy = {
  methods: ["Payment method", "Paraan ng bayad", "Metode pembayaran", "Phương thức thanh toán"],
  payoutMethods: ["Payout method", "Paraan ng payout", "Metode pencairan", "Phương thức chi trả"],
  bankWallet: ["Bank / e-wallet", "Bank / e-wallet", "Bank / e-wallet", "Ngân hàng / ví điện tử"],
  local: ["Local simulation · disconnected", "Local simulation · hindi connected", "Simulasi lokal · belum terhubung", "Mô phỏng cục bộ · chưa kết nối"],
  readonly: ["Not connected · unavailable here", "Hindi connected · hindi available dito", "Belum terhubung · tidak tersedia di sini", "Chưa kết nối · không dùng được ở đây"],
  qrisPayout: ["Standard merchant QRIS here is payment-only. QRIS TUNTAS or an approved payout integration is not configured.", "Pang-payment lang ang standard merchant QRIS dito. Hindi naka-configure ang QRIS TUNTAS o approved na payout integration.", "QRIS merchant standar di sini hanya untuk pembayaran masuk. QRIS TUNTAS atau integrasi pencairan resmi belum dikonfigurasi.", "QRIS merchant tiêu chuẩn ở đây chỉ dùng để thanh toán. Chưa thiết lập QRIS TUNTAS hay tích hợp chi trả đã được duyệt."],
  unsupported: ["This provider and method combination is unavailable in this demo.", "Hindi available sa demo na ito ang provider at method na ito.", "Kombinasi provider dan metode ini belum tersedia di demo ini.", "Kết hợp nhà cung cấp và phương thức này chưa dùng được trong bản demo."],
  mayarPayout: ["Mayar merchant dashboard withdrawals exist, but Salapi end-user payout API capability is not verified or configured here.", "May withdrawal sa Mayar merchant dashboard, pero hindi pa verified o naka-configure dito ang payout API para sa Salapi users.", "Dashboard merchant Mayar punya fitur penarikan, tapi API pencairan untuk pengguna Salapi belum diverifikasi atau dikonfigurasi di sini.", "Mayar có tính năng rút tiền trên dashboard merchant, nhưng API chi trả cho người dùng Salapi chưa được xác minh hay thiết lập ở đây."],
  native: ["Native method currency: {code}. Display preference: {display}. No currency conversion or payment occurs.", "Currency ng method: {code}. Display preference: {display}. Walang conversion o payment.", "Mata uang asli metode ini: {code}. Tampilan: {display}. Tidak ada konversi mata uang atau pembayaran.", "Tiền tệ gốc của phương thức: {code}. Tùy chọn hiển thị: {display}. Không quy đổi hay thanh toán."],
  cleared: ["Method changed. The amount was cleared; no conversion or payment occurred.", "Pinalitan ang method kaya na-clear ang amount; walang conversion o payment.", "Metode diganti, jadi jumlahnya dikosongkan. Tidak ada konversi atau pembayaran.", "Đã đổi phương thức và xóa số tiền; không quy đổi hay thanh toán."],
  nativeAmount: ["Enter a valid amount in {code} before continuing.", "Maglagay muna ng valid na amount sa {code} bago tumuloy.", "Masukkan jumlah yang valid dalam {code} dulu sebelum lanjut.", "Nhập số tiền hợp lệ bằng {code} trước khi tiếp tục."],
  exampleGcash: ["Example GCash destination · no account details", "Sample na GCash destination · walang account details", "Contoh tujuan GCash · tanpa detail akun", "Nơi nhận GCash mẫu · không có thông tin tài khoản"],
  notMoney: ["No real payment methods are connected. No provider request, account details or balance change.", "Walang totoong payment method na naka-connect. Walang provider request, account details o pagbabago sa balance.", "Belum ada metode pembayaran sungguhan yang terhubung. Tidak ada permintaan ke provider, detail akun, atau perubahan saldo.", "Chưa kết nối phương thức thanh toán thật nào. Không gửi yêu cầu đến nhà cung cấp, không dùng thông tin tài khoản, không thay đổi số dư."],
} satisfies Record<string, readonly [string, string, string, string]>;
export type PaymentChannelCopyKey = keyof typeof copy;
export function paymentChannelText(locale: Locale, key: PaymentChannelCopyKey, values: Record<string, string> = {}): string {
  const index = ({ en: 0, tl: 1, id: 2, vi: 3 } as const)[locale];
  return copy[key][index].replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

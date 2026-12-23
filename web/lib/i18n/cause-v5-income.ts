// The organizer's fee and tips on the cause page (Ariq, 24 Dec 2026): one name everywhere, "Fee and tips", and two places
// they can go, the Personal wallet or the exchange. Part of CAUSE_V5_COPY, which says what each row holds and what {ex} is.
export const CAUSE_V5_INCOME_COPY = {
  "Fee and tips": ["Fee at tips", "Fee dan tip", "Phí và tiền tip"],
  "Fee and tips so far": ["Fee at tips sa ngayon", "Fee dan tip sejauh ini", "Phí và tiền tip đến nay"],
  "This opens {amount} of fee and tips": ["Bubuksan nito ang {amount} na fee at tips", "Ini membuka fee dan tip {amount}", "Bước này mở {amount} phí và tiền tip"],
  "Move fee and tips to Personal": ["Ilipat ang fee at tips sa Personal", "Pindahkan fee dan tip ke Personal", "Chuyển phí và tiền tip sang Personal"],
  "How your fee and tips open": ["Paano nagbubukas ang fee at tips mo", "Cara fee dan tip kamu terbuka", "Phí và tiền tip của bạn mở như thế nào"],
  "Move your fee and tips to your Personal wallet or your exchange": ["Ilipat ang fee at tips mo sa Personal wallet mo o sa exchange mo", "Pindahkan fee dan tip ke wallet Personal atau exchange kamu", "Chuyển phí và tiền tip sang ví Personal hoặc sàn của bạn"],
  "Move your fee and tips to your Personal wallet": ["Ilipat ang fee at tips mo sa Personal wallet mo", "Pindahkan fee dan tip ke wallet Personal", "Chuyển phí và tiền tip sang ví Personal"],
  "From {donations} in donations. {fees} is fees and {share} is your own {percent}% fee, kept for you.": ["Mula sa {donations} na donations. {fees} ang fees at {share} ang sarili mong {percent}% fee, itinatabi para sa iyo.", "Dari donasi {donations}. {fees} untuk biaya dan {share} fee kamu sendiri {percent}%, disimpan untukmu.", "Từ {donations} tiền quyên góp. {fees} là phí và {share} là phí {percent}% của riêng bạn, được giữ cho bạn."],
  "This is your own money, not the cause's.": ["Sarili mong pera ito, hindi sa fundraiser.", "Ini uangmu sendiri, bukan uang galang dana.", "Đây là tiền của riêng bạn, không phải của mục đích."],

  "Send to {ex}": ["Ipadala sa {ex}", "Kirim ke {ex}", "Gửi đến {ex}"],
  "Send fee and tips to {ex}": ["Ipadala ang fee at tips sa {ex}", "Kirim fee dan tip ke {ex}", "Gửi phí và tiền tip đến {ex}"],
  "To send this to {ex}, first confirm in step 1 that your last withdrawal arrived.": ["Para maipadala ito sa {ex}, i-confirm muna sa step 1 na dumating ang huling withdrawal mo.", "Untuk mengirim ini ke {ex}, konfirmasi dulu di langkah 1 bahwa penarikan terakhirmu sudah sampai.", "Để gửi số này đến {ex}, trước tiên hãy xác nhận ở bước 1 rằng lần rút gần nhất đã đến."],
  "Salapi is checking this cause. For now this can only move to your Personal wallet.": ["Chine-check ng Salapi ang fundraiser na ito. Sa ngayon, sa Personal wallet mo lang ito maililipat.", "Salapi sedang mengecek galang dana ini. Untuk sekarang, ini hanya bisa pindah ke wallet Personal.", "Salapi đang kiểm tra mục đích này. Hiện chỉ có thể chuyển số này sang ví Personal của bạn."],
  "{amount} goes to your Personal wallet first, then on to {ex}. You approve both now.": ["Mapupunta muna ang {amount} sa Personal wallet mo, tapos sa {ex}. Inaaprubahan mo na ang dalawa ngayon.", "{amount} masuk dulu ke wallet Personal, lalu diteruskan ke {ex}. Kamu menyetujui keduanya sekarang.", "{amount} vào ví Personal của bạn trước, rồi chuyển tiếp đến {ex}. Bạn duyệt cả hai ngay bây giờ."],
  "This is where your last withdrawal arrived, so there is no small first payment this time.": ["Dito dumating ang huling withdrawal mo, kaya wala nang maliit na unang bayad ngayon.", "Penarikan terakhirmu sampai di sini, jadi kali ini tidak ada kiriman kecil lebih dulu.", "Lần rút gần nhất của bạn đã đến đây, nên lần này không cần khoản nhỏ gửi trước."],
  "It can't be reversed.": ["Hindi na ito mababawi.", "Ini tidak bisa dibatalkan.", "Không thể hoàn tác."],
  "{amount} is safe in your Personal wallet. It has not reached {ex}.": ["Ligtas ang {amount} sa Personal wallet mo. Hindi pa ito nakarating sa {ex}.", "{amount} aman di wallet Personal kamu. Uangnya belum sampai di {ex}.", "{amount} an toàn trong ví Personal của bạn. Số này chưa đến {ex}."],
  "Keep it in Personal": ["Iwan sa Personal", "Biarkan di Personal", "Giữ lại trong Personal"],
  "Sent to {ex} · {amount}": ["Naipadala sa {ex} · {amount}", "Terkirim ke {ex} · {amount}", "Đã gửi đến {ex} · {amount}"],
  "That didn't go through. Your fee and tips are still here.": ["Hindi iyon natuloy. Nandito pa ang fee at tips mo.", "Itu tidak berhasil. Fee dan tip kamu masih di sini.", "Giao dịch đó không thành công. Phí và tiền tip của bạn vẫn ở đây."],
  "Your Personal wallet holds less than this now. Add money there first, or keep it in Personal.": ["Mas kaunti na rito ang laman ng Personal wallet mo. Magdagdag muna ng pera doon, o iwan ito sa Personal.", "Isi wallet Personal kamu sekarang kurang dari jumlah ini. Tambah uang dulu, atau biarkan di Personal.", "Ví Personal của bạn hiện có ít hơn số này. Hãy nạp thêm tiền trước, hoặc giữ lại trong Personal."],
} as const satisfies Record<string, readonly [string, string, string]>;

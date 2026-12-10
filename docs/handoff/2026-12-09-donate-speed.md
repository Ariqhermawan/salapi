# Tugas: percepat donasi Cause v3 (USDC) di salapi.app

> **Status 10 Des 2026:** ini brief tugas, disalin apa adanya dari worktree sesi yang menulisnya. Grup A di-merge lewat #302, B1 lewat #304, C1 dan C2 lewat #303, dan D1 (layar Sending, opsi A) lewat #308. Angka sesudahnya ada di [komentar PR #303](https://github.com/Ariqhermawan/salapi/pull/303). Prepare belum terbukti lebih cepat (2,3 sampai 2,5 detik). D2, D3, dan D4 belum dikerjakan. Ringkasannya ada di [catatan sesi 8 sampai 9 Des §7](2026-12-09-sesi-claude.md#7-sesudah-snapshot-dikerjakan-sesi-lain-9-sampai-10-des).

Dibuat 9 Desember 2026 (WIB) untuk dikerjakan AI lain. Basis kode: `origin/main` **ae093f7**. Semua nomor baris di bawah berlaku untuk commit itu. Kalau `main` sudah maju, cari ulang nama fungsinya.

Baca dulu `CLAUDE.md` di root repo (alur kerja, rilis, verifikasi Production) dan `docs/product/plan-v42.md` bagian Cause sebelum mengubah apa pun.

## 1. Ringkasan

Pengguna merasa donasi butuh 5 sampai 10 detik. Ini sudah diukur pada donasi nyata: Ariq mendonasikan $5 dari @sopranos ke v3-8 pada 9 Desember 2026 pukul 10:07 WIB (tx `c9c52c1179b678f1619b83143c8adec8b9ed390cf3873d96ea2ffbaa892f250a`, ledger 6152400).

- **Total menunggu** dari tap "Review donation" sampai layar Thank you: sekitar **8,5 detik**. Membuka layar Amount dari halaman cause menambah 1,7 detik.
- **Target:** sekitar **5 detik**, tanpa mengubah alur, layar, atau aturan "sukses hanya setelah transaksi terkonfirmasi".
- **Penyebab utama:**
  - Fungsi Vercel di Singapura memanggil layanan Stellar di AS satu per satu.
  - Ledger Testnet tertutup setiap 5 detik.
  - Pengecekan saldo sponsor fee membaca Horizon dengan koneksi dingin sebelum setiap kirim.
  - Layar sukses membaca ulang data yang sudah dikirim Confirm.

## 2. Status keputusan

- Grup A, B, dan C di §5 boleh dikerjakan lewat alur rilis biasa (`CLAUDE.md` §3). Semuanya tidak mengubah aturan produk.
- Grup D butuh keputusan Ariq. **Jangan dikerjakan** sebelum Ariq menjawab dan keputusannya ditulis di plan.
- Item A2 menyentuh jalur sponsor fee. Item ini hanya memindahkan waktu baca dan tidak mengubah batas atau aturannya. Tetap sebutkan dengan jelas di deskripsi PR.

## 3. Aturan yang wajib dijaga

- **Testnet saja.**
- **Jangan menekan Donate atau Confirm di salapi.app sendiri.** Uji transaksi nyata dilakukan Ariq (atau pemilik akun) di Production. AI hanya merekam waktunya (§6). Jangan memasukkan password di Production.
- **Prepare → Confirm → Reconcile tetap utuh.**
  - Intent tetap single-use.
  - Operasi dan hash disimpan (`saveOperation`) **sebelum** submit.
  - Status yang tidak diketahui tetap menjadi `pending` pada hash yang sama.
  - Jangan pernah membuat atau menandatangani envelope baru untuk "mencoba lagi". Retry hanya boleh mengirim ulang envelope yang sama persis (hash sama).
- **Sukses hanya setelah terkonfirmasi.** Thank you hanya muncul setelah `getTransaction` SUCCESS dan pemeriksaan `contribution` lulus, seperti sekarang.
- **Parity source v4.2.** Jangan menambah layar, state loading, atau `loading.tsx` baru yang tidak ada di source.
- **Jalur uang.** Nominal tetap `bigint` stroops/unit, tanpa float. Jalankan `npm run test:money`.
- **Fungsi bersama.** `submitAndConfirm`, `submitUserSigned`, `prepareContractCallsAs`, dan `submitPreparedContractCallAs` di `web/lib/server/stellar.ts` juga dipakai Send, username, Vault, Cause v1, edit goal, dan Enable USDC. Perubahan di sana ikut memengaruhi semua jalur itu, jadi jalankan semua suite CI.

## 4. Hasil ukur

### 4.1 Donasi nyata, dari browser (9 Des 2026, WIB)

| Langkah | Mulai | Lama | Isi |
|---|---|---|---|
| Tap Donate di halaman cause | 10:07:16,7 | 1,71 s | RSC `/donate/v3-8` (layar Amount) |
| Tap "Review donation" | 10:07:20,7 | **2,07 s** | Server Action `causeV2PrepareDonation` |
| Pindah ke Review | 10:07:22,7 | 0,70 s | RSC `/donate/v3-8/review` |
| Di Review | 10:07:23,4 | 0,42 s | Server Action, kemungkinan `myHandle` (tertutup waktu membaca) |
| Tap Confirm | 10:07:26,3 | **4,69 s** | Server Action `causeV2ConfirmDonation` |
| Pindah ke Success | 10:07:31,0 | 0,68 s | RSC `/donate/v3-8/success?tx=…` |
| Di Success | 10:07:31,7 | 0,38 s | 3 Server Action berurutan: `causeV1SignedInState` → `myHandle` → `causeV2CheckOperation` |

- **Ledger.** Ledger 6152400 tertutup 10:07:30 WIB, dan ledger sebelumnya 10:07:25 (Horizon). Confirm baru menjawab sekitar 1 detik setelah ledger tertutup. [Pasti]
- **Request yang terbuang.** `/api/account/spending` sempat dibaca ulang selama 1,85 s saat layar Review akan ditinggalkan. Tidak memblokir, tapi tidak perlu. [Pasti]

### 4.2 Sisi server, dari Supabase (read-only)

Ada 5 donasi v3 bersponsor pada 8 sampai 9 Desember 2026, termasuk tx di atas.

- **Confirm dari `consumed_at` ke `confirmed_at`:** 4,36 / 5,70 / 5,76 / 8,23 / 9,31 s. [Pasti]
- **Dari simpan operasi ke reservasi sponsor:** 1,86 sampai 1,93 s pada 6 dari 6 donasi. Ini biaya tetap. [Pasti]
- **Sebelum sponsor fee aktif** (7 sampai 8 Desember), median simpan → confirmed sekitar 4,3 s. Sesudahnya sekitar 5,4 s. [Kemungkinan Besar] sponsor menambah sekitar 1 sampai 1,5 s.

### 4.3 Jaringan

| Layanan | Lokasi dan biaya | Sumber |
|---|---|---|
| Fungsi Vercel | `sin1` (Singapura) | `web/vercel.json:3` |
| Supabase | ap-southeast-1, sekitar 35 sampai 50 ms per panggilan | dekat |
| Horizon Testnet (`horizon-testnet.stellar.org`) | AWS us-east-1, sekitar 250 ms RTT | koneksi dingin (TLS baru) sekitar 1 s |
| Soroban RPC (`soroban-testnet.stellar.org`) | edge Cloudflare dekat, origin jauh | sekitar 270 sampai 340 ms per panggilan |
| Ledger Testnet | tertutup tiap 5,0 s | 30 interval diukur, semuanya 5 s |

## 5. Daftar perbaikan

Perkiraan hemat sudah dicek ulang oleh reviewer terpisah terhadap kode dan data di atas.

### Grup A: Confirm (dikerjakan)

**A1. Cek status transaksi lebih rapat.**
- **Lokasi:** `web/lib/server/stellar.ts:646-665` (`submitAndConfirm`). Sekarang ada satu `getTransaction` langsung, lalu `for (let i = 0; i < 30 …) { sleep 1000; getTransaction }` (baris 658).
- **Ubah:** poll sekitar setiap 300 ms (jangan di bawah 250 ms, karena RPC publik punya rate limit), dengan batas **waktu** total yang setara dengan sekarang (sekitar 30 sampai 40 s), bukan batas jumlah 30 kali.
- **Hasil akhir tetap sama:** SUCCESS → ok; FAILED → error; tidak ketemu → `unconfirmedTransaction(hash)` ("Do not resubmit").
- **Hemat:** sekitar 0,3 sampai 0,7 s per Confirm, rata-rata sekitar 0,5 s. Berlaku untuk semua write.

**A2. Baca saldo sponsor bersamaan dengan langkah lain.**
- **Lokasi:** `authorizeSponsoredEnvelope` (`web/lib/server/networkFeeSponsor.ts:94`) memanggil `sponsorAvailableStroops` (baris 75 dan 99), yaitu dua GET Horizon paralel dengan timeout 4 s. Panggilannya terjadi tepat sebelum submit, setelah semua langkah lain di `causeV2ConfirmDonation` selesai. Bacaan ini tidak bergantung pada envelope.
- **Ubah (saran paling kecil):**
  - Tambahkan fungsi "warm" di `networkFeeSponsor.ts` yang memulai `sponsorAvailableStroops(sponsorPublic)` dan menyimpan promise-nya paling lama sekitar 5 s.
  - Panggil fungsi itu di awal `causeV2ConfirmDonation` (`web/app/cause-v2-actions.ts:633`) bila sponsor `on`.
  - `authorizeSponsoredEnvelope` memakai hasil itu kalau umurnya ≤ 5 s dan sponsornya sama. Kalau tidak, atau hasilnya `null`, baca ulang seperti sekarang.
- **Yang tidak boleh berubah:**
  - Rumus floor (`minXlmStroops + fee + newReserves × baseReserve`).
  - Batas harian lewat RPC `reserve_network_fee_sponsorship`.
  - Penolakan bila saldo tidak terbaca.
  - Tidak pernah jatuh ke XLM pengguna.
- **Hemat:** sekitar 1,0 s per Confirm (bacaan dingin ke us-east-1 tertutup langkah lain). [Kemungkinan Besar]

**A3. Ingat hasil `getNetwork` per instance.**
- **Lokasi:** `stellar.ts` memanggil `srv.getNetwork()` (sekitar 300 ms) di setiap prepare (baris 305) dan submit (baris 462), juga di baris 343, 386, 413, 485, 508, 531, dan 991. Fungsinya hanya mengecek passphrase Testnet.
- **Ubah:** satu helper pengecek Testnet yang memakai `memoizeSuccess` dari `web/lib/server/memoize-success.ts`, dengan TTL sekitar 10 menit. Hanya jawaban `Networks.TESTNET` yang disimpan. Jawaban lain tetap menolak dan tidak disimpan.
- **Waspada:**
  - `scripts/server-action-safety.test.mts:240`, `prepared-contract-transaction.test.mts:19`, dan `network-fee-sponsor.test.mts:61` memalsukan `getNetwork` dengan passphrase berbeda per kasus.
  - Pastikan tes yang menguji penolakan non-Testnet tetap lulus. Sediakan `reset()` bila perlu.
- **Hemat:** sekitar 0,3 s di Prepare dan 0,3 s di Confirm.

**A4. Tangani `TRY_AGAIN_LATER`.**
- **Lokasi:** `stellar.ts:654-656`. Hanya status `ERROR` yang ditangani. `TRY_AGAIN_LATER` jatuh ke loop poll, padahal jaringan tidak menerima envelope itu. Akibatnya pengguna menunggu sekitar 30 sampai 40 s, lalu dapat "status unknown".
- **Ubah:**
  - Kalau `TRY_AGAIN_LATER`, kirim ulang **envelope yang sama** (objek dan hash sama) beberapa kali dengan jeda pendek, misalnya 3 kali dengan jeda 1 s.
  - `PENDING` dan `DUPLICATE` berarti sudah diterima, lanjut poll.
  - Kalau tetap tidak diterima, kembalikan `unconfirmedTransaction(hash)` seperti sekarang.
  - Jangan pernah membangun atau menandatangani ulang.
- **Rujukan:** `web/scripts/qa-circles-provision.mts:256` sudah menganggap `TRY_AGAIN_LATER` sebagai "belum terkirim".
- **Hemat:** menghilangkan ekor 30 sampai 40 s yang jarang terjadi.

### Grup B: Prepare (dikerjakan)

**B1. Jalankan bacaan Prepare secara paralel.**
- **Lokasi:** `causeV2PrepareDonation` (`cause-v2-actions.ts:510`, dompet di baris 519, cabang USDC di baris 523) dan `prepareUsdcDonation` (baris 580-625). Sekarang semuanya berurutan:
  - `getConfirmationWallet`;
  - `readCauseV2Campaign` (baris 583);
  - select operasi pending (587-592);
  - `readAccountBalances` (594, termasuk Horizon yang tidak di-cache dan sering dingin, sekitar 1 s);
  - `prepareContractCallAs` (604: `getNetwork` → `getAccount` → simulate);
  - `createConfirmationIntent` (619).
- **Ubah:**
  - Mulai `readCauseV2Campaign(deployment, route.id)` bersamaan dengan `getConfirmationWallet()`, karena yang dibutuhkan hanya route.
  - Setelah cek state kampanye, jalankan bersamaan: select pending, `readAccountBalances`, dan `prepareContractCallAs`. Simulate itu read-only dan tidak bergantung pada dua yang lain.
  - Intent tetap dibuat **terakhir**, dan hanya kalau semua cek lulus.
- **Wajib:**
  - Urutan prioritas pesan error tetap sama: belum login → cause diarsipkan → funding ditutup → donasi sebelumnya masih pending → saldo kurang → gagal prepare. Caranya: mulai bersamaan, tapi `await` hasilnya sesuai urutan lama.
  - Tidak boleh ada promise yang ditolak tanpa ditangani.
- **Hemat:** sekitar 0,9 sampai 1,2 s (bersama A3).

**B2 (opsional, kecil).** Satu Prepare membaca baris `wallets` tiga kali (`getConfirmationWallet`, `readAccountBalances` di `web/lib/server/accountSpending.ts:32`, dan `createConfirmationIntent`). Totalnya hanya sekitar 20 sampai 60 ms, dan pengecekan pemilik di sana bersifat defensif. Lewati kecuali sangat mudah.

### Grup C: Klien (dikerjakan)

File: `web/components/screens/CauseV2DonationScreen.tsx`.

**C1. Tampilkan Thank you dari receipt Confirm.**
- **Masalahnya:**
  - Confirm sudah mengembalikan receipt lengkap (`cause-v2-actions.ts:692-698`), tapi `toSuccess` (baris 435-445) membuangnya.
  - Success lalu menjalankan `causeV1SignedInState` (efek di baris 255-264), `myHandle` (276-285), dan `causeV2CheckOperation` (`checkStatus` 328-352, dipicu di 355-362).
  - Next menjalankan Server Action satu per satu, jadi ketiganya antre.
- **Ubah:**
  - Di `toSuccess`, simpan receipt dari Confirm yang `ok: true` dan handle yang sudah diketahui ke `sessionStorage`, seperti review disimpan dengan `causeV2ReviewKey`. Ikat ke tx, owner, dan routeId.
  - Di Success, kalau tx, owner, dan route cocok dan `readReceipt(...)` menerimanya, render Thank you langsung.
  - `causeV2CheckOperation` tetap berjalan di latar dan tidak memblokir.
  - Muat ulang halaman, tab lain, atau data yang tidak cocok → jalur lama.
- **Jaga:**
  - Analytics tetap terhitung sekali (`expectConversion`, `trackOnce`, `trackExpected`; lihat `scripts/analytics.test.mts`).
  - `confirmCauseV2Donation(...)` untuk halaman cause tetap terpanggil.
- **Hemat:** sekitar 0,4 s (terukur 0,38 s saat hangat) sampai 1 s lebih (saat dingin).

**C2. Tombol tetap sibuk sampai layar berikutnya muncul.**
- **Masalahnya:**
  - `startReview` (baris 395-422) mereset `busy` di `finally` (421) tepat setelah `router.push`. `confirm` (490-527) mereset `actionLock` dan `busy` di `finally` (527) tepat setelah `router.replace`.
  - Navigasi RSC butuh sekitar 0,7 s, dan selama itu tombol kembali aktif.
  - Tap kedua pada Confirm mengirim intent yang sudah dipakai. Hasilnya error, `setPreview(null)`, dan pesan error, yang bisa sempat tampil sebelum Success muncul. [Kemungkinan Besar], belum direproduksi.
- **Ubah:** jangan reset `busy` atau `actionLock` di jalur sukses. Bisa juga bungkus navigasi dengan `useTransition` dan pakai `isPending`.
- **Hemat:** 0 s, tapi layar tidak terasa membeku dan tidak ada double tap.

**C3 (opsional).** Request `/api/account/spending` yang terbuang di §4.1 berasal dari `invalidateMoneyReads` (lihat `web/lib/ui/private-cache.ts`) saat Review masih terpasang. Tidak memblokir. Lewati kecuali sangat mudah.

### Grup D: Perlu keputusan Ariq (jangan dikerjakan dulu)

- **D1. "Sedang dikonfirmasi".** Tampilkan state "sedang dikonfirmasi" segera setelah `sendTransaction` diterima, lalu rekonsiliasi by hash. Ini menghemat rata-rata sekitar 2,5 s yang terasa. Tapi perilaku layar berubah, harus dicek ke source v4.2, dan tidak boleh tampak seperti sukses (`CLAUDE.md` §2).
- **D2. Cache saldo sponsor lebih lama.** Saldo sponsor disimpan 30 sampai 60 s, bukan hanya ≤ 5 s (A2). Ini mengubah pengaman sponsor.
- **D3. Pindahkan pemeriksaan `contribution`.** Pemeriksaan `contribution` (`cause-v2-actions.ts:687`, sekitar 0,3 s) dipindah ke setelah jawaban. Ini mengubah arti "ok".
- **D4. Naikkan TTL verifikasi deployment.** TTL memo `verifiedCauseDeployment` dinaikkan dari 60 s menjadi sekitar 10 menit (`web/lib/server/causeCampaignV2.ts:56`). Hemat sekitar 0,3 s hanya saat memo kedaluwarsa. PR #261 yang masih terbuka juga menyentuh file ini.
- **Tidak disarankan:**
  - Memindahkan region fungsi ke AS. Satu aksi memanggil Supabase (ap-southeast-1) sekitar 8 kali, jadi hasilnya lebih lambat.
  - Untuk Mainnet nanti, pilih penyedia RPC/Horizon yang punya node di Asia.
- **Tidak bisa diubah:** ledger Testnet 5 s.

### Target

| Bagian | Sekarang | Target |
|---|---|---|
| Prepare | 2,07 s | sekitar 1,0 sampai 1,2 s |
| Review (RSC) | 0,70 s | 0,70 s (tidak diubah) |
| Confirm | 4,69 s (sampel ini; 4,4 sampai 9,3 s tergantung ledger) | sekitar 1,8 s lebih cepat |
| Success | 0,68 + 0,38 s | sekitar 0,68 s |
| **Total** | **sekitar 8,5 s** | **sekitar 5 s** |

## 6. Cara mengukur sebelum dan sesudah

**Server (read-only, Supabase project `salapi`).** Bandingkan `save_to_sponsor_reserve_ms` (sekarang 1.860 sampai 1.930 ms; dengan A2 dan A3 seharusnya di bawah sekitar 400 ms) dan `consume_to_confirmed_ms`:

```sql
select o.created_at, o.status, left(o.transaction_hash, 12) as hash12,
  round(extract(epoch from (o.created_at - i.consumed_at)) * 1000) as consume_to_save_ms,
  round(extract(epoch from (s.created_at - o.created_at)) * 1000) as save_to_sponsor_reserve_ms,
  round(extract(epoch from (o.confirmed_at - s.created_at)) * 1000) as sponsor_reserve_to_confirmed_ms,
  round(extract(epoch from (o.confirmed_at - i.consumed_at)) * 1000) as consume_to_confirmed_ms
from cause_campaign_v2_operations o
left join network_fee_sponsorships s on s.outer_hash = o.transaction_hash
left join lateral (select ci.consumed_at from wallet_confirmation_intents ci
  where ci.owner_id = o.owner_id and ci.action = 'cause_v2_donate' and ci.transaction_xdr = o.transaction_xdr limit 1) i on true
where o.action = 'donate' and o.created_at > now() - interval '3 days'
order by o.created_at desc limit 20;
```

**Browser.**
1. Minta Ariq berdonasi $1 sesudah deploy.
2. Di tab yang sama, sebelum reload, jalankan di console:

```js
performance.getEntriesByType("resource").filter(e => e.initiatorType === "fetch")
  .map(e => [e.name.replace(location.origin, "").slice(0, 60), Math.round(e.startTime), Math.round(e.duration)])
```

POST ke URL halaman donate adalah Server Action: Prepare, `myHandle`, Confirm, dan aksi di Success.

## 7. Tes

- **Suite yang langsung terkait:**
  - `test:campaign` (cause-v2-donate, cause-v2-boundary, cause-v2-donor-display, cause-v2-activity)
  - `test:usdc` (usdc-cause-flows, usdc-boundaries, cause-v3-routes, legacy-xlm-donations)
  - `test:wallet` (network-fee-sponsor, server-action-safety)
  - `test:week1-d1` (prepared-contract-transaction, campaign-confirmation)
  - `test:analytics`, `test:money`, `test:performance`, `test:revamp`, `test:disaster`
- **Setelah itu:** semua suite CI (`CLAUDE.md` §3.4). E2E `e2e/cause-v3-donate.spec.ts` dan `e2e/cause-v2-donate.spec.ts` berjalan di CI.
- **Tambahkan satu cek kecil per perilaku baru:**
  - A1: SUCCESS yang muncul di poll kedua dijawab jauh di bawah 1 s (waktu palsu). NOT_FOUND terus-menerus tetap berakhir `pending` dengan "Do not resubmit" setelah batas waktu.
  - A2: bacaan sponsor dipakai ulang hanya ≤ 5 s untuk sponsor yang sama. Hasil `null` memicu baca ulang. Saldo di bawah floor tetap ditolak.
  - A3: passphrase non-Testnet tetap ditolak dan tidak disimpan.
  - A4: `TRY_AGAIN_LATER` mengirim ulang envelope dengan hash yang **sama**, tidak pernah yang lain.
  - B1: urutan prioritas error tetap sama, dan intent tidak dibuat bila ada cek yang gagal.
  - C1: receipt tersimpan hanya dipakai bila tx, owner, dan route cocok. Kalau tidak, jalur lama.
- **Waspadai:** banyak tes meng-compile komponen dengan daftar `require` yang diizinkan (`CLAUDE.md` §3.4). Import baru di `CauseV2DonationScreen.tsx` bisa memicu "Unexpected dependency".

## 8. Pembagian PR dan koordinasi

- **PR 1 (server, Confirm):** A1, A2, A3, A4. File: `stellar.ts`, `networkFeeSponsor.ts`, `cause-v2-actions.ts`, dan tesnya.
- **PR 2 (server, Prepare):** B1. File: `cause-v2-actions.ts`. Kerjakan **setelah** PR 1 di-merge, karena filenya sama.
- **PR 3 (klien):** C1, C2. File: `CauseV2DonationScreen.tsx`. Bisa paralel dengan PR 1.
- **PR terbuka yang menyentuh file terkait** (cek ulang sebelum merge, `CLAUDE.md` §3.6):
  - #261 `feat/cause-translations` (`causeCampaignV2.ts`)
  - #15 draft dari Oktober (`stellar.ts`)
- **Setiap PR:** CI hijau untuk head yang sama, base masih ujung `main`, lalu merge, cek deploy Production `success`, CI `main`, dan E2E deployed.
- **Ukur ulang (§6)** setelah Ariq berdonasi $1, lalu tulis angka sebelum dan sesudah di PR.
- **Laporan ke Ariq:** format Hasil, Tes, Bukti.

## 9. Prompt siap kirim

> Ikuti `CLAUDE.md` repo Salapi dan baca file terlampir `SALAPI-DONATE-SPEED-HANDOFF-2026-12-09.md` sampai habis. Kerjakan Grup A, B, dan C sesuai pembagian PR di §8, mulai dari `origin/main` terbaru di branch baru. Jangan kerjakan Grup D. Jangan menekan Donate atau Confirm di salapi.app sendiri; minta Ariq berdonasi $1 untuk pengukuran, lalu ukur dengan cara di §6. Laporkan dalam format Hasil, Tes, Bukti, dengan angka sebelum dan sesudah.

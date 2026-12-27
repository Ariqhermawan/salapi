# Setelan Production (server-only)

Arti dan nilai terakhir setiap setelan Production yang mengatur Cause, KYC, USDC, dan sponsor fee. Dipindahkan dari `CLAUDE.md` §4 pada 23 Desember 2026. Perbarui di sini, bukan di `CLAUDE.md`. Siapa yang memutuskan perubahannya ada di `CLAUDE.md` §4.

## Cause

Kontrak Cause dipin di kode lewat registry `web/lib/server/causeDeployments.ts`, tidak dipilih lewat env: `v2` adalah `CONTRACTS.causeCampaignV2` (XLM), `v3` adalah `CONTRACTS.causeCampaignV3Usdc` (USDC), `v4` adalah versi USDC yang memisahkan klaim fee organizer, dan `v5` adalah tarik kapan saja, dipakai semua cause baru. `v2` sampai `v4` memakai attestor yang sama, jadi app menandatangani ketiganya dengan `CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET`. `v5` punya attestor sendiri, `CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET` (hanya di Production, dipasang 23 Des 2026); kontraknya mengunci kunci itu, jadi mengganti env-nya berarti memasang kontrak baru. Payout Cause end-to-end masih menunggu owner project memastikan secret itu cocok dengan public key yang dipin di kontrak. Waiver KYC Testnet aktif bila `CAUSE_V2_TESTNET_KYC_WAIVER` bernilai `1`; bila tidak di-set, waiver aktif untuk `v2` sampai `v5`; nilai kosong atau nilai lain mematikannya. Jangan mengirim secret lewat chat.

`SALAPI_CAUSE_V5` (`web/lib/server/causeV5Rollout.ts`) menentukan siapa yang bisa membuat cause v5. Sejak 24 Desember 2026 nilainya di Production `default`: setiap cause baru adalah v5, sedangkan cause `v2` sampai `v4` tetap terbaca dan diselesaikan menurut aturannya sendiri (bukti, tiga penilaian donatur, lalu pencairan). Kalau harus mundur, pakai `preview`, jangan pernah `off`. Dengan `preview`, cause v5 yang sudah ada tetap terbuka lewat tautannya dan penggalangnya tetap bisa menarik dana, tetapi hanya user id di `SALAPI_USDC_ROLLOUT_OWNERS` yang bisa membuat yang baru dan tidak ada daftar yang menampilkannya. Dengan `off`, uang yang ada di dalamnya ikut tersembunyi dari penggalangnya. Teks landing, README, dan dokumen menjelaskan keadaan `default`, jadi kalau mundur, kembalikan juga PR teksnya.

Nilai `default` juga memasukkan v5 ke daftar cause di Home, Causes, Saved, dan Sign in. Daftar USDC dibaca utuh: kalau katalog v3, v4, atau v5 tidak terbaca, daftar yang sudah tampil tetap dipakai, dan Home atau Causes yang belum punya daftar menampilkan galat, bukan daftar tanpa sebagian cause. Katalog menyimpan jawaban baik terakhirnya (tab yang baru berdonasi membaca langsung, tanpa salinan itu), jadi saat yang paling rawan adalah sebelum v5 pernah terbaca. Karena itu, segera sesudah sakelar menjadi `default`, dan setiap kali alamat kontrak v5 diganti selama `default`, buka `https://salapi.app/api/public/cause-campaign-v5/catalog?offset=0&scope=browse`: jawabannya harus 200 dengan `listed: true`, dan bacaan itu sekaligus mengisi salinannya. Kalau tetap 503 sesudah diulang, kembalikan ke `preview`.

`CAUSE_V5_PRACTICE_EXCHANGE` (hanya di Production, dipasang sejak masa `preview`) adalah alamat exchange latihan di Testnet yang ditawarkan saat penggalang menarik dana, alamat publiknya ada di [deployments.md](deployments.md). Kalau kosong, formulir tarik dana terbuka tanpa alamat, dan penggalang biasa tidak punya tujuan yang menerima USDC Testnet. Cause v5 hanya bisa dihentikan untuk seterusnya dengan perintah `freeze` milik kunci admin; caranya ada di [cause-v5-money-rules.md](cause-v5-money-rules.md).

## KYC (Didit)

Sejak 24 Desember 2026 sekitar 14:49 WIB, pemeriksaan identitas di Production memakai Didit mode live: KTP dan selfie sungguhan, walau Salapi tetap di Stellar Testnet. Selama Didit terpasang, akun yang belum lolos tidak bisa meluncurkan cause baru, dan waiver KYC Testnet tidak lagi berlaku untuk peluncuran `v5`. Pencairan cause `v2` sampai `v4` tetap mengikuti `CAUSE_V2_TESTNET_KYC_WAIVER`. Donasi, Send, dan Receive tidak meminta KYC. Setelannya:

- `NEXT_PUBLIC_KYC_PROVIDER` tidak dibaca lagi sejak Sumsub dihapus dari kode: Didit satu-satunya penyedia. Nilainya boleh dibiarkan.
- `NEXT_PUBLIC_DIDIT_ENVIRONMENT=live` memilih mode live. Tanpa nilai ini app memakai mode Sandbox dan membaca `DIDIT_*`, bukan `DIDIT_LIVE_*`. Kedua `NEXT_PUBLIC_*` ditanam saat build, jadi perubahannya baru berlaku sesudah redeploy.
- `DIDIT_LIVE_API_KEY` (rahasia), `DIDIT_LIVE_KYC_WORKFLOW_ID` (perorangan), dan `DIDIT_LIVE_KYB_WORKFLOW_ID` (organisasi) wajib ada ketiganya. Kalau salah satu kosong, app menganggap KYC belum terpasang: layarnya menampilkan "not connected" dan cause bisa diluncurkan lagi tanpa KYC selama waiver Testnet aktif.
- `DIDIT_LIVE_WEBHOOK_SECRET` (rahasia) memeriksa tanda tangan `https://salapi.app/api/webhooks/didit`. Kalau kosong, webhook menjawab 503, tetapi status tetap terbaca saat pengguna membuka layarnya.

Menghapus akun tidak menghapus pemeriksaannya di Didit (keputusan Ariq, 25 Desember 2026): yang hilang hanya catatan Salapi (hasil dan tautan). Tanpa itu, orang yang ditolak bisa menghapus akun lalu datang lagi tanpa dikenali. Dua setelan di konsol Didit menentukan gunanya, dan keduanya milik Ariq:

- **Masa simpan** (Application settings, Data and privacy, [Data retention](https://docs.didit.me/console/data-retention)). Bawaannya mengikuti paket. Halaman Privasi menyebut data disimpan selama masa ini, jadi pilih angka yang bisa dijelaskan, bukan tanpa batas.
- **Tindakan untuk orang yang sudah pernah diperiksa** ("Duplicated User" dan wajah ganda di workflow). Bawaan "Duplicated User" di Didit hanya memberi catatan dan [tetap meloloskan](https://docs.didit.me/core-technology/id-verification/warnings-id-verification.md). Pilih Review supaya tim memeriksanya dulu.

Mencari pemeriksaan sebuah akun yang sudah dihapus: `vendor_data` di Didit adalah hash dari user id, alamat wallet, dan jenis pemeriksaan (`canonicalDiditVendorData` di `web/lib/server/diditKyc.ts`), dan `usdc_grants` masih menyimpan user id serta alamat wallet itu. Kalau ada yang meminta datanya dihapus lewat email, keputusannya milik Ariq dan dikerjakan di konsol Didit.

Mengganti API key di Didit mematikan key lama, jadi pasang key baru di Vercel dan redeploy pada saat yang sama. Selama keduanya tidak cocok, KYC baru tidak bisa dimulai. Setiap pemeriksaan memakai saldo Didit (sekitar $0,33 untuk perorangan, mulai sekitar $2,40 untuk organisasi), dan Didit menolak sesi baru saat saldonya kurang. Cara cek cepat: `POST` kosong ke webhook harus menjawab 401, bukan 503.

Terbukti pada 24 Desember 2026: event tes bertanda tangan dari Didit dijawab 200, sesi baru berhasil dibuat, dan status akun yang sudah lolos terbaca. Belum dites di Production: satu KYC baru dari awal sampai lolos, dan penolakan peluncuran untuk akun yang belum KYC.

## USDC

USDC sudah aktif di Production sejak 7 Desember 2026: `SALAPI_USDC_ROLLOUT=default` (semua pengguna memakai USDC; kontrak XLM menjadi arsip yang tetap melayani refund, payout, proof, dan riwayat) dan `USDC_GRANT_MODE=signup` (setiap pendaftar baru mendapat 100 USDC Testnet, sekali per akun Google). Status dan langkah yang masih terbuka ada di [docs/usdc-migration/README.md](../usdc-migration/README.md) dan [CONTEXT.md](../usdc-migration/CONTEXT.md). Mengubah atau mematikannya adalah keputusan Ariq dan Farrel. Rollback dilakukan dengan mengganti env lalu redeploy build terbaru, jangan dengan Instant Rollback Vercel (DESIGN.md §3.7). Arti tiap nilai:

- `SALAPI_USDC_ROLLOUT` (`web/lib/server/usdcRollout.ts`): `off` default, juga untuk nilai lain, berarti XLM seperti biasa. `preview` memberi USDC hanya ke user id di `SALAPI_USDC_ROLLOUT_OWNERS`; di Production, daftar kosong berarti `off`. `default` memberi USDC ke semua orang dan menjadikan Cause v2 serta vault `legacy-v4` arsip.
- Grant 100 USDC Testnet (`web/lib/server/usdcGrants.ts`): `USDC_GRANT_MODE=signup` langsung mulai memberi grant ke wallet baru, termasuk lewat Vercel Cron `/api/cron/usdc-grants` setiap 10 menit (`web/vercel.json`; `.github/workflows/usdc-grants.yml` tinggal cadangan manual). Nilai lain berarti `off`, dan deployment Preview atau Development selalu `off`. Setelan lain: `USDC_GRANT_SINCE` (kosong berarti app tidak memberi grant ke wallet mana pun), `USDC_GRANT_DAILY_CAP` (default 200), `USDC_GRANT_TREASURY_MIN_XLM` (50), `USDC_GRANT_EPOCH` (1), dan `USDC_GRANT_REFERRAL_RESERVE` (200). Nilai yang salah format mematikan grant.
- `REFERRAL_REWARD_TREASURY_SECRET` dan `REFERRAL_REWARD_TREASURY_PUBLIC` (`web/lib/server/usdcTreasury.ts`) adalah treasury yang membayar grant dan referral. Treasury hanya dipakai bila secret cocok dengan public key.
- Isi env grant dan treasury hanya di environment Production Vercel. Deployment Preview tidak boleh memegangnya.
- Kontrak USDC sudah di-deploy pada 4 Desember 2026 dan dipin di kode (`CONTRACTS.causeCampaignV3Usdc` dan `CONTRACTS.disasterV4Usdc`), dengan catatan di [docs/operations/deployments.md](deployments.md). `scripts/deploy-disaster-v4-usdc-testnet.sh` dan `scripts/deploy-cause-campaign-v2-usdc-testnet.sh` (dry run kecuali `--execute`) hanya untuk deploy ulang dengan otoritas yang ditentukan Ariq. `web/scripts/verify-usdc-deployments.mts` memverifikasinya.

## Isi saldo dan Tarik dana (ramp)

`SALAPI_RAMP` (`web/lib/server/rampRollout.ts`) membuka Isi saldo dan Tarik dana dengan uang lokal di `/topup` dan `/withdraw`. Mitranya `testanchor.stellar.org`, server uji milik Stellar Development Foundation: USDC Testnet benar-benar berpindah, sisi banknya simulasi. Tidak ada kunci atau akun yang perlu dipasang, dan mitra hanya menerima alamat wallet, nominal, nomor referensi, serta data contoh tetap, bukan data pengguna.

- `off` adalah default, juga untuk nilai lain: kedua layar seperti sebelumnya dan tidak ada order baru.
- `preview` membukanya hanya untuk user id di `SALAPI_USDC_ROLLOUT_OWNERS`.
- `default` membukanya untuk semua pengguna yang masuk. Nilai di Production sejak 25 Desember 2026, sesudah satu isi saldo dan satu tarik dana diuji dalam mode `preview`. Wallet passkey belum bisa memakainya.

Terapkan migrasi `20261224140000_ramp_orders` sebelum menyalakannya. Tanpa tabel itu app menganggap fiturnya `off`. Untuk mundur, ganti nilainya menjadi `off` lalu redeploy build terbaru: cron `/api/cron/transaction-receipts` (tiap 10 menit) tetap menyelesaikan order yang sudah terbuka dan tidak pernah mengirim uang. Selama `off` atau `preview`, pengguna lain tidak bisa membuka halaman order mereka, jadi tunggu dulu sampai tidak ada order terbuka di panel admin. Tabelnya jangan dihapus selama masih ada order terbuka. Batasnya ada di kode: 1 sampai 10 USDC per order, lalu 5 isi saldo dan 20 tarik dana (setiap kali rincian tarik dana dibuka dihitung satu) per orang dalam 24 jam. Akun tidak bisa dihapus selama ordernya masih berjalan.

Pantau di `admin.salapi.app/?section=ramp`: order yang terbuka lebih dari 30 menit ditandai Macet dan muncul di digest harian, begitu juga yang gagal. Yang bertanda "Gagal sesudah USDC keluar" berarti USDC pengguna sudah di mitra tanpa pencairan penuh yang terkonfirmasi, termasuk kalau mitra mencairkan sebagian dan mengembalikan sisanya; mitra uji tidak pernah mengembalikannya sendiri dan Salapi tidak menggantinya otomatis. Kalau mitra menyebut satu transaksi pengembalian dan Horizon menunjukkannya masuk ke wallet itu dengan memo order yang sama, halaman order pengguna menampilkan jumlah yang kembali (penuh atau sebagian), tetapi panel dan digest tetap menghitungnya gagal karena `ramp_orders` belum punya kolom untuk itu. Order yang baru dicairkan mitra sesudah app berhenti menunggu (24 jam) juga tetap gagal di panel, sementara halaman pengguna menampilkannya selesai. Selama belum jelas apakah USDC-nya kembali, akun tidak bisa dihapus dan wallet tidak bisa dipindah ke passkey, paling lama 24 jam sejak USDC keluar.

## Sponsor fee jaringan

Sejak 8 Desember 2026 sekitar 17:28 WIB, Production memakai `NETWORK_FEE_SPONSOR_MODE=on` dengan batas fee `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS`, sejak 22 Desember 2026 malam `1000000000` (100 XLM per transaksi, karena sewa data Testnet melonjak; sebelumnya 10 lalu 2,5 XLM). Akun sponsor `GB7IAQ…RJDU` membayar fee transaksi pengguna yang disiapkan dan dikonfirmasi (fee-bump) selama di bawah batas fee, 50 transaksi, dan 200 XLM per wallet per 24 jam (dua batas per wallet itu berlaku bersamaan). Pendaftaran baru berhenti saat akun sponsor tinggal 1.000 XLM. Di atas batas itu transaksi ditolak tanpa terkirim dan tidak pernah dibebankan ke XLM pengguna. Langkah trustline di layar referral belum disponsori. Sponsor juga membayar reserve akun wallet baru dan trustline dari Enable USDC manual, jadi wallet baru yang dibuat saat sign-in mulai dengan 0 XLM. Reserve wallet baru sudah terbukti di Production pada 8 Desember 2026: sign-up @sopranos mulai dengan 0 XLM, lalu pendaftaran username dan Send-nya dibayar sponsor. Donasi v3 dari wallet 0 XLM juga sudah terbukti pada 9 Desember 2026 (1 USDC dari @sopranos, fee dibayar sponsor). Enable USDC manual dari wallet 0 XLM belum diverifikasi. Trustline dari grant 100 USDC tetap disponsori treasury, dan akun yang belum ada saat grant berjalan dibuat oleh sponsor seperti saat sign-in, bukan Friendbot. Rincian, bukti, dan pertanyaan yang masih terbuka ada di [docs/usdc-migration/FEE-SPONSORSHIP.md](../usdc-migration/FEE-SPONSORSHIP.md). Mengubah atau mematikannya adalah keputusan Ariq, dikoordinasikan dengan Farrel yang meminta fitur ini. Wallet 0 XLM sudah ada sejak 8 Desember 2026, jadi mematikannya membuat wallet itu tidak bisa membayar fee.

## Pilot settlement Sprint 2

`/sprint-2/settlement` (`web/lib/server/sprint2Campaign.ts`) menjalankan kontrak `contracts/sprint2-campaign` di Stellar Testnet dengan USDC Circle: rilis ke tiga pihak dan refund penuh untuk bukti Instawards Sprint 2.

| Setelan | Arti |
|---|---|
| `SPRINT2_SETTLEMENT_CONTRACT` | ID kontrak (C...) dari deploy Testnet. Harus sama dengan `CONTRACTS.settlementPilotUsdc` di `web/lib/server/stellar.ts`, yang dijaga penjaga TTL harian. |
| `SPRINT2_SETTLEMENT_TREASURY` | Alamat treasury yang dikunci kontrak itu, yaitu wallet fee utama (`USDC_WITHDRAWAL_FEE_WALLET` di `web/lib/usdc.ts`). |
| `SPRINT2_SETTLEMENT_PLATFORM_BPS` | Bagian Salapi, `200` (2%). |
| `SPRINT2_SETTLEMENT_CAP_BPS` | Batas gabungan, `700` (7%). Bagian penggalang paling banyak adalah sisanya, 5%. |
| `SPRINT2_SETTLEMENT_OWNERS` | User id Supabase yang boleh bertindak di Production, dipisah koma. |

- Di Production, kosong berarti halamannya tertutup untuk semua orang. Kalau terisi, siapa pun boleh membaca kampanye, langkah, dan tautan transaksinya tanpa masuk (keputusan Ariq, 26 Desember 2026), karena semuanya sudah publik di Stellar Testnet. Hanya akun terdaftar yang bisa bertindak; server menolak semua aksi dari akun lain. Preview dan development lokal membolehkan semua akun yang masuk.
- Jangan menutup halaman ini selama Stellar masih menilai Sprint 2, karena catatan buktinya menunjuk ke sini.
- Empat setelan pertama harus sama persis dengan `settings` di kontrak. Kalau berbeda, halaman menyebut kontraknya tidak terbaca atau setelannya tidak cocok, dan tidak ada yang bisa disiapkan.
- Terapkan migrasi `20261209123000_sprint2_settlement_receipts`, lalu `20261225181000_sprint2_settlement_expired`, sebelum mengisi setelannya. File kedua wajib: `20261217130000` sudah berjalan di Production saat tabelnya belum ada, jadi tanpa file kedua tabelnya menolak status `expired` dan satu transaksi yang hilang mengunci wallet itu dari semua aksi pilot berikutnya.
- Untuk menutup lagi, kosongkan `SPRINT2_SETTLEMENT_OWNERS` lalu redeploy build terbaru. Sebelum itu, selesaikan rilis atau refund setiap kampanye yang masih memegang USDC, karena aksinya ikut tertutup. Kontraknya sendiri tetap berjalan di Testnet.

## Wallet fee Salapi

Halaman Fee masuk di `admin.salapi.app/?section=fee-wallets` menampilkan fee yang terkumpul dan bisa memindahkan USDC Testnet dari wallet fee Salapi. Fee jaringannya dibayar sponsor fee di atas; saat sponsor mati, tidak ada yang dikirim dan XLM wallet itu tidak dipakai.

| Setelan | Wallet | Arti |
|---|---|---|
| `SALAPI_FEE_WALLET_SECRET` | `USDC_WITHDRAWAL_FEE_WALLET` di `web/lib/usdc.ts` (utama) | Kunci wallet itu. Kosong atau kunci alamat lain: wallet hanya bisa dilihat. |
| `SALAPI_FEE_WALLET_SECOND_SECRET` | `SALAPI_SECOND_FEE_WALLET` di `web/lib/usdc.ts` (kedua) | Sama, untuk wallet kedua. |

- Isi hanya di environment Production, tidak pernah di Preview (ditolak di sana). Panel menyebut nama setelan yang kurang, tidak pernah isinya. Kunci wallet utama terpasang sejak 26 Desember 2026: pemindahan 0,01 USDC dari wallet itu berhasil di Testnet dengan fee jaringan dibayar sponsor ([transaksi](https://stellar.expert/explorer/testnet/tx/e5498234aac7c49d1fdb41433ca91c0f20b62491d95ada4e4fdda323c9824242)). Wallet kedua belum pernah dipindahkan lewat panel, jadi kuncinya belum terbukti.
- Wallet lama (`SALAPI_FORMER_FEE_WALLET`) milik anggota tim, jadi hanya bisa dilihat dan tidak punya setelan kunci.
- Tabel `fee_wallet_moves` (migrasi `20261225100000_fee_wallet_moves.sql`) harus ada dulu. Tanpa tabel itu saldo dan fee tetap tampil, tetapi tidak ada yang bisa dipindahkan.
- Pemindahan yang tetap "Belum jelas" diperiksa lagi dari hash yang sama setiap kali panel dibuka. Cara menutupnya dengan tangan ada di komentar migrasi itu.

### Catatan fee di panel admin

Ringkasan, Fee masuk, dan Gas fee membaca tabel `fee_ledger`: salinan setiap perubahan isi tiga wallet fee dan wallet gas dari Stellar Testnet.

- Terapkan migrasi `20261225110000_fee_ledger.sql` sebelum kode yang memakainya di-deploy. Tanpa tabel itu ketiga halaman menjawab 503, menyebut migrasinya, dan tidak menampilkan angka. Halaman admin lain tetap terbuka.
- Migrasi `20261226031000_fee_ledger_reads.sql` mencatat kapan tiap wallet terakhir dibaca sampai habis, dan boleh diterapkan sebelum atau sesudah kodenya. Tanpa tabel itu, wallet yang lama tidak bergerak dianggap baru terbaca sampai catatan terakhirnya, jadi halaman menandai hari sesudahnya "belum terbaca" sampai pembacaan baru selesai.
- Cron `/api/cron/fee-ledger` menyalin yang baru setiap jam, menit ke-10, dan butuh `CRON_SECRET`. Halamannya juga menyalin yang baru saat dibuka. Alamat wallet gas dibaca dari kunci sponsor, atau dari `NETWORK_FEE_SPONSOR_PUBLIC` saat kuncinya tidak bisa dipakai.
- Cron menjawab 503 dan menulis alasannya di log kalau salinannya belum lengkap, tidak cocok dengan saldo di Stellar, atau tersimpan dengan aturan jenis fee yang lama. Untuk yang terakhir, pemilik menjalankan `truncate public.fee_ledger;` dan cron berikutnya mengisi ulang semuanya.
- Semua angka dan grafik panel menghitung orang asli dan akun tim, termasuk admin (keputusan owner 28 Des 2026, `isCounted` di `web/lib/admin-users.ts`): tim adalah `SALAPI_ADMIN_USER_IDS` dan `SALAPI_TEAM_USER_IDS`. Akun simulasi, load test, tes, dan wallet tanpa akun tidak dihitung, tetapi tetap ada di riwayat, redup dan berlabel. Akun lain ditandai tim atau tes dari halaman akunnya di panel, tanpa mengubah setelan dan tanpa redeploy.

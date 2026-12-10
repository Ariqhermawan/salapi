# Handoff Salapi: layar tampil utuh sekaligus, landing pas satu layar, motion number-flow dan react-bits (10 Desember 2026)

> Disalin apa adanya dari worktree sesi investigasi, 10 Des 2026 siang. Pekerjaan landing (§4.I, PR 5, keputusan 9) dikerjakan sesi landing terpisah.

Dokumen ini untuk AI atau developer yang melanjutkan pekerjaan di repo `Ariqhermawan/salapi` (Next.js 16 di `web/`, Stellar Testnet). Semua waktu dalam WIB. Ikuti `CLAUDE.md` di root repo untuk alur rilis: branch dari `origin/main`, tes, PR, CI hijau, merge, cek Production, laporan Hasil/Tes/Bukti.

## 1. Status

- **Investigasi selesai, belum ada kode yang diubah.**
- Penelusuran 10 Des pagi: lima area dibaca dari kode sampai ujung, ditambah ukuran `curl` ke endpoint publik salapi.app dan ukuran tinggi layar di dev server lokal.
  - Setiap area ditelusuri sekali, tanpa tahap peninjau terpisah, untuk menghemat kuota.
  - Delapan klaim terpenting sudah dicek ulang langsung di kode dan semuanya terbukti. Tanda ✔ di §4 menandai klaim itu.
- **Rincian lengkap per area** (file:line, tes, risiko) ada di folder [`handoff-findings/`](handoff-findings/) di samping dokumen ini:
  - `home.md`
  - `cause-donate.md`
  - `you-activity-vault.md`
  - `one-page-landing.md`
  - `motion.md`

  Folder ini sudah disalin ke `docs/handoff/2026-12-10-instant-screens/` (PR 0 di §6).
- Branch lokal `perf/instant-screens` (dari `origin/main` `f9530c5`) masih kosong. Mulai dari `origin/main` terbaru saja.
- **Belum terverifikasi:** semua yang butuh login atau perangkat nyata. Itu mencakup urutan paint di Android, durasi skeleton Donate, perilaku router saat Done di build Production, dan apakah bacaan pool Vault sesudah konfirmasi sudah memuat kontribusi baru.
- Sudah live sebelumnya, jangan dikerjakan ulang: PR #299, #302 sampai #315, dan #317 sampai #322. Ringkasannya ada di `docs/handoff/2026-12-09-sesi-claude.md` §7 dan `docs/handoff/2026-12-10-try-the-app.md`.

## 2. Laporan owner (Ariq, 10 Des 2026)

**Bukti:**
- Rekaman layar `C:\Users\Lenovo\Downloads\Screenrecording_20261210_092520.mp4`: Android Chrome, 720 x 1600, 219,8 detik, direkam 09.25 WIB dengan akun @kingponzi69.
- 12 screenshot di chat.

| No | Layar | Yang terjadi | Yang diminta |
|---|---|---|---|
| 1 | Landing `salapi.app` di HP | Layar biru kosong sekitar 1 detik. Lalu landing yang lebih tinggi dari layar: kartu terpotong, ada scrollbar | Landing pas satu layar HP |
| 2 | Try the App, lalu Home | Home tampil tanpa baris LIVE. 1 sampai 2 detik kemudian baris itu muncul dan mendorong Causes ke bawah | Langsung Home lengkap |
| 3 | Daftar Causes, lalu `/cause/v3-16` | Skeleton sekitar 1 detik. Lalu organizer tampil sebagai `GDCBP5...535L` dengan avatar huruf sekitar 2 detik. Baru kemudian `@ekofirmanto` dengan foto | Langsung tampilan akhir |
| 4 | Donate `/donate/v3-16` | Skeleton, lalu layar nominal tanpa foto cause, lalu fotonya | Langsung lengkap |
| 5 | You | "Loading your profile" dengan Username kosong, lalu profil lengkap. Seluruh daftar bergeser | Tidak boleh bergeser |
| 6 | Create cause di bingkai HP komputer | Dengan kartu "You have an unfinished cause", layar bisa di-scroll sampai "Powered by Stellar" | Layar satu halaman tidak boleh bisa di-scroll |
| 7 | Motion | Owner menyebut number-flow dan react-bits: "Animated React components nya masi terasa kurang smooth" | Lihat §3 |

**Temuan tambahan dari rekaman:**
- **Sesudah donasi, lalu Done:** halaman cause sempat menampilkan alamat wallet organizer dan angka lama "5.88 USDC raised" sebelum "10.78". Daftar `/causes` lebih lama lagi bertahan di 5.88 USDC dan 1.89%.
- **Sesudah kontribusi Vault:** Home tampil "Welcome to Salapi" tanpa @username dan kartu saldo kosong sekitar 2 detik.
- **Vault:** celengan kosong dengan "Reading…", lalu celengan penuh. Sesudah Contribute lalu Done, celengan kembali kosong.
- **Activity:** ada satu frame kosong. Membuka receipt menampilkan layar kosong, lalu skeleton, baru receipt.

## 3. Keputusan owner (10 Des 2026, sekitar 09.40 WIB) dan risiko yang perlu dikonfirmasi

1. **Landing di HP tetap ada, tetapi layar pertamanya pas satu layar HP.** Tanpa layar biru kosong, tanpa celah, tanpa konten terpotong. Try the App di layar sentuh sudah langsung ke `/app` sejak PR #321; jangan diubah.
2. **Motion: keempat pilihan disetujui.**
   - `@number-flow/react` untuk semua angka uang yang berubah. Ini menggantikan `Money` dari PR #322.
   - Gaya react-bits untuk konten dan kartu yang masuk.
   - Baris daftar yang muncul berurutan.
   - Count-up dari 0 saat angka pertama tampil.
3. **Aturan umum:** setiap layar tampil utuh sekaligus dengan data asli, dan tidak ada yang bergeser sesudah tampil pertama. Layar yang dirancang satu halaman tidak boleh bisa di-scroll.

**Keputusan owner 10 Des 2026, sesudah investigasi: "Hanya perubahan nyata".** Ini menggantikan poin 2 bagian count-up dan animasi masuk.
- Angka hanya beranimasi bila nilainya benar-benar berubah, yaitu dari salinan tersimpan ke jawaban baru, atau sesudah transaksi terkonfirmasi. Tidak pernah count-up dari 0.
- Animasi masuk kartu dan daftar berurutan hanya berjalan saat pindah layar (RouteMotion), tidak saat data tiba dan tidak pada tampilan pertama.
- Alasannya: count-up dari 0 menampilkan angka antara yang bukan data asli (CLAUDE.md "Mock bukan hasil"), menggerakkan layar sesudah tampil pertama, dan bertentangan dengan source v4.2 "Nothing plays on first load".

Semua keputusan ini di luar source v4.2. Tulis baris keputusannya ke `docs/product/plan-v42.md`.

## 4. Akar masalah per layar (terverifikasi di kode)

Path relatif ke `web/`. ✔ = sudah dicek ulang langsung di kode pada 10 Des.

### A. Home

**A1. Baris LIVE muncul belakangan** [Pasti]

Akar masalah:
- `components/HomeDonationTicker.tsx` mengembalikan null selama daftar donasinya kosong.
- Donasi terbaru baru dibaca sesudah katalog siap (`app/page.tsx:159-172`, ditunda `setTimeout 0` di `:148`).
- Hasilnya hanya disimpan di memori (`lastPublic.recent`). Salinan itu dipakai lagi hanya kalau objek katalog yang sama persis (`:192`). Akibatnya setiap pembukaan dingin mulai tanpa ticker.
- Endpoint `recent-donations` di-set `no-store`, terukur 0,80 sampai 0,99 detik saat hangat dan 1,69 detik saat dingin. Katalog sendiri 0,12 sampai 0,15 detik.
- Tinggi baris 48 px + margin 12 px.

Source:
- Baris LIVE langsung ada karena datanya sinkron. Source tidak menyediakan ruang kosong untuk baris ini.

Perbaikan:
- Simpan jawaban ticker (data publik) di perangkat, dikunci dengan id cause, umur maksimal sekitar 10 menit.
- Gambar salinan itu sebelum paint (`useLayoutEffect`), lalu selalu ganti dengan jawaban baru.
- Mulai baca ticker bersamaan dengan katalog bila id cause tersimpan.
- Opsional: beri cache edge pendek di `causeRecentDonationsGET` (`lib/server/causePublicRoutes.ts`), misalnya `s-maxage` 15 detik dan `stale-while-revalidate` 60 detik.

**A2. Placeholder Causes 3 kotak grid lalu 2 kartu lebar** [Pasti]

Akar masalah:
- `components/HomeCausePicks.tsx:112-116` selalu memakai `data-count={3}`.
- Anak pertama grid adalah span sr-only, jadi aturan "anak pertama lebar penuh" mengenai span itu. Hasilnya bentuk 2+1 yang tidak pernah muncul di tampilan akhir.
- `lastPublic` (katalog dan pool vault) hanya ada di memori (`app/page.tsx:31`).

Perbaikan:
- Simpan katalog publik dan angka vault di perangkat, lalu gambar sebelum paint.
- Skeleton meniru bentuk akhir: pindahkan span sr-only dan pakai jumlah kartu terakhir.

**A3. Sesudah tulis uang, username dan saldo hilang** [Pasti ✔]

Akar masalah:
- `isMoneyKey` memasukkan `homeWallet` (`lib/ui/private-cache.ts:45`).
- Entri itu berisi `{ wallet, handle, ownerId }` (`app/home-read-actions.ts:14-20`), jadi @username ikut terhapus bersama saldo.
- Tanpa handle, `PrototypeHomeScreen.tsx:208-210` menampilkan teks tamu.
- Home tidak terpasang selama layar tulis terbuka, jadi tidak ada yang membaca ulang di belakang.

Perbaikan:
- Simpan handle di kunci sendiri yang bukan kunci uang.
- Sesudah tulis terkonfirmasi, baca ulang saldo di belakang dengan pola `keepActivityAfterWrite` (`lib/ui/private-read.ts:85`). Panggil dari tempat yang sama: `CauseV2DonationScreen.tsx:540`, `SendScreen.tsx:507`, `useUnresolvedSubmission.ts:51`.
- Pengguna masuk dengan handle yang belum diketahui: tampilkan baris setinggi tetap, bukan teks tamu.

### B. Halaman cause

**B1. Organizer tampil sebagai wallet mentah** [Pasti ✔]

Akar masalah:
- Server sudah membaca `username_of` di `publicCauseV2Display` (`lib/server/causeCampaignV2.ts:192-203`).
- Nilainya dipakai untuk eyebrow "Organized by" (`components/screens/CauseV2DetailScreen.tsx:404`), tetapi tidak diberikan ke `<CauseOrganizerRow>` (`:485`).
- Komponen itu mengambil ulang `/api/public/cause-organizers/<wallet>` di klien. Pembacaan dingin 2,30 detik, hangat 0,11 detik (memori proses 30 detik).
- Scope ringkasan ini tidak di-cache di edge (`route.ts:27` hanya untuk scope profile).
- TTFB halaman cause 1,2 detik.

Perbaikan:
- Teruskan `handle` dan `photoUrl` dari server.
- Baca `readPublicAccountPhotos` paralel dengan `username_of`.
- Fetch di klien cukup untuk rating saja.
- Tambahkan cache modul per wallet di `usePublicCauseOrganizer`.

### C. Donate

**C1. Skeleton dan foto cause belakangan** [Pasti untuk URL; durasi belum terverifikasi]

Skeleton:
- `CauseV2DonationRoute.tsx` membaca secara berurutan: `readAccountWallet`, lalu `publicCauseV2Detail`, lalu `publicCauseV2Display`.
- Dua bacaan pertama bisa dijalankan dengan `Promise.all` (baris 30-31).

Foto cause belakangan:
- Thumbnail di `CauseV2DonationScreen.tsx:631` dan `:765` memakai `<img src={cover}>` berupa file asli Supabase: sekitar 1500 px, 180 sampai 350 KB, `no-cache`.
- URL-nya berbeda dari kartu daftar (`next/image`) dan halaman detail (`MediaImg`), jadi tidak pernah diambil dari cache.

Perbaikan:
- Ganti thumbnail dengan `MediaImg` / `mediaSources(cover, "72px", { max: 256 })`.

### D. Total basi sesudah donasi

Akar masalah:
- **Edge:** katalog di-cache dengan `max-age=60, stale-while-revalidate=86400` (`lib/server/publicCatalogSnapshot.ts:19`) ✔. Terukur `Age: 267`, `X-Vercel-Cache: STALE`.
- **Server:** `unstable_cache` dengan revalidate 60 detik dan tag `public-cause-catalog`. Tag ini tidak pernah di-invalidate: `revalidateTag`/`updateTag`/`revalidatePath` tidak ada di kode sama sekali ✔.
- **Router:** Done memakai `history.go(-n)` lalu `router.refresh()` (`useExitFlow.ts`). Akibatnya payload lama (5.88) tampil dulu, baru diganti 10.78 [Kemungkinan Besar].
- `lib/cause-v2-just-donated.ts` hanya menambah baris Activity, tidak mengubah angka raised.

Perbaikan:
- Server action konfirmasi donasi memanggil `updateTag("public-cause-catalog")` bila hasilnya ok.
- Edge cache perlu dilewati sekali sesudah donasi. Pilihannya:
  - parameter `fresh=<8 hex dari tx hash>` yang divalidasi ketat dan masuk allowlist query; atau
  - menurunkan SWR edge.
- Done sesudah donasi terkonfirmasi memakai `router.replace`.
- **Jangan** menambahkan nominal donasi ke angka secara lokal: `netTotal` sudah dipotong fee organizer dan Salapi, jadi angkanya akan salah.

### E. You

Akar masalah [Pasti ✔ untuk kunci uang]:
- `components/screens/SettingsScreen.tsx` memulai semua state sebagai loading.
- Salinan tersimpan baru dibaca di `useEffect` lewat `privateCacheOwner()` yang async, jadi minimal satu frame loading selalu tampil.
- `PRIVATE_KEYS.you` termasuk kunci uang (`private-cache.ts:45`), padahal isinya hanya handle, alamat, email, dan jumlah cause. Karena itu kontribusi Vault ikut menghapusnya.
- Tampilan loading tidak punya baris wallet, jadi sekitar 22 px lebih pendek.
- Jumlah cause menunggu bacaan foto, dan foto hanya disimpan di memori (`persist: false`).

Perbaikan:
- Keluarkan `you` dari `isMoneyKey`. Hapus kunci itu secara spesifik saja: `completeUsername`, create/manage cause, dan simpan cause.
- Baca salinan secara sinkron di render pertama seperti `lib/ui/useOwnedAccountRead.ts:26-28`.
- Buat geometri loading sama persis dengan tampilan akhir.

### F. Activity dan receipt

Akar masalah [Pasti]:
- `components/screens/ActivityScreen.tsx:176` memulai `owner` sebagai `undefined`, jadi frame pertama menampilkan kartu "Checking your account…".
- Padahal `knownOwner()` dan salinan Activity sudah tersedia secara sinkron.
- `/activity` tidak punya `loading.tsx`.
- Baris memakai `prefetch={false}` (`:583`).
- Halaman receipt menunggu `currentWalletActivity(null, detail)` tanpa cache.

Perbaikan:
- Isi `owner` dan riwayat secara sinkron dari salinan.
- Buat skeleton berbentuk daftar.
- Tambah `app/activity/loading.tsx`.
- `app/activity/[id]/loading.tsx` merender `TransferActivityDetail` dari item di salinan daftar. Halaman server tetap menggantikannya.

### G. Disaster Vault

Akar masalah [Pasti ✔]:
- `pool` di `components/screens/TransparencyScreen.tsx:186` mulai dari `null`, lalu diisi Server Action `disasterV4State` sesudah mount.
- Contribute adalah rute terpisah, jadi Done membuat ulang layar dari nol.
- Selama loading, `components/DisasterControls.tsx:237` menggambar **celengan kosong**, yang secara visual berarti saldo nol.
- Feed menampilkan skeleton. Endpoint events terukur 3,03 detik saat dingin dan 0,10 detik saat hangat.

Perbaikan:
- Celengan kosong hanya untuk saldo 0 yang terverifikasi. Selama menunggu, tampilkan ruang dengan bentuk yang sama.
- Simpan pool terakhir per `vaultKey`, terikat owner karena `viewer` per akun.
- Pertahankan bacaan sesudah kontribusi.
- Simpan feed terakhir per `vaultKey`.
- Tombol guardian tetap menunggu bacaan baru.

### H. Layar satu halaman yang bisa di-scroll

Akar masalah [Pasti untuk angka dasar]:
- Create step 1 di bingkai HP komputer tepat 788 px dengan sisa 0 px.
- Kartu draft (`PrototypeCreateCauseScreen.tsx:920-925`) menambah 124 sampai 172 px. Kartu itu juga muncul sesudah tampilan pertama, sehingga form ikut melompat turun.
- `e2e/screen-fit.spec.ts:80-84` sengaja mengizinkan scroll bila kartu ada. Karena itu masalah ini lolos CI.

Source:
- Tidak ada kartu draft; draft dipulihkan diam-diam.
- Textarea 124 px, sedangkan aplikasi memakai 132 px.

Terukur di 360 x 640, layar yang ikut bisa di-scroll:

| Rute | Bisa di-scroll |
|---|---|
| `/send` | 48 px |
| `/activity` | 34 px |
| `/referral` | 18 px |
| `/create` | 148 px |

Perbaikan:
- Satu mekanisme bersama:
  - tanda `data-one-page` di layar satu halaman;
  - bagian yang lentur mengalah lebih dulu, seperti pola Home #317;
  - satu E2E `one-page-screens` di beberapa ukuran plus bingkai komputer;
  - hapus pengecualian di `screen-fit`.
- Tawaran draft dipindah ke tombol kecil di header.

### I. Landing di HP

Akar masalah [Pasti ✔]:
- **Tirai:**
  - Tirai dipasang di semua ukuran layar (`public/landing/index.html:36-80`).
  - Untuk kunjungan dingin, `landing.js:259-265` memaksa tirai tampil minimal 800 ms. Gambar di tirai baru muncul sesudah 300 ms, jadi awalnya murni biru kosong.
  - Source tidak punya tirai.
- **Tinggi:**
  - `.lp` tidak punya tinggi tetap.
  - Tinggi dokumen 1129 sampai 1151 px, jadi kelebihan 219 sampai 511 px.
  - Statistik 120 px tidak muat di layar HP mana pun.

Perbaikan:
- Hapus batas minimal 800 ms dan jangan pasang tirai di layar di bawah 640 px untuk kunjungan dingin.
- Pakai `font-display: block`.
- `.lp` diberi `min-height: 100svh`, dengan bagian lentur. Jangan `overflow: clip`, supaya tetap bisa di-scroll bila huruf diperbesar.
- Sembunyikan statistik di layar pertama HP.

### J. Motion

**`@number-flow/react` 0.6.2 layak dipakai:**
- Peer React 18/19 dan ditandai `'use client'`.
- SSR memakai shadow root dengan `<style>`.
- Aman untuk CSP karena `style-src` masih `'unsafe-inline'` (`proxy.ts:98` ✔). Pertahankan itu.
- Menghormati reduced motion.
- Pembaca layar membaca angka utuh.
- Ukurannya sekitar 7 sampai 8 KB gzip.

Syarat sebelum dipakai:
- Buat adaptor dari nilai desimal mentah (string dari BigInt, tanpa float) ke format yang identik dengan formatter sekarang. Tes golden akan gagal kalau beda satu karakter pun.
- Bungkus dalam `components/ui/MoneyFlow.tsx` supaya bisa di-stub di tes VM.
- Cek apakah `toHaveText` Playwright bisa membaca angka di dalam shadow DOM.
- Selaraskan ulang overlay `AmountCard`.

**react-bits butuh dependency yang belum ada di repo:**

| Komponen | Butuh |
|---|---|
| AnimatedContent, FadeContent | `gsap` + ScrollTrigger |
| AnimatedList | `@hugeicons/react`, 552 baris |
| CountUp | `motion/react` |

Efek yang sama bisa dibuat dengan CSS memakai token yang sudah ada:
- `.sl-enter-rise`: naik 8 px, 300 ms.
- `.sl-stagger`: jeda `--n * 50ms`, maksimal 6 baris, hanya saat pindah layar.

Count-up tidak diperlukan, karena NumberFlow sudah menganimasikan angka dari nilai lama ke nilai baru.

Tes yang mengunci `Money`:
- `scripts/amount-field.test.mts:50-65` (harus ditulis ulang).
- Stub di `home-wallet-actions`, `prototype-home-live`, `revamp-account-i18n`.

## 5. Keputusan owner yang masih terbuka

Rekomendasi ditulis pertama.

1. **Pembukaan Home pertama kali** (belum ada salinan tersimpan): baris LIVE boleh muncul belakangan, atau sediakan ruang kosong untuknya.
2. **Salinan katalog publik** sampai sekitar 10 menit boleh tampil sambil dibaca ulang: ya.
3. **Rating organizer di halaman cause:** muncul belakangan di baris yang sama, atau disembunyikan sampai server bisa membacanya dari cache.
4. **Cache edge katalog sesudah donasi:** parameter `fresh`, atau turunkan SWR.
5. **Frame loading Donate:** boleh menampilkan judul, foto, dan handle dari layar sebelumnya (tanpa angka progres).
6. **Foto profil:** boleh disimpan di perangkat sampai 1 jam.
7. **Vault sesudah Contribute:** tampilkan bacaan sesudah penulisan (perlu satu kontribusi Testnet untuk membuktikan), atau skeleton berbentuk sama.
8. **Create:** tawaran draft jadi tombol di header; textarea kembali 124 px seperti source.
9. **Statistik landing di HP:** disembunyikan di layar pertama, dan tirai dingin di HP dihapus.
10. **Motion:** ~~count-up dari 0~~ sudah diputuskan di §3 (hanya perubahan nyata). Yang masih terbuka: satu saklar reduced-motion global seperti source, atau tetap per file.
11. **number-flow** menggantikan `Money` dari source: catat di plan sebagai penyimpangan sengaja dari DESIGN.md "Money moves".

## 6. Urutan PR yang disarankan

Satu topik per PR. Cek PR terbuka yang menyentuh file yang sama dengan `gh pr list` dan `gh pr view <n> --json files`.

0. **Dokumen:** handoff ini dan `handoff-findings/` ke `docs/handoff/2026-12-10-instant-screens/`.
1. **Salinan tersimpan dibaca sinkron di Home, You, Activity, Vault.**
   - Pola `useState(() => readCached(knownOwner(), key))`.
   - Handle Home dan `you` dikeluarkan dari kunci uang.
   - Tidak ada lagi celengan kosong, "Loading your profile", atau "Checking…" sebagai placeholder.
   - Skeleton dengan bentuk yang sama.
   - Ticker dan katalog Home disimpan di perangkat.
   
   Ini dampak terbesar, karena satu pola menutup empat keluhan.
2. **Cause dan Donate.**
   - Organizer dari server.
   - Thumbnail `MediaImg`.
   - `Promise.all`.
   - `updateTag`, cache edge dilewati, dan Done memakai `replace`.
3. **Receipt dari baris daftar** dan `app/activity/loading.tsx`.
4. **Mekanisme satu halaman**, plus Create.
5. **Landing pas satu layar HP.**
6. **number-flow**, sesudah poin 10 dan 11 di §5 dijawab.
7. **Motion CSS:** naik dan berurutan saat pindah layar.

## 7. Cara membuktikan

- **Ukuran per layar:** waktu sampai tampilan akhir, dan tidak ada layout shift sesudah tampil pertama. Ukur dengan `PerformanceObserver` tipe `layout-shift`; targetnya CLS 0.
- **Animasi saat tampil pertama:** `document.getAnimations().length === 0` pada frame pertama.
- **Emulator:**
  - AVD `SalapiAudit20261006Api36` bisa dipakai dengan Playwright `_android` (Chrome 133).
  - Buang run pertama sesudah boot, karena DNS-nya bisa 8 detik.
  - Di Git Bash, awali perintah dengan `MSYS_NO_PATHCONV=1`.
- **Rekaman:** rekam ulang alur yang sama dengan rekaman owner dan bandingkan per frame. ffmpeg ada di `C:\Users\Lenovo\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-8.1.1-full_build\bin\`.
- **Login:**
  - Jangan mengetik password di Production.
  - Pakai sesi QA @sopranos di browser pane bila masih masuk, atau minta Ariq login.
  - Jangan menekan Donate, Contribute, atau Confirm di Production tanpa izin Ariq untuk transaksi itu.
- **Tema dan bahasa:** cek Light dan Dark, dan 4 bahasa untuk setiap teks baru.

## 8. Tes yang perlu diperhatikan

**Unit:**
- Suite: `test:revamp`, `test:home-fit`, `test:landing`, `test:wallet`, `test:activity`, `test:campaign`, `test:disaster`, `test:performance`, `test:usdc`, `test:money`.
- Skrip: `scripts/amount-field.test.mts`, `scripts/private-cache.test.mts`, `scripts/settings-profile-loading.test.mts`, `scripts/home-donation-ticker.test.mts`, `scripts/landing-parity.test.mts`, `scripts/account-photo-csp.test.mts`.

**E2E:**
- `screen-fit`, `section-loading`, `home-viewport-fit`, `home-live-ticker`, `public-account-photo`, `back-after-success`, `settings-loading`, `disaster`, `security`, `ipad-phone-frame`.

**Catatan:**
- Di Windows, 4 tes sudah gagal di `main` karena masalah path: `test:market` 1, `test:performance` 3, `test:revamp` route coverage 1, `test:usdc` 2.
- Tes VM gagal dengan "Unexpected dependency" bila komponen mendapat `import` baru. Tambahkan modul itu ke peta modul tes.

## 9. Prompt siap kirim untuk AI berikutnya

> Ikuti alur di `CLAUDE.md`. Baca `SALAPI-INSTANT-SCREENS-HANDOFF-2026-12-10.md` dan kelima file di `handoff-findings/` (atau salinannya di `docs/handoff/2026-12-10-instant-screens/`). Mulai dari `origin/main` terbaru di branch baru. Kerjakan PR sesuai urutan §6, satu topik per PR, dan cek ulang setiap akar masalah di kode sebelum mengubahnya. Setiap layar harus tampil utuh sekaligus dengan data asli tanpa pergeseran, dan layar satu halaman tidak boleh bisa di-scroll. Untuk keputusan yang masih terbuka di §5, pakai rekomendasinya hanya bila Ariq sudah menyetujui; kalau belum, tanyakan dulu. Untuk motion, ikuti keputusan "hanya perubahan nyata" di §3. Jalankan `tsc`, lint, dan suite CI yang terdampak, cek di browser lebar mobile, buka PR dengan Tested dan Not checked, tunggu CI hijau untuk head yang sama, merge, lalu verifikasi di salapi.app. Laporkan dalam format Hasil, Tes, Bukti.

# Handoff Salapi: "Try the App" di HP dan iPad (10 Desember 2026)

Dokumen ini untuk AI atau developer yang melanjutkan pekerjaan di repo `Ariqhermawan/salapi` (Next.js 16, Stellar Testnet). Semua waktu dalam WIB.

> Disalin apa adanya dari worktree sesi yang menulisnya, 10 Des 2026 pagi. Ringkasan semua PR 9 sampai 10 Des ada di [catatan sesi 8 sampai 9 Des §7](2026-12-09-sesi-claude.md#7-sesudah-snapshot-dikerjakan-sesi-lain-9-sampai-10-des).

## 1. Status

**Sudah live di salapi.app.** Perubahan sudah di-push, di-merge, dan di-deploy ke Production, lalu dicek langsung di salapi.app.

| Item | Bukti |
|---|---|
| PR | [#321](https://github.com/Ariqhermawan/salapi/pull/321), di-merge 10 Des 03.26 WIB |
| Merge commit | `ee1c1d0` |
| CI PR (head `1f104a4`) | semua check lulus: `web type-check`, `web E2E (local)`, `cargo test + WASM build`, `money-path-integrity`, Vercel |
| Deploy Production | deployment 8421898409 `success` |
| CI `main` | run 48397675061 lulus |
| E2E terhadap salapi.app | run 48397820604 lulus |
| File live | `landing.js` di salapi.app identik dengan commit (sha256 `68cf530f27ed2751…`). CSS live membawa `(min-width:640px) and (pointer:fine)`. |
| Catatan cek Production | [komentar di PR #321](https://github.com/Ariqhermawan/salapi/pull/321#issuecomment-7565122011) |

Ujung `main` sekarang `0976b61` (PR #322, di-merge sesudah #321). Pada 10 Des pagi, `landing.js` di salapi.app masih identik dengan `main`, dan deploy-nya `success`.

## 2. Masalah (before)

Laporan owner, 10 Des 2026, disertai screenshot:

1. **iPad (Safari):** tap "Try the App" di landing menampilkan aplikasi di dalam mockup iPhone. Membuka `/app` langsung juga sama, karena CSS aplikasi menggambar bingkai HP untuk semua layar selebar 640 px ke atas.
2. **Android (Chrome):** tap "Try the App" membuka `salapi.app/?view=app`. Aplikasinya tampil di dalam iframe, tetapi bilah landing `Home | Try the App | EN ID PH` tetap menempel di atas.

Penyebabnya, aplikasi memilih tampilan hanya dari lebar layar:

- Lebar 640 px ke atas = bingkai HP, jadi iPad ikut mendapat bingkai.
- Halaman "phone page" landing (`?view=app`) selalu memuat aplikasi di iframe di bawah bilah landing, termasuk di HP.

Aplikasi akan didaftarkan di Play Store, jadi pengguna HP dan tablet harus mendapat aplikasinya sendiri, bukan gambar HP.

## 3. Sesudah (after)

**Aturan baru (keputusan owner, 10 Des 2026):** layar sentuh (`pointer: coarse`) selalu menampilkan aplikasi itu sendiri, layar penuh, di lebar berapa pun. Bingkai HP dan phone page landing hanya untuk komputer, yaitu mouse atau trackpad (`pointer: fine`) dengan lebar 640 px ke atas.

| Perangkat | Before | After |
|---|---|---|
| Android, tap "Try the App" | `/?view=app`, iframe + bilah landing | langsung `/app`, layar penuh, tanpa bilah landing |
| iPad, tap "Try the App" | aplikasi di dalam mockup iPhone | langsung `/app`, tanpa mockup; kolom aplikasi 390 px di tengah layar |
| iPad, buka `/app` langsung | mockup iPhone + panel samping | layar penuh, tanpa bingkai dan panel samping |
| Link bagikan `?view=app#/causes` di HP/iPad | phone page dengan iframe | diteruskan ke `/causes` (parameter kampanye ikut) |
| Laptop/desktop | phone page + gambar HP | **tidak berubah** |

Hero di halaman landing iPad tetap menampilkan gambar HP dengan tangan. Itu disengaja: hanya halaman Home landing yang boleh menggambar HP di iPad.

### Kecepatan: tap sampai Home tampil di salapi.app

Diukur dengan emulasi Playwright, halaman publik tanpa login, median 5 kali.

| Perangkat | Before | After |
|---|---|---|
| Android (Pixel 7, Chromium) | 1.369 ms | **234 ms** |
| iPad (Chromium) | belum diukur | **231 ms** |
| iPad (WebKit), tap lewat `element.click()` | belum diukur | **sekitar 410 ms** (pindah halaman sekitar 250 ms) |
| iPad (WebKit), klik Playwright | 1.957 ms | 999 ms |

- Baris "klik Playwright" mengandung sekitar 650 ms overhead dari alat klik Playwright WebKit di Windows. Navigasi langsung ke `/app` di WebKit juga hanya 240 sampai 310 ms.
- Sebagian besar waktu "before" berasal dari tirai transisi landing (minimum 1,3 detik) ditambah iframe.
- Kunjungan pertama yang dingin di Android: 600 ms.
- Semuanya di bawah 2 detik. Target 200 ms hampir tercapai di Chromium, tetapi belum di WebKit.

## 4. Yang diubah (file)

Semua di `web/`:

- `public/landing/landing.js`:
  - `const handheld = matchMedia("(pointer: coarse)")`.
  - Di layar sentuh, "Try the App" dan link hero langsung ke rute aplikasi, dengan parameter kampanye ikut.
  - `?view=app` di layar sentuh langsung `location.replace` ke rute aplikasi.
  - Di layar sentuh, iframe phone page tidak dimuat.
  - Tirai transisi tidak menunggu 200 ms saat keluar ke aplikasi.
- `app/globals.css`:
  - `@media(min-width:640px) and (pointer:fine)` = bingkai HP.
  - `@media(max-width:639px),(pointer:coarse)` = layar penuh.
- 12 CSS module (action bar, strip update, dock receipt, padding Home, Arisan, Vault, Donation, EntryFlow, WalletKit, PrototypePreviewAside): setiap aturan `min-width: 640px` yang dibuat untuk bingkai HP sekarang juga mensyaratkan `and (pointer:fine)`.
- Tes:
  - `scripts/landing-parity.test.mts` mengunci aturan ini, dan gagal kalau ada CSS di `app/` atau `components/` yang masih punya `min-width: 640px` tanpa `pointer:fine`.
  - `scripts/home-fit.test.mts` disesuaikan.
  - E2E baru dan yang disesuaikan: `e2e/security.spec.ts`, `e2e/ipad-phone-frame.spec.ts` (4 iPad, potret dan lanskap), `home-viewport-fit`, `section-loading`, `screen-fit`. Spec yang mengecek gambar HP sekarang berjalan tanpa touch (`isMobile: false, hasTouch: false`).

Tes lokal:

- E2E penuh terhadap build Production lokal: 444 lulus, 88 dilewati, 0 gagal.
- Suite unit CI: lulus, kecuali 4 suite yang memang gagal di Windows (path), sama seperti di `main`.

Service worker tidak perlu dinaikkan versinya, karena `sw.js` tidak meng-cache `landing.js` atau CSS aplikasi.

## 5. Yang belum dikerjakan atau belum dicek

1. **Belum dicek di perangkat nyata.** Semua bukti berasal dari emulasi Playwright, jadi iPad Safari dan Android Chrome milik owner adalah cek terakhir.
2. **iPad dengan trackpad (Magic Keyboard), belum terverifikasi.** Kalau Safari melaporkan `pointer: fine`, iPad itu akan mendapat tampilan komputer (gambar HP). Laptop Windows layar sentuh juga belum dicek, dan biasanya akan mendapat tampilan komputer.
3. **Keputusan owner yang masih terbuka: lebar kolom di iPad.** Sekarang aplikasi tampil sebagai kolom 390 px di tengah layar, sama dengan source. Opsi lainnya, dilebarkan khusus tablet.
4. **Target 200 ms belum tercapai di WebKit/Safari.** Angka emulasinya sekitar 410 ms, dan di Chromium sekitar 230 ms. Ide lanjutan yang belum dicoba: prefetch `/app` dari landing di layar sentuh. Ide ini belum diukur dan belum diputuskan.
5. **Persiapan Play Store belum ada.** Belum ada wrapper TWA atau Bubblewrap, dan `https://salapi.app/.well-known/assetlinks.json` masih 404. Manifest PWA sudah `start_url: "/app"`, jadi TWA nanti akan langsung membuka aplikasi. Rilis Android dan Play Console perlu izin owner dulu.
6. **Plan produk belum diperbarui.** Penyimpangan dari source v4.2 (bingkai dipilih dari pointer, bukan hanya lebar) baru dicatat di PR #321. Keputusan ini belum ditulis ke `docs/product/plan-v42.md`, padahal CLAUDE.md repo meminta keputusan owner masuk ke plan.
7. **E2E yang flaky.** `e2e/market-prices.spec.ts:306` (tinggi kartu tamu di 393/360/320 px) sekali gagal di lokal saat paralel, lalu lulus 6/6 saat diulang serial. Tidak terkait perubahan ini, dan belum diselidiki.
8. **PR lama yang menyentuh file yang sama.** #83 dan #99 (terakhir diperbarui 28 Nov, tidak aktif) menyentuh `e2e/home-viewport-fit.spec.ts` dan `PrototypeHomeScreen.module.css`. Keduanya akan konflik kalau dihidupkan lagi.

## 6. Rilis lain di jendela yang sama (dikerjakan sesi lain)

| PR | Isi | Status |
|---|---|---|
| [#320](https://github.com/Ariqhermawan/salapi/pull/320) | Activity revamp layout B (doodle per jenis, foto cause, tanggal di atas nominal), panah From/To di receipt, celengan di receipt Vault | merge `ca4ea62` 03.13 WIB. Dilaporkan live oleh sesi lain: deploy sukses, CI `main` dan E2E deployed lulus, 8 doodle di salapi.app identik dengan commit. |
| [#322](https://github.com/Ariqhermawan/salapi/pull/322) | Angka saldo Home (USDC) dan "raised" di halaman Cause bergulir memakai `Money` yang sudah ada. **Tidak memakai library number-flow**, karena repo sudah punya digit roll dari source. Juga memperbaiki screen reader yang tadinya membaca angka per digit. | merge `0976b61` 03.36 WIB. Deploy Production `success`, CI `main` dan E2E deployed lulus. Animasi saldo setelah transaksi belum dicek di salapi.app, karena butuh akun yang sudah login. |

Yang belum untuk #322:

- Animasi saldo lama ke saldo baru belum dicek dengan akun login di salapi.app.
- VoiceOver dan TalkBack belum dites langsung.
- Kalau owner tetap ingin tampilan khas number-flow, itu jadi PR lanjutan yang mengganti `Money` di semua tempat.

## 7. Aturan repo yang perlu diingat

- Hanya Stellar Testnet. Jangan baca atau cetak `web/.env.local`.
- Alur rilis ada di `CLAUDE.md` di root repo:
  - branch dari `origin/main`, lalu PR;
  - CI hijau untuk head yang sama, dengan base masih di ujung `main`;
  - merge, lalu cek deploy, CI `main`, E2E deployed, dan salapi.app.
- Laporan ke owner memakai format Hasil, Tes, Bukti dalam bahasa Indonesia, waktu WIB.

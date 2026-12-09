# Catatan sesi Claude 8 sampai 9 Desember 2026

Ini catatan serah terima untuk Claude, Codex, atau AI lain yang melanjutkan pekerjaan Salapi. Isinya: apa yang sudah dikerjakan, efek sebelum/sesudah, apa yang belum, cara kerja yang dipakai, dan jebakan teknis yang ditemukan.

Status ditulis pada 9 Desember 2026 sekitar 10:30 WIB, saat ujung `main` masih `ae093f7`. Dokumen ini adalah snapshot. Untuk keadaan terbaru tetap cek `origin/main`, [plan v4.2](../product/plan-v42.md), dan [`CLAUDE.md`](../../CLAUDE.md). Kalau dokumen ini bertentangan dengan kode, kode yang benar.

## 1. Ringkasan

Sesi ini menghasilkan 18 PR yang sudah di-merge. Semuanya untuk Stellar Testnet dan tidak menyentuh Mainnet.

- **Dokumentasi bersama:** `CLAUDE.md` dan dokumen USDC/sponsor fee disamakan dengan keadaan Production.
- **Sponsor fee jaringan:** penghalang untuk wallet 0 XLM diperbaiki, dan admin mendapat halaman Gas fee.
- **Stabilitas:** foto akun dicoba muat ulang, CI Playwright tidak lagi macet, dan satu tes waktu yang flaky diperbaiki.
- **Grant USDC:** akun yang belum ada dibuat oleh sponsor, bukan Friendbot.
- **Cause dan Create:** kartu donasi, wizard Create, bukti penerima berupa video, bukti dan video tampil di halaman cause, header Create yang tetap di atas, dan Create yang selalu terbuka kosong.

PR #289, #293, #295, dan #299 berasal dari sesi lain, bukan sesi ini.

## 2. Yang sudah dikerjakan, dengan efek sebelum dan sesudah

Waktu merge dalam WIB. "Live" berarti sudah dicek di salapi.app atau admin.salapi.app, bukan sekadar di-merge.

### 2.1 Dokumentasi bersama

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #271 | 8 Des 13:40 | Daftar suite tes di `CLAUDE.md` kurang 7 suite CI, dan catatan USDC sudah usang. | Daftar suite, env USDC, dan registry Cause v3 sama dengan `main`. |
| #272 | 8 Des 14:07 | `CLAUDE.md` masih bisa dibaca seolah-olah XLM jalur utama. | Tertulis bahwa USDC aktif di Production sejak 7 Des. |
| #273 | 8 Des 14:30 | Jumlah grant backfill di dokumen USDC tidak cocok dengan database. | 107 wallet dibayar lewat backfill, total 109 grant. |
| #279 | 8 Des 18:22 | Dokumen sponsor fee masih menyebut batas 0,25 XLM dan mode off. | Mode on, batas 2,5 XLM per transaksi, beserta tes live pertama. |
| #283 | 9 Des 00:13 | Sign-up dari wallet 0 XLM tercatat belum terverifikasi. | Sign-up 0 XLM, pendaftaran username, dan Send yang dibayar sponsor tercatat terverifikasi. |

### 2.2 Sponsor fee jaringan

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #274 (masuk ke #240) | 8 Des 16:46 | Rancangan #240 punya lima penghalang di tingkat kode untuk wallet 0 XLM. Rinciannya ada di PR. | Wallet 0 XLM bisa dibuat dengan reserve yang disponsori, dan transaksinya di-fee-bump. #240 di-merge pukul 17:01. |
| #280 | 8 Des 22:31 | Tidak ada cara melihat sisa saldo sponsor atau siapa yang memakainya. | Bagian **Gas fee** di `admin.salapi.app/?section=gas-fee` berisi saldo, perkiraan runway termasuk reserve, grafik 30 hari, pemakai terbesar, riwayat per transaksi, dan peringatan saldo. |

Hasil di Production: wallet baru mulai dengan 0 XLM, lalu pendaftaran username, Send, dan donasi v3 dibayar sponsor. Enable USDC manual dari wallet 0 XLM belum dites.

### 2.3 Stabilitas dan CI

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #286 | 9 Des 00:32 | Job E2E mengunduh 181 paket apt setiap run. Saat mirror Ubuntu macet, job kena timeout 15 menit sebelum satu tes pun jalan. | Job Playwright berjalan di image resmi Playwright tanpa unduhan apt. Tag image harus sama dengan versi package `playwright`. |
| #285 | 9 Des 00:44 | Kalau pemuatan foto akun gagal sekali, inisial langsung tampil walau akunnya punya foto (insiden di review Send @sopranos). | `AccountAvatar` mencoba memuat sekali lagi sebelum menampilkan inisial, di semua layar yang memakai komponen itu. |
| #287 | 9 Des 01:06 | Tes kutipan harga "masa depan" (+61 detik) kadang lolos batas 60 detik, sehingga CI `main` merah tanpa alasan. | Kasus tes digeser jauh melewati batas, jadi tidak flaky lagi. |

### 2.4 Grant USDC

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #290 | 9 Des 01:54 | Wallet yang dijangkau cron grant sebelum akunnya ada dibuat oleh Friendbot dengan 10.000 XLM Testnet. Kegagalan sponsor jadi tertutup, dan jalur ini tidak ada padanannya di Mainnet. | Akun yang belum ada dibuat dengan aturan yang sama seperti saat sign-in (sponsor, 0 XLM). Langkah trustline di layar referral masih belum disponsori. |

### 2.5 Cause dan Create

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #291 | 9 Des 02:05 | Kartu sukses donasi berbunyi seperti "@x · $0.01 went to the Disaster Vault", seolah organizer hanya menerima $0.01. | "Organized by @x · 1% goes to the Disaster Vault for disasters" (opsi 2 pilihan Ariq). Menyimpang dari source dan sudah dicatat di plan. |
| #292 | 9 Des 02:52 | Tujuan cause diketik bebas, draft lama terbuka tanpa penjelasan, langkah dihitung "Step / 4" lalu "Review", kolom jam tidak sejajar, dan istilah fee dalam bahasa Indonesia janggal. | Penerima dipilih dari tiga opsi (Perorangan, Organisasi, Komunitas). Langkah 5 adalah Pratinjau ("Langkah 5 / 5"), tanggal dan jam sejajar, dan istilahnya "bagian penggalang dana". Notice draft lama dari PR ini sudah diganti oleh #300. |
| #294 | 9 Des 06:02 | Bukti penerima hanya boleh berupa foto. | Bukti boleh berisi satu video (MP4, WebM, QuickTime, maksimal 50 MB) di samping foto. Migrasi `20261209120000` melebarkan bucket bukti privat (disetujui Ariq dan sudah diterapkan). Metadata video tidak dihapus, sedangkan foto di-encode ulang. |
| #296 | 9 Des 08:31 | Langkah 2 Create menjanjikan "Donors see it on the cause page", tetapi halaman cause v2/v3 tidak menampilkan bukti penerima. | Kartu Cerita punya blok "Bukti untuk penerima manfaat". Foto membuka galeri sendiri dan video diputar di tempat. Yang tampil hanya file yang tercantum di metadata yang terikat ke chain, dengan url, mime, dan sha256 yang sama. |
| #297 | 9 Des 09:30 | Video cause dari langkah 3 tidak tampil di mana pun setelah launch (source v4.2 memang membuangnya). | Video tampil sebagai thumbnail terakhir dengan tanda play dan sebagai slide terakhir galeri ("Photos and video"). Video tidak pernah jadi cover. Galeri memindahkan fokus ke player dan mengembalikan fokus saat ditutup. Keputusan owner, opsi A. |
| #298 | 9 Des 09:43 | Saat Create di-scroll, hanya judul yang tetap di atas, sedangkan step bar ikut tenggelam. | Judul dan step bar (Step n / 5 dan progress) melayang bersama dengan blur top bar di belakangnya. Kolom yang difokus lewat keyboard tidak tertutup bar berkat `scroll-padding-top: 108px`. |
| #300 | 9 Des 10:18 | Setiap kali Create dibuka, semua kolom terisi draft terakhir akun, sehingga terlihat seperti "tulisan aneh sebagai default". | Create tanpa link draft selalu terbuka kosong. Draft terbaru yang sudah berisi tulisan, target, foto, atau sudah masuk langkah peluncuran ditawarkan lewat notice "Kamu punya galang dana yang belum selesai, “judul”" dengan tombol "Lanjutkan". Form kosong ditulis ke draft kosong yang sudah ada, jadi tidak menumpuk baris. Hanya peluncuran yang sedang dikonfirmasi (status `submitted`) yang tetap terbuka sendiri. |

Keputusan owner untuk Create dan Cause tercatat di plan v4.2, baris "Wizard Create Cause" dan baris "Create Cause dan publish".

### 2.6 Bukti verifikasi untuk perubahan terakhir

- **#297:** `version.json` menunjukkan `4.2.0 · bac312c`, dan bundle memuat teks baru. Cause v3-5 tanpa video tetap seperti sebelumnya, dan console bersih. CI `main` dan E2E Production hijau.
- **#298:** setelah di-scroll, blok header ada di top 0 dengan tinggi 108 px, `data-scrolled` bernilai true, dan blur 164 px. CI `main` dan E2E Production hijau.
- **#300:** diuji di salapi.app dengan akun uji @sopranos.
  - Create terbuka kosong dan memakai ulang draft kosong yang sudah ada, tanpa baris baru.
  - Setelah langkah 1 diisi dan disimpan, membuka Create lagi menampilkan form kosong beserta notice berjudul draft itu.
  - "Continue it" membuka draft tersebut.
  - Kunjungan berikutnya memakai ulang draft kosong yang sama.
  - CI `main` dan E2E Production hijau.

## 3. Yang belum dikerjakan atau belum terverifikasi

| Hal | Keadaan | Yang dibutuhkan |
|---|---|---|
| Video cause dan bukti penerima di Production | Saat merge belum ada cause di Production yang punya video atau bukti terbit, jadi tampilannya baru dites di lokal dan E2E. | Cek begitu ada cause sungguhan yang memakainya. |
| Halaman detail cause v1 | Belum menampilkan video cause dari langkah 3. | Follow-up kecil, kalau v1 masih relevan (Cause v1 ditutup untuk donasi baru). |
| Video di update Activity | Belum memakai CSS source `.pf-photos > video` (132 × 88). | Follow-up kecil. |
| Notice #300 dalam bahasa Indonesia | Lolos tes unit, tetapi belum dilihat langsung di layar. Terjemahan tl dan vi belum dibaca penutur asli. | Buka Create dengan bahasa Indonesia. |
| Draft uji di @sopranos | Akun uji ini menyimpan draft "School shoes for Sitio Bagong Pag-asa" dan satu draft kosong. Draft ini tidak publik. | Boleh dibiarkan. Menghapusnya butuh izin Ariq. |
| Tawaran "Lanjutkan" | Hanya memindai 20 draft terbaru (`CREATE_DRAFT_SCAN`). Setelah reload `/create?draft=<kosong>`, tawarannya tidak muncul lagi sampai Create dibuka ulang tanpa link. | Naikkan batasnya bila ada akun dengan lebih dari 20 draft. |
| Sponsor fee | Enable USDC manual dari wallet 0 XLM belum dites. Trustline di layar referral belum disponsori. Mainnet butuh kode sungguhan. | Lihat [FEE-SPONSORSHIP.md](../usdc-migration/FEE-SPONSORSHIP.md). |
| Mockup Activity A/B | Ditahan. Ariq belum memilih. | Jangan diimplementasikan sebelum ada pilihan. |
| PR #261 (terjemahan cause) | Masih terbuka sejak 7 Des. Menyentuh `cause-v1-actions.ts`, `cause-v1-recovery.test.mts`, dan `usdc-cause-flows.test.mts`. Merge-tree dengan `main` per 9 Des bersih. | Gabungkan `main` ke cabangnya sebelum merge. |

## 4. Cara kerja yang dipakai

Alur lengkapnya ada di [`CLAUDE.md`](../../CLAUDE.md) §3. Yang benar-benar dijalankan di sesi ini:

1. **Cek sesi lain dulu.** Sebelum mulai, lihat PR terbuka dan sesi Claude lain supaya tidak menyentuh berkas yang sama. Berkas milik sesi PWA/Home (misalnya `PrototypeHomeScreen.tsx` dan `lib/ui/private-cache.ts`) tidak disentuh.
2. **Bandingkan dengan source v4.2.** Repo source (`sawargy/salapi-app`) privat dan dibaca lewat `gh api`, bukan di-clone. Kalau perilaku app sengaja berbeda dari source, keputusan owner dicatat di baris plan yang relevan. Kalimat lama yang tergantikan diganti, bukan ditambah di sebelahnya.
3. **Satu branch per topik dari `origin/main` terbaru.** Kerjakan di worktree sendiri, tanpa `git stash` polos, tanpa force-push, tanpa rebase.
4. **Tes sebelum PR.** Jalankan `npx tsc --noEmit`, `npx eslint` pada berkas yang berubah, suite terdampak, lalu suite lain yang berbagi modul. Untuk logika penting, lakukan "red check": rusak sementara perbaikannya, pastikan tesnya gagal, lalu kembalikan.
5. **Review independen.** Untuk perubahan non-sepele, jalankan beberapa reviewer dengan sudut berbeda (keamanan status/pembayaran, UI/React/i18n, kecukupan tes). Setiap temuan diperiksa verifikator terpisah yang berusaha membantahnya. Temuan yang terkonfirmasi diperbaiki di PR yang sama, dan temuan yang terbantah dicatat di deskripsi PR.
6. **PR dengan Tested dan Not checked yang jujur.** Jangan mengklaim sesuatu yang belum dilihat.
7. **CI:** tunggu dengan satu `gh run watch <id> --exit-status` di latar belakang. Merge hanya kalau semua check hijau untuk head yang sama dan cabang sudah memuat ujung `main`. Kalau `main` bergerak, gabungkan `main`, tes ulang, tunggu CI ulang. Cek tabrakan dengan `gh pr view <n> --json files` dan `git merge-tree --write-tree HEAD <cabang-lain>`.
8. **Merge** dengan `gh pr merge <n> --merge --match-head-commit <sha>`.
9. **Verifikasi Production:**
   - status deploy Vercel `success` untuk SHA merge;
   - CI `main` dan workflow `E2E` (deployed URL) hijau;
   - `salapi.app/version.json` menunjukkan `4.2.0 · <sha>`;
   - bundle JS memuat teks baru dan teks lama sudah hilang;
   - layar terdampak dicek di lebar mobile (375 × 812);
   - console bebas error.
10. **Akun dan data:**
    - Layar yang butuh login dicek di browser pane dengan akun uji @sopranos yang sudah login. Password tidak pernah diketik.
    - Data Production hanya dibaca lewat query Supabase read-only, dan kolom `secret_cipher` tidak pernah dipilih.
    - Migrasi yang mengubah data, penghapusan data, perubahan env Vercel, dan batch transaksi Testnet selalu ditanyakan ke Ariq dulu.
11. **Lapor** dalam format Hasil, Tes, Bukti, dengan waktu WIB.

## 5. Jebakan teknis yang perlu diketahui

- **Siklus status draft Cause:** `draft` → `media_uploaded` → `prepared` → `submitted` → `published` atau `failed`.
  - `prepared` belum mengirim transaksi apa pun. Hash disimpan dan status diubah ke `submitted` *sebelum* transaksi dikirim.
  - Karena itu hanya `submitted` yang wajib dibuka otomatis untuk direkonsiliasi. Membuka ulang draft `submitted` tidak pernah mengirim ulang transaksi.
- **Create dibuka lewat satu Server Action:** `causeCreateOpen` di `web/app/cause-create-open-actions.ts`.
  - Dengan `?draft=`, draft itu yang dibaca.
  - Tanpa link, draft terbaru dibuka hanya bila statusnya `submitted`.
  - Selain itu, `readCauseCreateDrafts` (`web/lib/server/causeV1Drafts.ts`) memilih draft kosong untuk dipakai ulang, dan draft yang sudah diisi untuk ditawarkan.
  - Aturan "sudah diisi" ada di `draftStarted`. Nilai bawaan form (kategori, tanggal akhir, fee, payout, recurring) tidak dihitung.
- **Salinan draft v2 ke v3:** dibuat oleh `resumedCauseV2Draft` (`web/app/cause-v1-actions.ts`). Yang disalin adalah peluncuran yang sedang berjalan, atau kalau tidak ada, draft v2 terbaru yang sudah diisi. Draft kosong tidak pernah disalin.
- **`fill()` di kamus i18n organizer:**
  - Nilainya dimasukkan dengan fungsi (`() => String(value)`), karena string pengganti di `replaceAll` mengartikan `$$` dan `$&`.
  - Kalau membuat kamus baru dengan pola yang sama, pakai fungsi juga.
- **Blur top bar shell:**
  - Top bar ikut sistem blur lewat atribut `data-top-bar` dan `data-scrolled` (`useScrolled()` dari `AccountKit`). Tingginya diatur lewat `--sl-top-bar-h`.
  - Di mode `NEXT_PUBLIC_LOCAL_PREVIEW=1`, aturan z-index lokal menutupi blur itu. Untuk melihat tampilan Production, hapus atribut `data-local-preview` di browser.
- **Tes yang meng-compile modul di VM** memakai daftar `require` yang diizinkan. Import baru di modul yang dites bisa gagal dengan "Unexpected import" sampai stub-nya ditambahkan.
- **Tes yang gagal hanya di Windows** (Linux CI hijau, dan di `main` pun gagal):
  - `test:revamp`: "every prototype navigator URL maps to an implemented app route";
  - `test:usdc`: "the USDC SAC has one literal" dan "[C8] nothing public or edge-cached reads the per-viewer flags".
- **Edit lewat `node -e` di Git Bash Windows** bisa merusak escape regex (`\d` menjadi `d`). Untuk penggantian teks yang rumit, pakai alat Edit.
- **Server preview lokal** disetel di `.claude/launch.json`. Berkas ini, juga `web/public/cause-v1-qa-assets/`, tidak boleh di-commit.
- **Source v4.2:**
  - `ScreenHeader` sticky, tetapi `StepBar` tidak.
  - Video cause dibuang saat launch.
  - Tampilan header Create yang melayang dan video di halaman cause adalah keputusan owner, bukan port source.

## 6. Kalau mau melanjutkan

Mulai dari tabel §3. Tiap baris punya kebutuhan yang jelas. Untuk keputusan produk yang belum dijawab (misalnya mockup Activity), tanya Ariq dulu, catat jawabannya di plan, baru implementasikan.

# Catatan sesi Claude 8 sampai 9 Desember 2026

Ini catatan serah terima untuk Claude, Codex, atau AI lain yang melanjutkan pekerjaan Salapi. Isinya: apa yang sudah dikerjakan, efek sebelum/sesudah, apa yang belum, cara kerja yang dipakai, dan jebakan teknis yang ditemukan.

Status ditulis pada 9 Desember 2026 sekitar 10:30 WIB, saat ujung `main` masih `ae093f7`. Pada 10 Desember sekitar 09:30 WIB ditambah §7, berisi 21 PR yang di-merge sesi lain sesudahnya (#302 sampai #322, ujung `main` `0976b61`). Dokumen ini adalah snapshot. Untuk keadaan terbaru tetap cek `origin/main`, [plan v4.2](../product/plan-v42.md), dan [`CLAUDE.md`](../../CLAUDE.md). Kalau dokumen ini bertentangan dengan kode, kode yang benar.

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
| Mockup Activity A/B | Selesai di sesi lain: owner memilih layout B, di-merge lewat #320 (§7). | Tidak ada. |
| PR #261 (terjemahan cause) | Masih terbuka sejak 7 Des. Menyentuh `cause-v1-actions.ts`, `cause-v1-recovery.test.mts`, dan `usdc-cause-flows.test.mts`. Per 10 Des konflik dengan `main` di `web/package.json`. | Gabungkan `main` ke cabangnya dan selesaikan konflik sebelum merge. |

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

Mulai dari tabel §3 dan §7.8. Tiap baris punya kebutuhan yang jelas. Untuk keputusan produk yang belum dijawab, tanya Ariq dulu, catat jawabannya di plan, baru implementasikan.

## 7. Sesudah snapshot: dikerjakan sesi lain, 9 sampai 10 Des

Ditambahkan 10 Des sekitar 09:30 WIB dari deskripsi dan komentar PR di GitHub, plus dua handoff yang tadinya hanya ada di folder worktree dan sekarang disalin ke folder ini:

- [2026-12-09-donate-speed.md](2026-12-09-donate-speed.md): brief percepatan donasi (Grup A sampai D) dan cara mengukurnya.
- [2026-12-10-try-the-app.md](2026-12-10-try-the-app.md): handoff #321.

Ringkasan per PR di bawah ini diambil dari PR-nya, bukan diuji ulang oleh sesi ini. Yang dicek ulang pada 10 Des pagi hanya keadaan `main`:

- `salapi.app/version.json` menunjukkan `4.2.0 · 0976b61`.
- Deploy Production untuk `0976b61` berstatus `success`.
- CI `main` dan E2E deployed untuk `0976b61` hijau.

### 7.1 Kecepatan donasi

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #302 | 9 Des 11:34 | Confirm mengecek status transaksi sekali per detik. `TRY_AGAIN_LATER` jatuh ke penantian 30 detik lalu "status unknown". | Status dicek tiap 300 ms dengan batas waktu 30 detik. Saat `TRY_AGAIN_LATER`, envelope yang sama persis dikirim ulang maksimal 3 kali, tanpa tanda tangan ulang. Berlaku untuk semua write. |
| #304 | 9 Des 11:52 | Prepare donasi USDC membaca donasi pending, saldo, dan simulasi satu per satu. | Ketiganya dimulai bersamaan. Urutan pesan error tetap, dan intent tetap dibuat paling akhir. |
| #303 | 9 Des 12:00 | Thank you menunggu tiga Server Action berurutan setelah Confirm, dan tombol aktif lagi sebelum layar berikutnya muncul. | Thank you langsung tampil dari receipt Confirm. Tombol tetap sibuk sampai pindah layar. |
| #308 | 9 Des 18:22 | Setelah Confirm, Review tetap tampil dengan "Confirming…" (seperti source). | Layar Sending (sama dengan Send) tampil, lalu Thank you terbuka di tempat. Ini keputusan owner D1 opsi A, menyimpang dari source, dan sudah tercatat di plan. |
| #309 | 9 Des 18:48 | Cek floor sponsor membaca Horizon dengan koneksi dingin sebelum setiap write bersponsor. | Akun sponsor dibaca live lewat RPC. Base reserve disimpan 1 jam per instance. Rumus dan batas sponsor tidak berubah. |
| #310 | 9 Des 19:16 | Activity setelah write menunggu server. | Activity dibaca ulang di latar, dan disimpan di perangkat hanya bila sudah memuat hash yang baru dikonfirmasi. |
| #312 | 9 Des 21:41 | Review donasi butuh 3,6 sampai 4,3 detik karena di-render ulang di server. | Review terbuka di tempat. Back tetap membatalkan intent. |

Hasil ukur sesudah #302 sampai #304 ada di [komentar PR #303](https://github.com/Ariqhermawan/salapi/pull/303):

- **Membaik:**
  - Confirm menjawab 0,64 sampai 0,99 detik setelah ledger tertutup.
  - Langkah dari simpan operasi ke reservasi sponsor turun dari 1,86 sampai 1,93 detik menjadi 1,13 sampai 1,24 detik.
  - Thank you tampil 0,01 detik setelah layar dipasang.
- **Belum membaik:** Prepare masih 2,3 sampai 2,5 detik dan belum terbukti lebih cepat.
- **Transaksi uji:** pengukuran ini memakai transaksi Testnet sungguhan dari akun uji @sopranos, yaitu tiga donasi $1, satu Send $1, dan satu kontribusi Vault $1. Semuanya dibayar sponsor.

### 7.2 Motion

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #305 | 9 Des 12:10 | Tombol sibuk tidak berputar, dan layar sukses muncul tanpa animasi. | Tombol sibuk menampilkan spinner dengan `aria-busy` dan tetap disabled. Layar sukses naik masuk seperti source. |
| #311 | 9 Des 20:20 | Tap ke receipt Activity, Donate, Send, Vault, atau Notifications tidak memberi respons sampai server menjawab. | Layar itu langsung menggambar frame sendiri lewat `loading.tsx` di route group `send/(form)`, `vault/(home)`, dan `donate/[id]/(amount)`. Motion tap dan transisi sama dengan source. |
| #322 | 10 Des 03:36 | Saldo Home dan "raised" berganti tanpa animasi, dan screen reader membacanya per digit. | Angka bergulir dengan `Money` yang sudah ada (bukan library number-flow), dan screen reader membaca angka utuh. |

### 7.3 Thank you, struk, dan Activity

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #307 | 9 Des 17:02 | Thank you memakai centang kecil dan poster gambar. Tombol putih di bar aksi kaca nyaris tak terlihat. | Thank you mendapat lencana hijau beranimasi dan kartu hadiah HTML berisi foto cause, foto donor, dan foto organizer. Poster Share berukuran 9:16. Semua bar aksi yang dipin memakai `--sl-cta-fill` yang lebih gelap. Keputusan owner, tercatat di plan. |
| #313 | 9 Des 22:17 | Struk, sukses Vault, dan Review harus di-scroll, dan "Donate anonymously" tidak menjelaskan efeknya. | Ketiganya muat satu layar di 390 × 844 dan 360 × 800. Teks anonim menjelaskan kedua keadaan dalam 4 bahasa. |
| #315 | 9 Des 23:23 | Struk donasi berantakan, dan bagian cause tidak punya persentase. | Struk memakai kartu Review: From, To, satu kartu pembagian (organizer, Vault, platform) beserta %, dan "Cause receives" beserta %. |
| #317 | 10 Des 00:40 | Struk donasi masih memakai kartu lama. | Struk donasi memakai kartu biru seperti kartu saldo Home: centang beranimasi sekali, From → To, dan tombol info di tiap bagian. |
| #318 | 10 Des 00:53 | Struk selain donasi memakai kartu lama, dan hijau di atas biru sulit dibaca di Dark. | Semua struk memakai kartu biru. Transfer berjudul Received atau Sent. |
| #319 | 10 Des 01:14 | Welcome USDC menampilkan ikon hadiah sebagai pengirim. | Pengirimnya Salapi dengan logo Salapi, dan ikon hadiah menjadi ikon baris. |
| #320 | 10 Des 03:13 | Kartu Activity memakai chevron dan tanpa gambar. | Layout B pilihan owner: doodle per jenis transaksi, foto cause untuk Donated, dan pihak lawan disebut (`to @x`, `for <cause>`). Panah struk 22 px, dan Vault memakai celengan. |
| #314 | 9 Des 23:13 | Di iPad Safari, judul cause di Home terpotong ("Glov…") dan progress bar hilang. | Badan kartu dipaksa selebar kartu. Bug ini tidak bisa direproduksi di WebKit Playwright. |

### 7.4 Landing dan "Try the App"

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #321 | 10 Des 03:26 | Di iPad, app tampil di dalam mockup iPhone. Di Android, app tampil di iframe di bawah bilah landing. | Layar sentuh (`pointer: coarse`) membuka `/app` layar penuh. Bingkai HP hanya untuk `(min-width:640px) and (pointer:fine)`. Tap sampai Home di Android turun dari 1.369 ms menjadi 234 ms. Rincian di [handoff-nya](2026-12-10-try-the-app.md). |

### 7.5 Analytics

| PR | Merge | Sebelum | Sesudah |
|---|---|---|---|
| #306 | 9 Des 16:31 | Parameter iklan terbuang sebelum sampai ke GA4 dan Meta, dan belum ada X Pixel. | Parameter `utm_*`, `gclid`, `fbclid`, dan `twclid` dipertahankan untuk GA4 dan Meta. X Pixel hanya aktif bila `NEXT_PUBLIC_X_PIXEL_ID` diisi di env. |

### 7.6 Pilot Sprint 2 Week 3

| PR | Merge | Isi | Keadaan |
|---|---|---|---|
| #316 | 10 Des 00:29 | Kontrak terpisah `contracts/sprint2-campaign` untuk USDC: rilis dana butuh 2 dari 3 persetujuan, dan refund mengembalikan seluruh kontribusi. Route terpisah `/sprint-2/settlement` dan migrasi `20261209123000_sprint2_settlement_receipts`. | Dicek 10 Des: route 404 di Production, dan migrasinya belum tercatat di Production. Kontrak belum di-deploy. Deploy menunggu persetujuan tertulis soal treasury, fee platform, dan batas. [`docs/instawards/sprint-2-week-3.md`](../instawards/sprint-2-week-3.md) mencatat pergantian aset dari XLM (SOW) ke USDC. |

### 7.7 Perubahan dokumen di `main`

- `docs/product/plan-v42.md` mendapat tiga baris keputusan owner 9 Des: Thank you dan bar aksi, layar tunggu Sending, serta struk/Review satu layar.
- Aturan bingkai berdasarkan pointer dari #321 **belum** masuk plan.

### 7.8 Yang masih terbuka dari PR-PR ini

| Hal | Keadaan | Yang dibutuhkan |
|---|---|---|
| Perangkat nyata | iPad Safari (#314, #321), iPad dengan trackpad, dan safe area iPhone (#317) baru dicek lewat emulasi. | Owner mengecek di iPad dan HP sendiri. |
| Struk, Activity, dan roll saldo dengan akun sungguhan | #315 sampai #320 dan #322 butuh akun yang login dengan transaksi baru. | Dicek owner, atau di browser pane dengan akun uji. |
| Prepare donasi | Masih 2,3 sampai 2,5 detik walau sudah paralel (#304). | Ukur waktu per fungsi sebelum mengklaim percepatan. |
| Grup D2, D3, D4 dari brief donasi | Belum dikerjakan. Ketiganya mengubah pengaman sponsor, arti "ok", atau TTL. | Keputusan Ariq dulu. |
| Plan v4.2 untuk #321 | Penyimpangan bingkai berdasarkan pointer baru tercatat di PR. | Tulis ke `plan-v42.md`. |
| Lebar kolom app di iPad | Sekarang kolom 390 px di tengah, sama dengan source. | Keputusan owner. |
| Play Store | Belum ada TWA, dan `/.well-known/assetlinks.json` masih 404. | Izin owner untuk rilis Android. |
| Struk di layar kecil | Struk donasi masih bergulir 94 px di 375 × 667 (#313). | Follow-up kecil. |
| Avatar organizer di struk | Belum tampil karena receipt tidak membawa identitas organizer (#315). | Perubahan server. |
| Pilot Sprint 2 | Migrasi belum diterapkan dan kontrak belum di-deploy. | Persetujuan tertulis dan otoritas kontrak dari Ariq. |
| Konversi iklan | Konversi X, Meta, dan GA end-to-end belum dicek (#306). | Cek dengan akun yang login setelah env X diisi. |
| Aksesibilitas angka bergulir | VoiceOver dan TalkBack belum dites (#322). | Tes dengan perangkat nyata. |
| E2E flaky | `e2e/market-prices.spec.ts:306` pernah gagal sekali di lokal saat paralel. | Selidiki bila muncul di CI. |
| PR lama | #83 dan #99 menyentuh berkas yang sama dengan #321 dan #322. #261 konflik di `web/package.json`. | Gabungkan `main` dulu bila dihidupkan lagi. |

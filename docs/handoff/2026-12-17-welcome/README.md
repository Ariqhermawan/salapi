# Welcome page untuk tamu · mockup (17 Des 2026)

Tugas 7 dari handoff 17 Des 2026 (feedback tester Dimas, D1). Board: farreledwin/salapi#19. **Tahap mockup saja:** belum ada kode app yang diubah. Ariq memilih satu opsi dulu, lalu keputusannya ditulis ke plan, baru build.

## Cara membuka

Buka `index.html` di browser (unduh folder ini, atau checkout branch-nya). Setiap opsi adalah satu file HTML yang bisa diputar:

- **HP 390×844** (bawaan) dan **Web 1536×709** (`?view=web`).
- **Gerak dikurangi** (`?reduced=1`, atau setting `prefers-reduced-motion` di OS): semua gerak mati dan state akhir langsung tampil.
- **Ulangi** memutar ulang dari awal. Tombol di dalam mockup bisa di-tap: *Continue with Google* menampilkan status sibuk lalu toast "Google sign-in opens here", *Explore as guest* menutup welcome dan membuka Home tamu.
- Di jendela selebar HP (≤480 px) mockup tampil penuh tanpa bingkai.

GitHub tidak merender HTML. Screenshot statis ada di `screenshots/`.

## Temuan: source v4.2 tidak punya welcome page

Prototype yang dipin plan (`sawargy/salapi-app@ffc854b`) **sengaja tidak punya onboarding**:

- `DESIGN.md` § "There is no onboarding" (Imam, 16 Nov 2026, "remove"): app langsung membuka Home, tanpa welcome screen dan tanpa value pitch. Sign in hanya satu layar (01) dengan Google, Cancel, terms dan privacy, dibuka saat orang meminta sign in atau menekan aksi yang butuh akun.
- `src/screens/Arrive.tsx` (`SignIn01`): "Salapi has no onboarding (Imam, 2026-11-16), so the welcome pitch and the email screen (02) are gone."
- Di repo ini, `web/app/onboarding/page.tsx` me-redirect ke `/app` dengan alasan yang sama.

Jadi tidak ada layar yang bisa di-port. Welcome page ini **menyimpang dari source**, yang menurut CLAUDE.md §2 adalah spesifikasi. Ariq sudah menyetujui D1 sebagai *nice to have*, tetapi sebelum build:

1. Ariq memilih satu opsi di bawah.
2. Keputusan itu ditulis ke `docs/product/plan-v42.md` sebagai keputusan owner yang menggantikan aturan "There is no onboarding" (tanggal, opsi, dan aturan tampil di bawah).
3. Baru setelah itu build dimulai, lengkap dengan teks 4 bahasa, catatan What's new, dan tes.

Supaya penyimpangannya kecil, ketiga opsi memakai bagian source yang sudah ada: Brand dan tombol Sign in 01, kartu cause dan story bar dari Home, pola StorySlider (opsi B), dan BottomSheet (opsi C). Sign in 01 sendiri tidak berubah.

## Isi yang sama di ketiga opsi

- **Cause:** "Solar lamps for a dark village lane in Central Lombok" oleh @adityapratama. Ini cause Trending di Home Production saat dicek 17 Des 2026 15:31 WIB ($467.46 terkumpul dari $1,450, 20 hari lagi). Foto dan cerita diambil dari seed pack (`web/scripts/seed/causes.json`, foto `lombok-solar-lamps-*.jpg`, diperkecil). Di build, cause yang tampil diambil dari katalog live (misalnya cause Trending pertama), bukan teks tetap.
- **Angka bergulir:** sekitar 2,5 detik setelah halaman terbuka, mockup menyimulasikan donasi +$5.00. Hanya digit yang berubah yang bergulir naik, dan progress bar memanjang (scaleX). Nilai pertama tidak beranimasi. Di build ini memakai `MoneyFlow` (number-flow) dan hanya bergerak saat donasi sungguhan masuk; jangan menampilkan donasi palsu.
- **Masuk = buat akun:** Salapi memakai satu tombol Google. Akun dan wallet baru dibuat otomatis saat sign in pertama, jadi "Sign in" dan "Create account" adalah alur yang sama. Opsi A dan C menuliskannya di bawah tombol; opsi B menampilkan dua label yang menuju alur yang sama.
- **Motion:** hanya `transform` dan `opacity` (masuk naik 12 px + fade dengan stagger 70 ms, slide 40 px, sheet dari bawah, tap `scale(.96)`). Semua mati di `prefers-reduced-motion`. Tidak ada script inline (mockup memakai `boot.js` dan `shared.js`), dan motion tidak menunda tap.

## Opsi

### A · Satu layar cerita (rekomendasi)

![A HP](screenshots/a-phone.jpg) ![A web](screenshots/a-web.jpg)

Layout Sign in 01: logo di atas, judul "Welcome to Salapi", lalu satu kartu cause (foto, organizer, progres) di tempat doodle, lalu *Continue with Google*, *Explore as guest*, dan small print terms/privacy. Di web, foto cause besar di kiri dan tombol di kanan.

- **Plus:** satu layar, satu tap untuk masuk atau lanjut sebagai tamu. Paling dekat dengan permintaan Dimas (halaman awal dengan Sign in/Create account dan satu cerita). Memakai ulang Sign in 01 hampir utuh, jadi build dan tes paling sedikit. Foto mengecil dulu di HP pendek, seperti doodle Sign in 01, supaya layar tetap satu halaman.
- **Minus:** tetap menutup Home sepenuhnya pada kunjungan pertama. Ceritanya cukup satu kalimat.

### B · Tiga langkah

![B HP](screenshots/b-phone.jpg) ![B langkah 2](screenshots/b-phone-step2.jpg) ![B langkah 3](screenshots/b-phone-step3.jpg) ![B web](screenshots/b-web.jpg)

Tiga slide dengan story bar di atas foto: (1) masalahnya dan progres cause, (2) cara uang dilacak (USDC Testnet di Stellar, organizer mengunggah invoice dan foto, dana di escrow sampai donatur menilai bukti), (3) *Create account*, *I have an account*, *Explore as guest*. *Skip* selalu ada. Next, swipe, dan tombol panah bisa dipakai. Di web berupa dialog di atas Home.

- **Plus:** paling kuat bercerita dan menjelaskan kenapa Salapi bisa dipercaya. Polanya sudah ada di source (StorySlider untuk cerita biaya).
- **Minus:** butuh 2 tap sebelum tombol masuk muncul, dan source melarang "value pitch" ini secara eksplisit, jadi penyimpangannya paling besar. Teks paling banyak untuk diterjemahkan dan dijaga kebenarannya.

### C · Sheet di atas Home

![C HP](screenshots/c-phone.jpg) ![C web](screenshots/c-web.jpg)

Home tamu terbuka seperti sekarang, lalu satu bottom sheet naik sekali: "Welcome to Salapi", kartu cause kecil dengan progres, *Sign in to get 100 Testnet USDC* (teks yang sama dengan kartu Home tamu), dan *Explore as guest*. Tap Home yang diredupkan, tombol X, atau geser sheet ke bawah = lanjut sebagai tamu. Di web berupa kartu di pojok kanan bawah tanpa peredupan, jadi Home tetap bisa dipakai.

- **Plus:** paling ringan dan paling dekat dengan source: Home tetap layar pertama, sheet memakai BottomSheet yang sudah ada. Tamu langsung melihat isi app di belakangnya.
- **Minus:** lebih kecil dan terasa seperti popup, jadi kesannya lebih lemah daripada halaman awal yang diminta Dimas. Teks 100 USDC hanya boleh tampil selama grant signup aktif (syarat yang sama dengan kartu Home).

### Rekomendasi

**A.** Opsi ini menjawab D1 secara langsung (halaman awal, Sign in/Create account, opsi tamu, satu cerita) dengan satu layar dan satu tap. A juga memakai ulang Sign in 01 hampir utuh, jadi risiko build dan regresinya kecil. Kalau Ariq ingin tetap sedekat mungkin dengan aturan "no onboarding" dari source, pilih **C**.

## Aturan tampil (berlaku untuk opsi mana pun)

- **Hanya sekali.** Tanda "sudah dilihat" disimpan saat welcome pertama kali tampil, apa pun pilihan orangnya (masuk, tamu, X, atau menutup tab). Usul: cookie first-party (misalnya `salapi_welcome=1`, 1 tahun), supaya server sudah tahu sebelum paint pertama. Tanpa fetch client dan tanpa geseran layout (CLS).
- **Pengguna yang sudah login tidak pernah melihatnya.** Server membaca session Supabase. Ada session berarti tidak dirender sama sekali, juga untuk akun yang login di perangkat baru.
- **Tidak menghalangi link langsung.** Welcome hanya muncul di pintu masuk Home (`/` dan `/app`). Link ke cause, organizer, Disaster Vault, Learn, `/signin`, dan `/r/CODE` (referral langsung ke Sign in dengan chip "@name invited you") selalu membuka layar yang diminta. Kunjungan pertama lewat link langsung tidak menandai welcome sebagai sudah dilihat, jadi welcome bisa muncul nanti saat orang itu membuka Home. *(Default; Ariq bisa memilih sebaliknya.)*
- **Setelah Sign in** orang kembali ke Home (alur `next` yang sudah ada). Pertanyaan "How did you hear" tetap jalan seperti sekarang.
- **Frame "Try the App" di landing salapi.app** (app di dalam iframe) tidak menampilkan welcome, karena landing itu sendiri sudah menjadi halaman pembuka. *(Default; perlu konfirmasi Ariq.)*

## Yang perlu diputuskan Ariq

1. Opsi A, B, atau C.
2. Persetujuan menulis keputusan ini ke `docs/product/plan-v42.md` sebagai pengganti aturan "There is no onboarding" dari source.
3. Default di atas: link langsung tidak menandai "sudah dilihat", dan iframe landing tidak menampilkan welcome.
4. Cause yang ditampilkan: cause Trending pertama dari katalog live (usul), atau satu cause pilihan yang dipin.

## Cek yang sudah dilakukan (mockup)

Chromium headless (Playwright), satu browser dalam satu waktu, pada 390×844 dan 1536×709 untuk ketiga opsi:

- Tidak ada error atau warning di console dan tidak ada request yang gagal.
- Layar tidak scroll dan tidak ada elemen yang terpotong atau keluar layar (welcome `scrollHeight == clientHeight`), termasuk setiap langkah opsi B.
- Frame tengah animasi tertangkap (opacity di antara 0 dan 1). Frame pertama sudah tertahan, jadi halaman tidak tampil utuh lalu melompat ke awal animasi.
- Saat donasi simulasi masuk, hanya 2 kolom digit yang bergulir ($467.46 → $472.46).
- Tap Google memunculkan status sibuk lalu toast. Tap tamu menutup welcome dan membuka Home. Opsi B: Next, panah kiri/kanan, dan langkah 3 menampilkan *Explore as guest*. Opsi C: sheet yang digeser ke bawah tertutup.
- Dengan reduced motion, state akhir langsung tampil di frame pertama tanpa transform yang sedang berjalan, angka berganti tanpa bergulir, dan tap tamu langsung menutup welcome.

Belum dicek: HP fisik (Safari iOS), lebar HP lain (360×740, 430×932), tema Dark (app menargetkan Light saja), dan pembaca layar. Semua itu masuk tes saat build.

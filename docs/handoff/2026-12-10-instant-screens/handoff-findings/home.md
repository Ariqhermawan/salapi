# Home (/app, signed in): first paint in stages

Status: investigasi selesai, tidak ada berkas web/ yang diubah. Dasar: `origin/main` f9530c5, source v4.2 `sawargy/salapi-app@ffc854b`, dan pengukuran curl ke salapi.app (tanpa cookie, hanya endpoint publik). Tidak ada login, tidak ada submit.

Struktur dasar yang menjelaskan ketiganya: `web/app/page.tsx` (`/app` mengekspor ulang) adalah `"use client"`, jadi HTML server selalu skeleton. Semua data Home dibaca setelah hydration lewat `useEffect` (`web/app/page.tsx:147-155`). Yang tersimpan antar kunjungan hanya (a) `lastPublic` di memori JS (`page.tsx:31`, hilang saat app ditutup/refresh) dan (b) entri `home-wallet` di localStorage lewat `private-cache` (satu jam, `private-cache.ts:25`).

## 1. Baris LIVE ticker muncul 1 sampai 2 detik setelah first paint, mendorong Causes ke bawah

Akar masalah [Pasti, dibaca ujung ke ujung]:
- `PrototypeHomeScreen.tsx:395` merender `HomeDonationTicker` begitu `catalog` ada. `HomeDonationTicker.tsx:66` (`if (!items.length) return null`) tidak merender apa pun kalau belum ada donasi. Katalog v2/v3 tidak membawa donasi (`home-campaigns.ts:329`), jadi `items` kosong sampai `readHomeRecentDonations` selesai.
- Pembacaan itu baru dimulai setelah katalog `ready` (`page.tsx:159-172`), yaitu setelah hydration + `setTimeout(0)` + katalog (`page.tsx:148`). Hasilnya hanya disimpan di `lastPublic.recent` (memori) dan hanya dipakai kalau `recent.catalog === catalog` (identitas objek, `page.tsx:192`). Buka dingin = selalu kosong.
- Baris ini tinggi 48 px + margin 12 px (`HomeDonationTicker.module.css:6`), jadi saat muncul seluruh bagian Causes turun 60 px.

Pengukuran (curl, salapi.app, 10 Des 2026):
- `/api/public/cause-campaign-v3/recent-donations?ids=<8 id>`: 0,99 s, 0,87 s, 0,80 s, 0,80 s (2.374 B). Panggilan dingin pertama ke endpoint yang sama dengan 2 id: 1,69 s lalu 0,11 s untuk 2 id berikutnya (jumlah id mempengaruhi waktu).
- Katalog v3: 0,12 s, 0,15 s, 0,12 s (25 KB).
- Header endpoint: `Cache-Control: no-store`, `X-Vercel-Cache: MISS`. Jadi tidak ada cache sama sekali; setiap buka Home membayar ~0,8 s, ditambah waktu hydration, ditambah satu round trip setelah katalog. Itu cocok dengan "1 sampai 2 detik" di rekaman 1 fps.

Source v4.2 [Pasti]: `Home08.tsx:101` menghitung `row` dari data mock yang sinkron, dan `LiveTicker.tsx` juga `return null` bila kosong. Source TIDAK memesan ruang baris; ia selalu ada di first paint karena datanya sinkron. Jadi paritas source = baris sudah ada di first paint. Tidak ada aturan reservasi di `homeFit.ts`.

Fix terkecil (urut dari paling kecil):
1. Simpan `recent` (publik, tanpa data akun) bersama daftar id cause-nya di `sessionStorage`/`localStorage` dan gambar di `useLayoutEffect` sebelum paint, per id cause yang masih terbuka (jangan mengunci pada identitas `catalog`; ubah kuncinya jadi id cause yang sama dengan yang diminta). Dengan ini kunjungan kedua dan seterusnya, termasuk buka dingin, sudah lengkap di first paint. Berkas: `web/app/page.tsx` (31, 53, 159-172, 192), kemungkinan helper kecil di `web/lib/home-campaigns.ts`.
2. Mulai pembacaan lebih awal dari katalog: bila ada daftar id cause yang tersimpan, panggil `recent-donations` paralel dengan katalog, bukan sesudahnya.
3. Untuk buka pertama sama sekali (tanpa salinan tersimpan): pesan 60 px (spacer kosong tanpa tag "Live" palsu) saat katalog `ready`, ada cause terbuka, dan donasi belum datang; hapus spacer kalau hasil final kosong. Ini mencegah dorongan, tapi baris tetap "muncul" di dalam ruang itu. Hati-hati: kalau akhirnya tidak ada donasi, ada celah kosong yang hilang (satu pergeseran). Alternatif tanpa pergeseran: embed donasi ke respons katalog (server), perubahan lebih besar.
4. Percepat endpoint: ganti `no-store` jadi cache publik pendek (mis. `s-maxage=15, stale-while-revalidate=60`) di `causeRecentDonationsGET` (`web/lib/server/causePublicRoutes.ts`). Belum terverifikasi: apakah fetch klien `cache: "no-store"` (`home-campaigns.ts:378`) melewati CDN Vercel; perlu dites setelah diubah.

Tes yang mengunci perilaku sekarang: `web/scripts/home-donation-ticker.test.mts`, `web/scripts/home-campaigns.test.mts:203` (URL fetch), `web/scripts/cause-v2-recent-donations.test.mts:252`, `web/scripts/cause-v3-routes.test.mts:444`, `web/scripts/prototype-home-live.test.mts:254-271`, `web/e2e/home-live-ticker.spec.ts` (route mock, kasus gagal 503 harus tanpa baris), `web/e2e/public-account-photo.spec.ts:42`. Tes baru: unit untuk "donasi tersimpan digambar tanpa menunggu fetch dan diganti hanya bila jawaban berbeda", e2e yang menahan route `recent-donations` dan memastikan baris sudah ada di first paint pada kunjungan kedua.

Risiko: donasi tersimpan bisa usang (donasi lama, nama donor berubah ke anonim). Data ini sudah publik tapi pengaturan "tampilkan username" donor bisa berubah; batasi umur salinan (mis. 10 menit) dan selalu ganti dengan jawaban baru. Jangan simpan `photoUrl` yang tidak same-origin. Kalau cause sudah tidak terbuka, filter dengan `openHomeCauses`.

Keputusan owner: boleh tidak baris kosong sama sekali di buka pertama (opsi 3 vs menerima satu pergeseran)? Rekomendasi: opsi 1 + 2 + cache endpoint, tanpa spacer.

## 2. Buka dingin: Causes tampil 3 kotak abu 2 kolom + pil Disaster Vault abu, lalu 2 kartu penuh

Akar masalah [Pasti untuk markup dan CSS; render nyata di perangkat belum dilihat]:
- Placeholder: `HomeCausePicks.tsx:112-116`. Selalu `data-count={3}` dan tiga `<span className="tileSkeleton sl-skel">`. Hasil final memakai `data-count={picks.length}` (1, 2, atau 3).
- Aturan grid: `HomeCausePicks.module.css:11-13`. `.picks > :first-child` melebar penuh (`grid-column: 1 / -1`), dan `data-count="2"` membuat anak terakhir penuh juga. Tetapi anak pertama di placeholder adalah `<span className="sr-only">` (baris 114), bukan skeleton. Jadi `:first-child` jatuh pada span sr-only, skeleton pertama hanya setengah lebar. Hasilnya tiga kotak di 2 kolom (2 + 1), bentuk yang tidak pernah ada di hasil final (final 3 pick = 1 penuh + 2 setengah; final 2 pick = 2 penuh). Itu persis yang dilaporkan.
- Pil Vault abu: `PrototypeHomeScreen.tsx:447` + `HomeVaultValue` (`:550-558`), skeleton muncul karena `vaultLoading` awalnya `!lastPublic.vault` (`page.tsx:50`); `lastPublic.vault` hanya di memori, jadi buka dingin selalu skeleton.
- Kenapa bentuk berbeda ditambah: jumlah pick tidak diketahui sebelum katalog dibaca, dan tidak ada salinan katalog yang tersimpan di perangkat (hanya `lastPublic`, memori).

Source v4.2 [Pasti]: `HomeCauses.tsx:35` memakai `data-count={picks.length}` dari data sinkron; tidak ada skeleton, tidak ada keadaan loading.

Fix terkecil:
1. Simpan hasil `readPublicHomeCauses` (+ `listed`), jumlah pick terakhir, dan figur vault (semuanya publik) di `localStorage`; gambar di `useLayoutEffect` sebelum paint, lalu validasi ulang di belakang (pola `lastPublic` yang sudah ada, hanya diberi penyimpanan). Dengan ini buka dingin kedua dan seterusnya sudah lengkap: kartu asli, bukan skeleton. Berkas: `web/app/page.tsx` (31, 49-53, 107-145).
2. Untuk buka pertama sama sekali: skeleton harus meniru bentuk final. Pindahkan span sr-only ke luar anak pertama (taruh paling akhir, atau pakai `.picks > .tileSkeleton:first-of-type` yang tidak tertangkap span; paling sederhana `<span className="sr-only">` dipindah ke luar grid) dan ambil `data-count` dari jumlah pick terakhir yang tersimpan (default 3). Berkas: `HomeCausePicks.tsx:112-116`.
3. Opsional: ambil katalog di server (HTML pertama sudah memuat kartu). Perubahan besar karena `/app` client-only (`app/app/page.tsx`); sebut sebagai opsi, bukan rekomendasi untuk PR kecil.

Tes yang mengunci: `web/scripts/home-cause-picks.test.mts`, `web/scripts/home-campaigns.test.mts`, `web/scripts/prototype-home-live.test.mts`, `web/e2e/section-loading.spec.ts:78,85,128,218` (mengharapkan `home-cause-picks-loading` terlihat; perlu disesuaikan bila skeleton hanya muncul di buka pertama), `web/e2e/home-viewport-fit.spec.ts`, `web/e2e/home-picks-categories.spec.ts`. Tes baru: e2e dengan localStorage terisi yang memastikan `home-cause-picks` tampil tanpa `home-cause-picks-loading`; unit untuk bentuk skeleton (first-child bukan sr-only).

Risiko: salinan katalog usang (cause sudah penuh/tutup, progres lama). Katalog selalu dibaca ulang di belakang dan diganti hanya bila JSON berbeda (`page.tsx:123`); batasi umur salinan; saring dengan `openHomeCauses` memakai `now` tersimpan terhadap jam sekarang (deadline lewat). Progres bar akan melompat bila jawaban baru berbeda, itu data nyata yang berubah.

Keputusan owner: apakah kartu dari salinan satu jam yang lalu boleh tampil sambil dibaca ulang (rekomendasi: ya, umur maksimum 10 menit)? Mengikuti pola private-cache yang sudah disetujui PR #299 untuk data akun.

## 3. Setelah tulis uang: Home menampilkan "Welcome to Salapi" tanpa @username dan kartu saldo kosong sekitar 2 detik

Akar masalah [Pasti]:
- `invalidateMoneyReads()` (`private-cache.ts:299-303`) memanggil `invalidateCached(isMoneyKey)`. `isMoneyKey` (`:45`) mencakup `PRIVATE_KEYS.homeWallet`. `dropHere`/`unstore` menghapus entri `home-wallet` dari memori dan localStorage (`:225-262`) dan menaikkan generasi sehingga pembacaan yang sedang jalan tidak pernah disimpan.
- Entri `home-wallet` adalah satu objek `{ wallet, handle, ownerId }` yang dihasilkan `homeWalletOverview` (`home-read-actions.ts:14-20`). Jadi saldo (benar dibuang) dan @username (tidak berubah oleh tulis uang) terbuang bersama.
- Saat Home dipasang lagi (Done lalu Home; layar tulis tidak menyimpan apa pun kembali), `keptWallet` (`page.tsx:34-38`) mengembalikan null, `handle` null, `wallet` null. `PrototypeHomeScreen.tsx:208-210` memberi greeting `"Welcome to Salapi"` kalau `handle` null (sama dengan tamu), dan `page.tsx:185` memberi `walletLoading` true sehingga kartu menampilkan skeleton (`PrototypeHomeScreen.tsx:346`). Server Action `homeWalletOverview` dengan `fresh=true` (melewati cache 1 menit `myHandle`) butuh sekitar 2 detik, dan Server Action berjalan satu per satu di klien.
- Tidak ada yang membaca ulang di latar saat layar tulis masih terbuka, karena Home tidak terpasang (event `PRIVATE_CACHE_INVALIDATED` hanya didengar layar yang terpasang, mis. `ActivityScreen.tsx:324`). Jalur Vault contribution memakai `useUnresolvedSubmission.ts:49`, jalur yang sama.
- Daftar pemanggil: `invalidateMoneyReads` dipanggil di Wallet, UsernameOnboarding, CauseV1/V2 donation dan manage, Referrals, Receive, Send, Tip, UsdcFaucet, UsdcWithdraw, dan `useUnresolvedSubmission`. Semuanya lewat satu fungsi, jadi satu fix di sana mencakup semuanya.

Source v4.2 [Pasti]: `Home08.tsx:38-40`, judul dari `signedIn && username`, dan state lokal (mock) tidak pernah menghapusnya; tidak ada interval tanpa nama atau saldo.

Fix terkecil:
1. Pisahkan @username dari entri uang: simpan di kunci non-uang sendiri (mis. `PRIVATE_KEYS.homeHandle`, persist, per owner), tidak ikut `isMoneyKey`. `keptWallet` membaca saldo dari `homeWallet` dan nama dari kunci baru; `loadWallet` menulis keduanya. `UsernameOnboarding` (yang mengganti nama) harus menulis nama baru (atau menjatuhkan kunci itu). Berkas: `private-cache.ts` (PRIVATE_KEYS, isMoneyKey tidak menyentuh), `page.tsx:34-38, 74-105`.
2. Saat tulis uang, baca ulang saldo di latar segera (bukan menunggu Home dibuka): setelah `invalidateMoneyReads`, `revalidateCached(owner, homeWallet, fresh => homeWalletOverview(true), ...)` jalan sendiri (mirip `keepActivityAfterWrite`, `private-read.ts:85`) dan disimpan hanya bila dibaca setelah tulis (generasi menjamin). Kalau Home dibuka beberapa detik kemudian, kartu sudah benar dan lengkap. Berkas baru kecil di `private-read.ts` dan panggilan di tempat `keepActivityAfterWrite` dipanggil (`CauseV2DonationScreen.tsx:540`, `SendScreen.tsx:507`, `useUnresolvedSubmission.ts:51`).
3. Sampai saldo baru ada: bagian greeting jangan jatuh ke "Welcome to Salapi" untuk pengguna yang sudah masuk. Jika nama belum diketahui, `PrototypeHomeScreen.tsx:208` seharusnya menahan baris (ruang tinggi tetap, tanpa teks) bukan memakai teks tamu. Kartu saldo memakai skeleton yang sudah menjaga tinggi (`min-height:128px`, `PrototypeHomeScreen.module.css:13`), jadi tidak ada pergeseran, tetapi tetap "kosong".

Keputusan owner (satu-satunya yang menyangkut produk): sebelum saldo baru tiba, tampilkan skeleton (jujur, tidak ada angka lama yang melompat) atau saldo lama bertanda "memperbarui" (angka salah beberapa detik setelah uang bergerak)? Rekomendasi: skeleton plus langkah 2, sehingga hampir selalu sudah terisi. Saldo pra-tulis tidak boleh tampil sebagai nyata.

Tes yang mengunci: `web/scripts/private-cache.test.mts:160-215` (saldo dan `home-wallet` dijatuhkan setelah tulis, pembacaan sebelum tulis tidak disimpan; tetap benar untuk saldo, tambahkan tes handle tidak ikut dijatuhkan), `web/scripts/home-wallet-actions.test.mts`, `web/scripts/prototype-home-live.test.mts:254-271` (greeting), `web/scripts/instant-taps-stubs.mts`, `web/e2e/market-prices.spec.ts:33-50`, `web/e2e/google-signin.spec.ts:103,202` dan `web/e2e/security.spec.ts:105,137` (mengharapkan "Welcome to Salapi" untuk tamu; tetap benar bila hanya pengguna masuk yang ditahan). Tes baru: setelah `invalidateMoneyReads` `readCached(owner, homeHandle)` masih ada; greeting pengguna masuk tidak pernah "Welcome to Salapi" sebelum nama diketahui.

Risiko: nama lama tampil setelah rename (tutup dengan menulis nama baru di `UsernameOnboarding`). Pembacaan latar setelah tulis menambah satu Server Action per tulis (tidak mengganggu karena Server Action berjalan di belakang). Pembacaan latar yang kalah balapan dengan tulis kedua dibatalkan oleh generasi (perilaku yang sudah ada).

## Batas verifikasi
- Tidak diverifikasi di perangkat Android; kesimpulan dari kode, CSS, dan curl. Bentuk skeleton 2+1 (butir 2) adalah penalaran dari CSS, belum dilihat di render.
- Waktu Server Action `homeWalletOverview` (~2 s) berasal dari laporan owner, tidak diukur (butuh sesi login).
- Apakah cache CDN menghormati `cache: "no-store"` klien: belum terverifikasi.

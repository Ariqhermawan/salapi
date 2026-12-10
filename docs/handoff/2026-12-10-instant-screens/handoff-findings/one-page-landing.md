# Temuan: layar satu halaman yang bisa scroll, dan landing di ponsel

Tanggal: 10 Des 2026. Branch perf/instant-screens (origin/main f9530c5). Tidak ada berkas di web/ yang diubah.
Metode: baca kode + ukur di browser. Ukur lokal memakai dev server yang sudah jalan di localhost:4791 (mode LOCAL_PREVIEW, tanpa login) dan salapi.app/ (publik, tanpa cookie).

## 1. Create step 1 di bingkai ponsel landing: kartu "unfinished cause" membuat layar scroll

### Akar masalah [Pasti untuk angka dasar, Kemungkinan Besar untuk tinggi kartu]
- Tanpa kartu, step 1 muat tapi TANPA sisa ruang. Terukur (dev lokal): isi layar `sh` = 788 px. Scroller `#app-content` di bingkai ponsel desktop = 788 px (iframe 844 dikurangi 56 px status bar gambar ponsel). Selisih 0. Di ponsel sungguhan 390x844 ada sisa 56 px; di 360x800 sisa 12 px; di 360x640 (Chrome Android dengan toolbar) scroll 148 px dan "Powered by" (bawah 676) tertimpa tombol Continue (atas 564).
- Susunan 788: padding atas 16 + `.top` 108 (header 48+16, step bar 44) + kartu 484 (terukur) + margin 12 + Powered by 40 (margin 20 + baris 20) + padding bawah 112 (`PrototypeCreateCauseScreen.module.css:184` `.screen`, `.cta` di baris 305 menyisakan 76 px dari bawah).
- Kartu "Continue it" ada di `PrototypeCreateCauseScreen.tsx:920-925`, kelas `.sessionNotice` (`.module.css:418-421`): padding 16+16, gap 12, teks 24 px per baris, tombol 44 px, margin bawah 12. Tinggi = 100 + 24n = 124 (1 baris), 148 (2 baris, judul biasanya 2 baris di lebar 318 px), 172 (3 baris). Angka ini dihitung dari CSS, belum terukur di browser karena kartu hanya muncul saat login dan ada draft (unverified di browser).
- Maka dengan kartu: scroll sekitar 124 sampai 172 px di bingkai desktop. Konten bergeser ke bawah `.top` yang sticky (blur) dan "Powered by Stellar" (`:1111`) ikut terlihat di ujung scroll. Persis laporan pemilik.
- Selain itu kartu muncul SETELAH first paint (state `unfinished` diisi dari `opened.unfinished` di baris ~528 setelah Server Action), jadi form juga melompat turun. Ini pelanggaran aturan "tidak ada yang bergerak setelah first paint".
- E2E yang ada tidak menjaga ini: `e2e/screen-fit.spec.ts:80-84` (`expectCreateStepOneFits`) sengaja mengizinkan scroll jika ada notice ("if (notice.length === 0) expect(overflow).toBeLessThanOrEqual(0)"). Jadi kartu yang bikin scroll lolos CI.

### Source v4.2 (Create25.tsx @ ffc854b)
- Step 1 = satu `<Card>` (judul, Cause title, The story, Category) lalu `<PoweredBy />` inline di baris 550 (`mt-5 text-center`, bukan fixed). Source TIDAK punya kartu draft: draft disimpan di localStorage (`DRAFT_KEY`) dan dipulihkan diam-diam. Kartu "Continue it" adalah tambahan keputusan pemilik 9 Des, bukan source.
- Source `.textarea` tinggi 124 px (index.css:347), app kita 132 px (`.module.css:199`). Selisih 8 px menambah himpitan tanpa dasar source.
- `.screen` source `flex:1; overflow-y:auto; padding: statusbar+pt 16 calc(112px + safe-area)` jadi aturan 112 px bawah memang dari source.
- Source tidak punya aturan "tanpa scroll"; ia hanya muat karena isi pendek.

### Perbaikan terkecil (usulan)
1. Pindahkan penawaran draft keluar dari alur tata letak: tombol teks kecil "Continue draft" di sisi kanan `.header` (baris 48 px yang sudah ada, `:897-903`), judul draft di `aria-label`/`title`. Tinggi layar tetap 788, tidak ada lompatan layout. Buang `<section className={styles.sessionNotice} role="status">` untuk kasus ini. Alternatif yang ditolak: sheet/dialog (bergerak masuk) dan menyembunyikan "Powered by" (menyimpang dari source).
2. Beri sisa ruang: samakan `.card textarea` ke 124 px seperti source (+8 px sisa). Target sisa minimal 8 sampai 16 px di bingkai desktop.
3. Alert/error lain (`.sessionNotice` role=alert untuk sign-in, `.error`, `.hint` "Connecting your Salapi wallet…" di `:931-932`) juga menambah tinggi. `.hint` muncul lalu hilang = bergerak. Pindahkan ke slot tinggi tetap atau ke tombol CTA (disabled "Connecting…").

### Layar yang di source dirancang satu halaman, dan hasil ukur (dev lokal, tinggi #app-content; angka = sisa scroll px)
Di source semua layar berada di `.screen` yang `overflow-y:auto`; "satu halaman" di sini = layar pendek yang pada 390x844 tidak scroll.

| Rute | 390x844 | 360x800 | 360x640 | bingkai desktop (788) |
|---|---|---|---|---|
| /receive | 0 | 0 | 0 | 0 |
| /send (amount) | 0 | 0 | 48 | 0 |
| /notifications | 0 | 0 | 0 | 0 |
| /activity (data preview) | 0 | 0 | 34 | 0 |
| /withdraw | 0 | 0 | 0 | 0 |
| /referral | 0 | 0 | 18 | 0 |
| /create step 1 | 0 (sisa 56) | 0 (sisa 12) | 148 | 0 (sisa 0) |
| /you | 503 | 567 | 727 | 559 (panjang, memang scroll) |

Belum terukur: /signin (jalur MSYS merusak argumen, tidak diulang), /topup, /you/verify, /username, Donate amount, Vault. Perlu dijalankan ulang dengan skrip generik di bawah.
Catatan: /activity dan /send di preview berisi data contoh; di akun nyata tinggi bisa beda.

### Satu mekanisme bersama (usulan)
- Penanda: atribut `data-one-page` di akar layar satu halaman (Create step 1, Send amount, Receive, Withdraw, Referral, Notifications kosong, Sign in).
- Aturan: layar bertanda memakai pola Home PR #317: bagian lentur (`flex:1 1 0; min-height:0`) mengalah lebih dulu (seni/gambar, jarak), bukan zoom. Jangan `overflow:hidden` pada `.sl-main` untuk layar berisi input, karena keyboard virtual memperkecil viewport dan field jadi tak terjangkau.
- Penjaga: satu spec baru `e2e/one-page-screens.spec.ts` (atau perluas `screen-fit.spec.ts`): untuk setiap rute bertanda x ukuran (393x803, 412x811, 390x844, 360x800, 360x640, bingkai landing 393x851 `?view=app#/rute` di desktop) assert `#app-content.scrollHeight <= clientHeight` DAN tidak ada kotak yang menimpa `.cta`. Hapus pengecualian notice di `expectCreateStepOneFits`, dan tambahkan kasus dengan draft (stub `openCauseCreate` agar mengembalikan `unfinished`).
- Skrip ukur yang dipakai (bisa dijadikan dasar): buka rute, tunggu 5 s, baca `#app-content.scrollHeight - clientHeight`.

### Tes yang mengunci perilaku sekarang
- `web/e2e/screen-fit.spec.ts`: "screens that fit the phone do not scroll" (3 ukuran, termasuk /create, /signin, /notifications, /activity), "long screens still scroll", "Create step 1 fits the landing's phone page without scrolling" (393x851).
- `web/scripts/home-fit.test.mts` mengunci fit Home (`lib/home-fit.ts`), bukan Create.
- Risiko: mengganti kartu jadi tombol header mengubah teks yang mungkin dikunci i18n (`lib/i18n/cause-organizer.ts`, kunci "You have an unfinished cause", "Continue it"). Cari dengan git grep sebelum mengubah. Perubahan ukuran textarea menggeser screenshot parity (golden Create).
- Keputusan pemilik: (a) boleh kartu draft jadi tombol di header (usulan) atau pilih lain; (b) apakah textarea kembali 124 px seperti source.

## 2. Landing di ponsel: veil biru kosong lalu halaman lebih tinggi dari layar

### Terukur di salapi.app/ (Chromium emulasi Android, jaringan cepat)
| Viewport | tinggi dokumen | overflow | ket. |
|---|---|---|---|
| 360x640 | 1151 | 511 | link ke-2 terpotong |
| 360x800 | 1151 | 351 | |
| 390x844 | 1129 | 285 | link ke-3 terpotong |
| 412x780 | 1134 | 354 | |
| 412x915 | 1134 | 219 | stats di 934-1054 |

Posisi di 390x844: link 657-897, stats 929-1049. Veil: `data-state` on lalu off dalam sekitar 0,5 sampai 0,8 s pada jaringan cepat; rekaman 1 fps pemilik menunjukkan ~1 s.

### Akar masalah 1: veil [Pasti]
- `index.html:36-80` menyisipkan `#lp-veil` di semua viewport, `data-play="late"` bila tidak ada carry sessionStorage. `landing.css:94-111` mengisi layar penuh dengan latar biru dan menggambar rangka ponsel (SVG 414x868). Di ponsel (<640) tidak ada ponsel di landing, jadi gambar itu tidak bermakna; art-nya baru muncul setelah delay 300 ms (`landing.css:133`), jadi ~300 ms pertama murni biru kosong.
- `landing.js:259,261-265`: `COLD_MARK_MS=300`, `COLD_FLOOR_MS=800`. Jika konten siap lebih dari 300 ms (font + PNG di jaringan ponsel hampir selalu), veil DIPAKSA tampil minimal 800 ms dari `timeOrigin`, lalu fade 300 ms (`landing.css:97`). Jadi floor ini murni penundaan buatan untuk kunjungan dingin. Tunggu font/art ada di `landing.js:331-335` (maks `MAX_WAIT_MS=3000`).
- Source Landing.tsx tidak punya veil sama sekali (ini tambahan app).

### Akar masalah 2: tidak muat [Pasti]
- `.lp` (`lp.css:132-138`) hanya `padding`, tinggi mengikuti isi, tanpa `height`/`dvh`. Tumpukan di 390 lebar: bar+16, header ~151 (nama 40, by 24, lencana, foot), `.lp-space` 40, judul 2 baris (clamp 30-40 px, ~96), `.lp-sub` padding 24+40 dengan dua paragraf 18/26 (masing-masing 2 baris) dan `.lp-art` 143 px tetap (`lp.css:154-158`), `.lp-links` 3 x 72 + 2 x 12 = 240 (`:160-163`), `.lp-stats` 120 px, padding bawah 40. Total ~1129. Tidak ada aturan khusus <640 untuk tinggi pendek (aturan `max-height` hanya mulai 1024).
- Di 360 lebar teks membungkus lebih banyak (+22 px), jadi 1151.
- Source juga bertumpuk dan scroll di ponsel (tanpa stats). Layar-pas-ponsel adalah keputusan pemilik, bukan source.

### Perbaikan terkecil (usulan)
Veil:
1. `landing.js:261-265`: untuk kunjungan dingin hapus floor: `if (since !== null) return Math.max(readyAt, since + floor); return readyAt;` (hapus `COLD_MARK_MS/COLD_FLOOR_MS`).
2. `index.html` skrip veil: bila `since` kosong dan `matchMedia('(max-width: 639px)')` cocok, jangan sisipkan veil (body sudah `#08102e`, font Outfit sudah dipreload). Tambah `font-display: block` pada @font-face Outfit (`landing.css:~6`, sekarang `swap`) supaya teks tidak berganti font setelah paint. Gambar `.lp-art` punya width/height, ruangnya sudah dicadangkan.
Tata letak (<640, semua tinggi):
3. `.lp { height: 100svh; min-height: 100svh; overflow: clip; padding-bottom: calc(16px + env(safe-area-inset-bottom)); }` (svh, bukan dvh, agar tidak bergerak saat toolbar Chrome hilang; `--vh-n` JS juga dipakai veil sebagai angka tetap).
4. Bagian lentur: `.lp-space` `flex:1 1 0; min-height:8px`; `.lp-sub` `flex:1 1 0; min-height:0`; `.lp-art` `flex:1 1 0; min-height:0; width:auto; max-height:143px; object-fit:contain`; `.lp-link` `min-height:56px` (dari 72) di tinggi pendek; paragraf kedua `.lp-sub p:last-child` disembunyikan bila `max-height:700px`.
5. Sembunyikan `.lp-stats` di ponsel (atau tampilkan satu baris 2x2 ~56 px hanya bila `min-height:900px`). Hitung kebutuhan minimum di 360x640: 64 (bar+pad) + 151 + 16 + 72 + 52 (satu paragraf) + 192 (3 x 56 + 24) + 16 = ~579, sisa ~61 px untuk seni. Di 844: sisa ~265 muat seni 143 + paragraf kedua 52 + jarak, tidak muat stats 120 (355 > 265). Di 915: sisa ~336 juga kurang untuk stats penuh. Jadi stats tidak bisa ikut layar pertama di ponsel manapun kecuali dipadatkan.
Hasil yang diharapkan di 360x640, 360x800, 390x844, 412x915: `document.scrollingElement.scrollHeight === innerHeight`, tiga kartu penuh terlihat.

### Tes yang mengunci
- `web/scripts/landing-parity.test.mts` (mengunci CSS/JS lewat regex: bar 72, tidak ada tan(atan2), `.lp-stats` aturan, veil timing, `sessionStorage` veil, phone/tablet membuka /app). Perlu diperbarui untuk floor dingin dan aturan <640 baru; ada regex yang mengunci `.lp-stats` pada `column-gap` per media query (baris 79) sehingga menyembunyikan stats di <640 harus tidak merusaknya (pakai media baru, jangan ubah aturan lama).
- `web/e2e/security.spec.ts:154-186` (ponsel Try the App ke /app, `.lp-bar` terlihat, `.lp-stats .lp-lang` tersembunyi) tetap harus lulus.
- `web/e2e/ipad-phone-frame.spec.ts` (WebKit iPad; hero menggambar ponsel hanya di tablet): pastikan aturan <640 tidak menyentuh >=640.
- Tes baru yang diusulkan di `security.spec.ts` atau spec baru: untuk 360x640, 360x800, 390x844, 412x915 dengan `isMobile`, `await page.goto('/landing')`, assert `scrollHeight <= innerHeight`, tiga `.lp-link` terlihat dalam viewport, dan `#lp-veil` tidak pernah `data-state="on"` lebih dari 300 ms pada kunjungan dingin (mock jaringan lambat via route delay pada font).

### Risiko
- `overflow: clip` + tinggi tetap memotong konten saat font besar dari pengaturan aksesibilitas Android atau layar landscape. Pertahankan scroll cadangan: pakai `min-height: 100svh` tanpa `overflow:clip` sehingga bila tak muat tetap scroll, bukan terpotong.
- Menghilangkan veil dingin di ponsel memunculkan pop-in font/gambar jika preload gagal; `font-display: block` membatasi dengan teks tak terlihat sampai 3 s.
- Skrip veil inline dan CSP nonce: `/landing` adalah satu-satunya rute `unsafe-inline` (memori keamanan), jadi perubahan inline masih diperbolehkan, tetapi jangan menambah sumber baru.

### Keputusan pemilik
- Stats (Registered organizers, Causes, Total raised, Donors) di ponsel: sembunyikan, padatkan jadi satu baris, atau biarkan di bawah lipatan dengan scroll. Rekomendasi: sembunyikan di layar pertama, tetap tampil di desktop.
- Boleh menghapus veil kunjungan dingin di ponsel sepenuhnya (rekomendasi: ya).

# Cluster motion: temuan (10 Des 2026)

Status: investigasi selesai, tidak ada berkas di `web/` yang diubah. Semua klaim kode dibaca langsung; yang tidak terverifikasi ditandai "unverified".

## Kesimpulan awal (risiko utama)

1. Keputusan owner (b), (c), (d) bertabrakan dengan tujuan owner yang sama ("semua layar utuh di first paint, tidak ada yang bergerak setelahnya, hanya data nyata") dan dengan source v4.2 ("Nothing plays on first load", "the project has no motion library", transform/opacity saja, enter < 300 ms). Count-up dari 0 menampilkan angka antara yang bukan data nyata, melanggar aturan "mock bukan hasil" di CLAUDE.md. Rekomendasi: hanya animasikan perubahan nyata (dari salinan tersimpan ke jawaban baru) dan transisi rute, tidak pernah dari 0 dan tidak pernah saat data tiba pada first paint.
2. `@number-flow/react` layak dipakai (React 19, SSR, CSP aman, a11y baik), tetapi menggantikan Money roll source (PR #322) dan harus ditulis ke `docs/product/plan-v42.md` sebagai keputusan owner baru, karena DESIGN.md source (baris "Money moves") menetapkan Money roll per digit dengan CSS saja.

## 1. Inventaris angka uang / hitungan / persen (kondisi sekarang)

Hanya `Money` (web/components/wallet/AmountCard.tsx:41-62) yang beranimasi. Pemakainya:

| Lokasi | Gerak sekarang |
|---|---|
| Home saldo USDC, `PrototypeHomeScreen.tsx:528` (`<Money key={currency} value={display}>`) | roll per digit saat nilai berubah; `key={currency}` membuat ganti mata uang mulai diam |
| Cause v2 raised, `CauseV2DetailScreen.tsx:489` | roll per digit |
| Cause v2 manage stats, `CauseV2ManageScreen.tsx:515,516,609-614` | roll per digit |
| Send/Tip "≈ XLM", `SendScreen.tsx:774`, `TipScreen.tsx:363` (`Equivalent`) | roll, diam saat field fokus |
| Input jumlah besar, `AmountCard.tsx:97-98` | overlay `Money` di atas input, roll saat preset diketuk |

Tidak beranimasi (teks biasa): saldo Home mode XLM lama, pool Vault (`PrototypeDisasterVaultScreen.tsx:133` `usd(state.vaultCents)`), persen progress (`CausePeek.tsx:215`, `HomeCausePicks.tsx:141`, `CircleTestnetSummary.tsx:117`), bar progress (`width: N%` tanpa transisi), jumlah donor, ticker. `components/ui/motion.tsx` punya `CountUp` lama berbasis float + rAF; hanya dipakai `components/Wallet.tsx:55` (jalur local preview). Tidak ada `ProgressFill`.

Perbedaan dengan source: `Money` source (`src/components/Money.tsx`) punya peta `seen` per `id` selama sesi, sehingga angka yang berubah saat layar ditinggal tetap berputar dari angka lama saat layar kembali, dan menunggu 320 ms slide masuk selesai. `Money` di repo tidak punya peta itu (state hanya per instance): Home yang di-mount ulang menampilkan angka terbaru tanpa roll. Ini celah kecil, bukan sumber gerakan bertahap.

## 2. Inventaris gerak masuk

- `globals.css:23-34`: `.sl-route` tanpa animasi saat load langsung; `data-enter` forward/back 280 ms (translateX 16px + fade), fade 150 ms untuk tab; `backwards` agar tidak ada stacking context menetap; mati total saat `.sl-route:has([aria-modal])`.
- `RouteMotion.tsx`: kunci per pathname; `replaceInPlace` untuk Thank you tanpa layar baru. Arah dari `routeEnter` (`lib/ui/app-tabs`).
- `.sl-state-enter` (`globals.css:14`, fade .6 ke 1 dalam 280 ms) kalah oleh `.sl-route{animation:none}` yang tertulis sesudahnya (urutan sumber, spesifisitas sama) sehingga tidak berjalan di rute; berjalan hanya jika dipakai tanpa `.sl-route` (unverified di mana).
- Success: `.entrance > *` rise-in 300 ms stagger 90 ms (`WalletKit.module.css:175`, `VaultParts.module.css:129`, `PrototypeDonationScreen.module.css:190`), sama dengan source `.entrance`.
- Lain: `sl-rise`, `s-anim-up` (kit lama), `stripIn` (`AppShell.module.css:31`), `enter` scale (`HomeCausePicks.module.css:66`), shimmer skeleton, sheet-in.
- Saklar reduced motion global: tidak ada. Setiap berkas CSS punya `@media (prefers-reduced-motion: reduce)` sendiri. Source punya satu aturan global `*{animation:none!important;transition:none!important}` (`src/index.css:572`). Hook JS: `useReducedMotion` di `components/ui/motion.tsx:24`.
- PR #305 (gerak tap/transisi) dan #311 (frame loading.tsx, RouteMotion) sudah live; tidak dibaca isi diff-nya (tidak perlu untuk temuan ini).

## 3. Riset `@number-flow/react`

Sumber: `npm view` + isi paket `@number-flow/react@0.6.2` dan `number-flow@0.6.2` (diunduh dan dibaca; modified 2026-07-18).

- Versi terbaru 0.6.2, MIT. peerDeps `react ^18 || ^19`, jadi React 19.2.4 dan Next 16.3.8 cocok. File klien diawali `'use client'`.
- Ukuran: lite ~4.6 KB gzip + wrapper React ~2.3 KB + csp/ssr ~0.7 KB, total sekitar 7-8 KB gzip. (Terkesan jauh di bawah anggaran 300 KB halaman app.)
- SSR: wrapper merender `<number-flow-react>` dengan `<template shadowrootmode="open">` berisi `<style>` + `<span role="img" aria-label="{angka}">`, plus fallback `<span>{angka}</span>` di light DOM. Jadi first paint server sudah memuat angka final tanpa animasi; animasi hanya saat `value` berubah setelah mount. Wajib diuji: Playwright `toHaveText` dan `innerText` pada `[data-home-balance]` (unverified apakah teks terbaca setelah hidrasi karena isi ada di shadow DOM).
- CSP: unverified di browser, tetapi pembacaan kode jelas. Ia membuat `<style>` di dalam shadow root lewat `document.createElement("style")` + `textContent` dan mengisi `nonce` bila prop/atribut ada; SSR menaruh `<style nonce=...>`. Tidak memakai `adoptedStyleSheets`/constructable stylesheet. `web/proxy.ts:98` memberi `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, dikunci tes `scripts/account-photo-csp.test.mts:145`, sehingga `<style>` inline diizinkan tanpa nonce. Syarat: `unsafe-inline` pada `style-src` tidak boleh dicabut (tidak ada nonce di style-src, kalau nonce ditambah maka unsafe-inline diabaikan dan harus meneruskan `nonce` ke komponen). Tidak ada `eval`.
- Reduced motion: hormat otomatis (`respectMotionPreference` default true; `useCanAnimate`). Saat reduced, angka berganti langsung.
- Aksesibilitas: `role="img"` + `aria-label` berisi seluruh angka (via ElementInternals dan SSR), jadi pembaca layar membaca "118.45", bukan per digit. Lebih baik dari Money sekarang saat sedang roll.
- Format: menerima `value` number atau string numerik (bukan bigint) dan memformat sendiri dengan `Intl.NumberFormat` (`locales`, `format`, `prefix`, `suffix`). Ini penting: tampilan sekarang berupa string jadi (`formatUsdcChipFigure`, `formatUsdcLocal`, mata uang "≈ ₱…", `formatXlmDisplay(…,2)`), bukan nilai mentah. Mengadopsi NumberFlow berarti membuat adaptor yang memberi nilai desimal mentah (string dari BigInt, tanpa float; `check-money-path.mjs` melarang `Number`/`toFixed` hanya di jalur inventaris, bukan di komponen UI, tetapi tetap hindari float) plus opsi format yang menghasilkan teks identik dengan formatter lama (pemisah ribuan, jumlah desimal, simbol). Selisih format satu karakter akan mematahkan tes golden.
- Pilihan: `animated`, `trend`, `transformTiming`, `spinTiming`, `isolate`, `willChange`; `NumberFlowGroup` agar beberapa angka sinkron.
- Risiko kecil: custom element + shadow DOM tidak bisa diwarnai/diberi ukuran font lewat CSS selector anak; ikuti `font`/`color` yang diwariskan, gunakan `::part(digit)`. Mode input jumlah besar (`AmountCard`) memakai overlay di atas `<input>` dengan metrik teks identik; NumberFlow memberi `padding` vertikal pada `.digit` (var di ssr) sehingga overlay perlu diselaraskan ulang (unverified di visual).

## 4. react-bits (diverifikasi dari repo DavidHDev/react-bits)

- `AnimatedContent`: import `gsap` dan `gsap/ScrollTrigger`.
- `FadeContent`: juga `gsap` dan `ScrollTrigger` (di versi sekarang bukan CSS murni).
- `AnimatedList`: `@hugeicons/react`, berkas `AnimatedList.css`, navigasi keyboard, 552 baris, bukan sekadar stagger.
- `CountUp`: `motion/react` (`animate`, `useInView`, 449 baris), mulai saat masuk viewport dan menghitung dari nilai awal.

Repo tidak punya `gsap` maupun `motion` di `web/package.json`. Menambahkan keduanya melawan aturan "Jangan menambah dependency untuk hal yang bisa ditulis beberapa baris" (CLAUDE.md §3.3) dan source ("CSS only, the project has no motion library"). Efek yang sama tersedia dengan token yang ada:

- Masuk (fade + naik kecil): `@keyframes rise-in { from { opacity:0; translate:0 8px } }` 300 ms `cubic-bezier(.32,.72,0,1)`, sudah ada sebagai `.entrance` (WalletKit) dan `sl-rise`. Cukup satu kelas bersama.
- Stagger baris: `animation-delay: calc(var(--n)*50ms)` dengan `--n` dari indeks (batasi sampai 6 baris pertama; sisanya tanpa delay), pola sama dengan `.entrance > :nth-child`.
- Count-up: tidak perlu. NumberFlow sudah menganimasikan dari angka lama ke baru.

## 5. Tes yang mengunci Money dan gerak

- `scripts/amount-field.test.mts:50-65`: mengunci teks sumber `Money` (`<Money key={currency} …>`, regex raised, `if (prev === null) return <span …>`, `settleMs`, `content: attr(data-prev) / ""`, reduced-motion). Ini akan gagal total saat Money diganti; wajib ditulis ulang, bukan dilonggarkan diam-diam.
- Stub `Money: ({value}) => value` di `home-wallet-actions.test.mts:79`, `prototype-home-live.test.mts:97,186`; stub AmountCard di `revamp-account-i18n.test.mts:59`. Bila komponen baru diimpor dari modul lain, tambahkan ke peta modul VM-nya (jebakan "Unexpected dependency" di CLAUDE.md §3.4). Paket pihak ketiga ESM + custom element tidak bisa dimuat di VM tes, jadi bungkus dalam satu modul `components/ui/MoneyFlow.tsx` yang bisa di-stub.
- `scripts/dark-theme.test.mts:87,207` memeriksa `AmountCard.module.css` (token warna); aturan `.money/.digit` boleh dihapus tetapi pemeriksaan token jangan putus.
- Golden/parsel: `scripts/prototype-home-live.test.mts` (teks Home), `scripts/usdc-boundaries.test.mts`, `scripts/asset-aware-display.test.mts`, `scripts/cause-v2-donor-display.test.mts`, `scripts/send-preview-receipt.test.mts`, `scripts/revamp-money-localization.test.mts` (format uang per locale), `scripts/wallet-parity.test.mts`.
- Gerak: `scripts/app-shell.test.mts`, `scripts/cause-v2-donor-display.test.mts`, `scripts/campaign-preview-storage.test.mts` dan `e2e/screen-fit.spec.ts` mereferensikan `sl-route`/RouteMotion. CSP: `scripts/account-photo-csp.test.mts`.
- Tidak ada tes yang mengunci "tidak ada library animasi" (grep `gsap|framer` kosong).
- E2E: `e2e/smoke.spec.ts` menyebut Money/roll; baca teks saldo di E2E Home (`home-viewport-fit.spec.ts`) bila memakai `[data-home-balance]` (unverified isinya).

## 6. Yang ditetapkan source v4.2 untuk gerak (agar tidak dilanggar)

- "Money moves" (DESIGN.md, 16 Nov 2026): angka yang bisa berubah saat dipakai dicetak dengan `Money`, bar dengan `ProgressFill`; hanya digit yang berubah yang berputar (naik bila bertambah, turun bila berkurang); angka tetap (kalimat, baris review, receipt) tetap teks biasa; jumlah besar di amount step berputar saat preset memberi angka dan "≈" di bawahnya (`Equivalent`) ikut; saat field fokus keduanya tidak bergerak.
- `Money.tsx`: "Nothing plays on first sight"; ingat angka terakhir per id; `ProgressFill` menggeser lewat `translate` 500 ms (bukan `width`).
- `index.css:461-464`: CSS saja, tanpa library; masuk ease-out < 300 ms, keluar lebih cepat, hanya transform dan opacity (digit-in sendiri memakai filter blur 3px, pengecualian source); perubahan state = transition, sekali jalan = keyframes.
- Layar: forward 280 ms dari kanan, back dari kiri, tab fade 150 ms, "Nothing plays on first load", fill `backwards` saja (insiden title bar tertutup blur 15 Nov 2026).
- Success: `.entrance` rise-in 300 ms stagger 90 ms dari 80 ms.
- Reduced motion: satu aturan global menonaktifkan semua animasi dan transisi.
- Tidak ada: stagger untuk baris daftar, count-up, entrance kartu per data. Keempat keputusan owner (a) sampai (d) adalah penyimpangan dari source dan harus ditulis ke plan.

## 7. Rencana adopsi minimal (urutan, berkas, tes)

0. Owner menulis keputusan ke `docs/product/plan-v42.md` (lihat daftar keputusan di bawah).
1. PR A (satu topik): `npm i @number-flow/react@0.6.2` (tanpa tanda `^`; satu-satunya dependency baru). Buat `components/ui/MoneyFlow.tsx`: pembungkus `NumberFlow` yang menerima nilai mentah string + `{locale, currency/prefix/suffix, digits}`; `suppressHydrationWarning` sudah ditangani paket; `animated` dimatikan bila nilai awal sama (first paint diam); `willChange` nonaktif. Jaga `aria-live="polite"` Home di elemen pembungkus. Ganti dulu satu layar (Home saldo USDC), bandingkan teks keluaran dengan formatter lama di tes unit sebelum menyambungkan layar lain.
2. PR A lanjutan: ganti `Money` di Cause v2 raised dan Manage; ganti overlay `AmountCard` dan `Equivalent`. Hapus `.money/.digit/digitIn/digitOut` dan kode roll `Money` hanya setelah semua pemakai pindah. Perbarui stub tes menunjuk `MoneyFlow`.
3. PR B: pool Vault dan persen/bar (`ProgressFill` ala source: `translate` 500 ms) hanya bila angka berubah dari salinan tersimpan; tidak dari 0.
4. PR C (opsional, setelah owner memilih): satu kelas `.sl-enter-rise` + `.sl-stagger` di `globals.css` (rise 8px, 300 ms, delay `--n*50ms`, maks 6 baris, hanya pada push rute via `[data-enter]`, bukan saat data tiba), reduced-motion lewat satu aturan global baru di `globals.css`.
5. Tes tiap PR: `npx tsc --noEmit`, `npm run lint`, `test:performance`, `test:revamp`, `test:usdc`, `test:home-fit`, `test:money`, `test:wallet`, `amount-field.test.mts` (tulis ulang), `account-photo-csp.test.mts`, plus satu tes baru yang merender `MoneyFlow` di VM (stub) dan satu E2E Playwright: first paint Home menampilkan angka final tanpa `animations` aktif (`document.getAnimations().length === 0` pada frame pertama), lalu perubahan nilai memicu animasi. Cek manual di Android Chrome (rekaman 1 fps owner) setelah deploy.

## 8. Keputusan yang diminta dari owner

1. Mengganti Money roll source dengan NumberFlow: setuju, dan catat ke plan sebagai penyimpangan sengaja dari DESIGN.md "Money moves".
2. Count-up (d) hanya saat angka berubah dari salinan tersimpan nyata (rekomendasi), atau juga dari 0 saat first show (tidak direkomendasikan: angka antara bukan data nyata dan menggeser first paint).
3. Entrance kartu (b) dan stagger daftar (c) hanya saat layar masuk via RouteMotion (rekomendasi), bukan saat data tiba, agar tidak ada gerak setelah first paint yang diminta owner.
4. Saklar reduced-motion global satu aturan (seperti source) menggantikan puluhan blok per berkas, atau biarkan per berkas.

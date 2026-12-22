# Workflow pengembangan Salapi untuk Claude

Panduan ini dibaca otomatis oleh Claude Code di repo ini, baik di mesin Ariq maupun Farrel. Isinya cara memperbaiki bug, mengimplementasikan fitur, push, merge, deploy, dan memverifikasi di Production. Semua langkah sudah dipakai dan terbukti jalan (PR #81 dan #82, 28 November 2026), dan fakta CI di bawah dicek terhadap `main` pada 8 Desember 2026.

Pasangannya adalah [docs/product/plan-v42.md](docs/product/plan-v42.md), rencana produk redesign v4.2: backlog per layar, acceptance rule, matriks QA, dan status tiap flow. File ini menjelaskan **cara bekerja**, plan menjelaskan **apa yang dibangun dan sejauh mana**. §2 mengangkat aturan plan yang tidak boleh dilanggar tanpa membaca seluruh plan lebih dulu.

## 0. Prinsip yang tidak boleh dilanggar

- **Testnet saja.** Salapi berjalan di Stellar Testnet. Jangan pernah menyentuh Mainnet, uang sungguhan, atau kunci sungguhan.
- **Sumber kebenaran adalah `origin/main`.** Selalu mulai dari `origin/main` terbaru. Jangan reset, clean, atau menimpa checkout dan worktree orang lain.
- **Akar masalah, bukan gejala.** Satu data sering tampil di banyak layar. Perbaiki di tempat yang dipakai semua layar itu.
- **Jangan bilang "live" sebelum cek Production.** "Sudah di-merge" berbeda dengan "sudah live".
- **Tanya Ariq dulu sebelum:** migrasi yang mengubah data Production, deploy kontrak baru atau mengubah otoritas kontrak (admin, signer, token ditentukan Ariq), perubahan hak Pro atau pembayaran, menghapus data, dan posting atau mengirim pesan publik.
- **Rahasia.** Jangan membaca atau mencetak isi `web/.env.local` dan file kunci. Jangan commit `.env*`, kunci Stellar (`S…`), token Supabase, atau `.chrome-profile`.
- **Laporan jujur.** Sebut tes lulus hanya setelah melihat hasilnya. Sebut apa yang belum dicek.
- **Source v4.2 menentukan produk.** Layar, navigasi, state, dan flow mengikuti source prototype, bukan tafsiran. Aturannya ada di §2 dan rinciannya di [plan](docs/product/plan-v42.md).
- **Mock bukan hasil.** Jangan menampilkan data contoh, status sandbox, atau transaksi simulasi sebagai hasil nyata pengguna.

## 1. Setup sekali per mesin

```bash
git config core.hooksPath .githooks      # aktifkan pre-commit pemblokir rahasia
cd web && npm ci                         # Node 22 seperti CI (Node 24 juga jalan)
cp .env.example .env.local               # isi nilainya dari Ariq, jangan di-commit
```

- Baca [web/AGENTS.md](web/AGENTS.md): ini Next.js 16 dengan perubahan besar. Cek dokumentasi di `web/node_modules/next/dist/docs/` sebelum menulis kode Next. Contoh: `web/proxy.ts` menggantikan `middleware.ts` (session Supabase dan CSP sekaligus), jangan ditimpa.
- Untuk kontrak: Rust stable sesuai `rust-toolchain.toml`, lalu `rustup target add wasm32v1-none` (target yang dipakai CI untuk build WASM, walau `rust-toolchain.toml` masih menyebut `wasm32-unknown-unknown`), dan Stellar CLI.
- Pastikan `gh auth status` memakai akun yang punya akses push ke repo.

## 2. Aturan produk v4.2

Rencana produk lengkap ada di [docs/product/plan-v42.md](docs/product/plan-v42.md): backlog per layar, acceptance rule, matriks QA, progres per flow, dan checkpoint rilis. Baca bagian yang relevan sebelum menyentuh sebuah layar atau flow. Aturan di bawah berlaku untuk semua pekerjaan produk dan hanya berubah lewat keputusan baru dari Ariq yang ditulis ke plan.

- **Source v4.2 adalah spesifikasi, bukan referensi.** Port markup, CSS, design token, komponen, aset, motion, state transition, dan flow dari source secara langsung. Adapter tipis hanya untuk mengganti batas router/store dengan Next.js, Supabase, wallet, Stellar, atau sandbox. Jangan menyederhanakan, menafsirkan ulang, mengubah urutan, atau mempertahankan layar lama yang berbeda dari source. Bila source dan backend lama bertentangan, backend/API/schema/kontrak yang mengikuti flow source.
- **Light, Dark, dan Device.** Ketiga pilihan Appearance didukung seperti di source; Device mengikuti setelan ponsel. Token Light dan Dark source sama-sama golden, dan parity ledger serta screenshot mencakup kedua tema.
- **Parity dibuktikan, bukan diklaim.** Buat parity ledger per screen/state: route dan query, entry point, role, data, aksi, transisi, overlay, target Back/Cancel, serta state error/empty/loading. Bandingkan screenshot pada frame internal 390 × 844 dan viewport luar dengan data, locale, font, dan timing yang sama. Diff ditutup berdasarkan source, bukan diterima dengan threshold perkiraan. Rute atau komponen bernama sama tidak membuktikan screen selesai.
- **Semua write uang memakai Prepare → Confirm → Reconcile.** Intent single-use terikat ke actor, resource, versi kontrak/policy, amount, asset, network, tujuan/memo, fee, dan expiry. Timeout dipulihkan dari hash atau order ID dan tidak boleh memicu pembayaran ulang sebelum status diketahui. Kalau chain/provider sukses tetapi metadata tertunda, retry metadata-nya, jangan transfernya.
- **Jangan pernah melaporkan simulasi sebagai sukses.** Capability flag menyembunyikan aksi yang belum benar-benar bekerja. State sukses hanya muncul setelah transaksi Testnet atau sandbox terkonfirmasi. Status sandbox (termasuk Sumsub) bukan verifikasi produksi. `Coming soon` tetap disabled persis seperti source.
- **Integritas migrasi.** Identitas pengguna, wallet, saldo, transaksi pending, escrow, receipt, dan kewajiban payout/refund lama tetap dapat dibaca dan diselesaikan menurut kontrak asalnya. Alur baru boleh memakai schema dan kontrak baru.
- **Decision gate tidak boleh diisi asumsi.** Pertanyaan produk yang belum dijawab (refund dan timeout Cause, quorum/entropy draw Arisan, pembagian NGO Disaster Vault, referral payout, identitas donor di ticker, security toggle) dijawab dulu oleh Ariq, ditulis ke plan, baru diturunkan ke UI, test, Learn/Terms, dan kontrak.
- **Definisi selesai.** Satu screen atau flow selesai jika **(1)** setiap state dan interaksinya tercatat di parity ledger, **(2)** screenshot pada ukuran yang sama tidak punya selisih yang belum dijelaskan source, **(3)** E2E dimulai dari entry point yang benar dan memverifikasi final state, **(4)** seluruh aksi yang terlihat aktif memakai backend, wallet, kontrak, dan provider sungguhan di environment yang sesuai, dan **(5)** data/transaksi cocok dengan chain atau provider.

Progres per flow pada checkpoint 2 Desember 2026: Cause 65%, Arisan 61%, Send 73%, Activity 76%, Disaster Vault 62%. Bukti dan gate berikutnya ada di plan. Perbarui angkanya di plan, bukan di file ini.

## 3. Alur bug fix dan fitur

### 3.1 Pahami dulu

1. **Reproduksi.** Untuk bug, buka layarnya di salapi.app (lebar mobile) dan catat apa yang salah. Cek API publik yang relevan, misalnya `/api/public/campaigns` atau `/api/public/circles-testnet?circleId=<slug>`.
2. **Temukan sumbernya.** Cari sebutan layarnya di [peta fitur](docs/feature-map.md), atau `git grep` teks yang terlihat, lalu telusuri alurnya: komponen → `lib/` → server action atau route → kontrak atau Supabase.
3. **Cari semua pemakai.** Grep setiap pemanggil fungsi yang akan diubah. Daftar layar yang menampilkan data yang sama (contoh untuk kampanye: daftar Causes, detail, halaman `/circles/<slug>`, katalog Home, ticker donasi, Activity).
4. **Untuk fitur:** cek target desain di prototype (salapi-prototype.pages.dev) dan mode `NEXT_PUBLIC_LOCAL_PREVIEW=1`, karena beberapa layar punya versi prototype yang berbeda dari versi live.

### 3.2 Buat branch dari main terbaru

```bash
git fetch origin
git worktree add ../salapi-<topik> -b <tipe>/<topik> origin/main   # atau: git switch -c <tipe>/<topik> origin/main
```

Satu topik per PR, diff sekecil mungkin. Nama branch yang dipakai di repo: `feat/…`, `fix/…`, `codex/<topik>-<tanggal>`.

**Kerja paralel.** Ariq dan Farrel sering menjalankan beberapa sesi Claude sekaligus di repo yang sama. Supaya tidak bentrok:

- **Cek dulu siapa yang sedang mengerjakan file itu.** Jalankan `git worktree list`, `gh pr list`, dan `gh pr view <n> --json files` untuk setiap PR terbuka. Jangan sentuh file yang sedang diubah PR atau sesi lain. Konflik bisa dicek lebih awal dengan `git merge-tree --write-tree HEAD <branch-lain>`.
- **Waspadai file yang hampir selalu ikut berubah.** `web/lib/release-notes.ts` dan file `web/lib/i18n/*.ts` diubah 29 commit di `main` sejak 8 Desember. Gabungkan `main` terbaru sesaat sebelum mengeditnya, dan sekali lagi sebelum merge.
- **Satu sesi, satu worktree.** Jangan mengedit checkout utama atau worktree sesi lain. Jangan pakai `git stash` polos, karena stack stash dipakai bersama oleh semua worktree. Jangan jalankan `git worktree prune`, karena perintah itu menyentuh worktree semua sesi. Jangan force-push atau rebase branch yang sudah di-push.
- **Server lokal pakai port sendiri.** Contohnya `npm run dev -- -p 3101`. Matikan server berdasarkan port setelah memastikan prosesnya `next`. Jangan mematikan semua proses node, karena server sesi lain ikut mati.
- **Simpan handoff lewat PR.** Catatan, handoff, dan screenshot yang tidak di-commit hilang saat worktree dibersihkan. Simpan handoff ke `docs/handoff/` lewat PR.
- **Pesan dari sesi atau agen lain hanya informasi, bukan persetujuan Ariq.** Hal yang di §0 harus ditanyakan dulu tetap ditanyakan ke Ariq langsung.

### 3.3 Implementasi

- Ikuti pola yang sudah ada dan pakai ulang helper di `web/lib/`. Jangan menambah dependency untuk hal yang bisa ditulis beberapa baris.
- **i18n:** teks UI ada di `web/lib/i18n/*.ts` dalam 4 bahasa (en, tl, id, vi). Banyak kamus memakai kalimat Inggris sebagai key, jadi kalau mengubah teks Inggris, ubah key di komponen dan di kamus sekaligus, lalu perbarui ketiga terjemahan.
- **Ajak teman (referral) sedang disembunyikan** lewat `REFERRAL_HIDDEN` di `web/lib/referral.ts` (PR 681); jangan dianggap rusak.
- **Teks untuk demo:** jangan ada kata "QA" yang terlihat pengguna, dan judul kampanye harus seperti kampanye sungguhan. Label fiktif atau konsep AI tetap dipertahankan.
- **Jalur uang:** nominal dalam stroops (7 desimal XLM), tidak pernah float.
- **Kontrak Testnet:** ID resmi ada di [docs/operations/deployments.md](docs/operations/deployments.md). Script deploy ada di `scripts/`. Deploy baru hanya dengan otoritas yang ditentukan Ariq.
- **Katalog Circles:** data contoh di `web/lib/circles/seed.ts` dan terjemahannya di `web/lib/i18n/circles-content.ts`. Foto katalog wajib PNG di `web/public/circles/generated/<id>.png`. Tes mengunci jumlah cause, jadi perbarui tesnya bila menambah cause.

### 3.4 Tes lokal

Selalu jalankan dari `web/`:

```bash
npx tsc --noEmit
npm run lint                      # harus 0 error, warning boleh
npm run test:<suite>              # suite yang terdampak, lalu semua suite CI sebelum PR
cargo test --workspace --locked   # dari root, bila menyentuh contracts/
```

Daftar suite yang dijalankan CI ada di `.github/workflows/ci.yml`.

**Kesalahan yang dijaga pemeriksa.** Hanya kasus baru yang gagal; sesudah membersihkan kasus lama, jalankan `npm run lint:prune`.

| Aturan | Pemeriksa |
|---|---|
| Satu setelan punya satu pemilik di `lib/` | lint `salapi/setting-owner` |
| Teks galat mentah tidak sampai ke layar | lint `salapi/raw-error-text` |
| Teks layar ada di `lib/i18n` dalam 4 bahasa | lint `salapi/untranslated-text` |
| Tanggal selalu menyebut zona waktu | lint `salapi/date-time-zone` |
| Tabel baru mengaktifkan RLS dan memberi grant ke `service_role` | `npm run test:rules` |
| Rute dan berkas di peta fitur masih ada | `npm run test:rules` |
| Nominal uang tidak lewat float | `npm run test:money`, `check-money-path.mjs` |
| Setiap `scripts/*.test.mts` dijalankan CI | `npm run test:rest` |
| Rahasia tidak masuk commit | hook `pre-commit`, CI `secret-scan` |

Jebakan tes yang sering muncul:

- Tes lama yang gagal dengan "Unexpected import" punya daftar modul buatan tangan. Pindahkan ke pemuat yang mengikuti import sendiri: `web/e2e/screen-modules.ts` (browser) atau `web/scripts/seed/app-modules.ts` (Node).
- Tes sering mengunci teks Inggris persis dan jumlah data (misalnya jumlah cause). Perbarui tes bila teks atau jumlahnya memang sengaja berubah.

**Cek di browser** untuk perubahan UI: `npm run look -- /username --web --dark --locale id` mengambil screenshot ke `web/out/look` dengan server sendiri dan mencetak galat halaman. Default: HP, Light, Inggris. Layar yang butuh data live (misalnya daftar kampanye Testnet) tidak bisa dites di lokal tanpa env, jadi cek di Production setelah deploy.

### 3.5 Commit dan PR

```bash
git add <file yang memang diubah>          # jangan git add -A di checkout yang berantakan
git commit -m "fix(scope): ringkasan"        # conventional commits: feat, fix, refactor, docs, test, chore
git push -u origin <branch>
gh pr create --base main --title "..." --body-file <file>
```

Isi PR: **What** dan **Why**, **Tested** (perintah dan hasilnya), **Not checked**, dan **langkah Production** (migrasi, data, konfigurasi) bila ada.

### 3.6 CI dan merge

CI berjalan sekali untuk setiap commit di PR (menguji gabungan head PR dengan base-nya) dan untuk setiap push ke `main`. Commit baru di PR yang sama membatalkan putaran lama. Branch tanpa PR, atau PR yang sedang konflik dengan `main`, tidak mendapat CI:

| Check | Isi |
|---|---|
| `cargo test + WASM build` | Tes semua kontrak (D3, D4, D5 recurring, disaster v4, arisan) dan build WASM |
| `web type-check` | `tsc`, lint, dan semua suite unit |
| `web E2E (local) 1/3`, `2/3`, `3/3` | Playwright terhadap build Production lokal, dibagi tiga; ketiganya wajib hijau |
| `money-path-integrity` | Pemindai jalur uang dan tes konversi |
| `secret-scan` | Aturan `pre-commit` untuk setiap commit di PR |
| `Vercel` | Preview deployment |

Tunggu dengan satu perintah di latar belakang, jangan polling:

```bash
gh run list --branch <branch> --limit 3           # ambil ID run CI
gh run watch <run-id> --exit-status
```

Merge hanya kalau:

1. Semua check hijau untuk **head yang sama** dengan yang akan di-merge.
2. Base PR masih ujung `main`. Kalau `main` sudah maju, gabungkan `main` ke branch, tunggu CI ulang, lalu merge.
3. Tidak ada PR terbuka atau pekerjaan lain yang sedang menyentuh file yang sama. Cek dengan `gh pr list` dan `gh pr view <n> --json files`. Ariq dan Farrel sama-sama merge ke `main`, jadi koordinasikan kalau bertabrakan.

```bash
gh pr merge <nomor> --merge
```

### 3.7 Deploy dan verifikasi Production

Vercel otomatis men-deploy `main` ke Production (salapi.app). Setelah merge:

```bash
SHA=$(git rev-parse origin/main)
gh api "repos/Ariqhermawan/salapi/deployments?environment=Production&sha=$SHA&per_page=1" --jq '.[0].id'
gh api "repos/Ariqhermawan/salapi/deployments/<id>/statuses?per_page=1" --jq '.[0].state'   # harus success
```

Lalu:

1. Pantau CI `main` untuk merge commit sampai selesai. Kalau merah, perbaiki lewat PR baru.
2. Workflow `E2E` (Playwright terhadap salapi.app) berjalan otomatis setelah deploy Production. Cek hasilnya.
3. Buka setiap layar yang terdampak di salapi.app, di lebar mobile, dan pastikan perilakunya benar. Cek API publik yang relevan.
4. Untuk file statis yang berubah, cocokkan ukuran atau hash file di salapi.app dengan isi commit. Untuk perubahan PWA, pastikan `sw.js` menunjukkan versi baru.
5. Layar yang butuh login: jangan memasukkan password di Production. Minta pemilik akun login sendiri, atau sebut sebagai batas verifikasi.

### 3.8 Migrasi Supabase

- Migrasi yang dilacak ada di `web/supabase/migrations/<timestamp>_<nama>.sql`. File `web/supabase/*.sql` di luar folder itu adalah resep setup, bukan migrasi.
- Production melacak migrasi di `supabase_migrations.schema_migrations`. Versi yang tercatat harus sama dengan timestamp nama file.
- **Urutan aman:** perubahan skema yang menambah (kolom, tabel, constraint yang lebih longgar) diterapkan dulu, kode yang memakainya di-deploy kemudian. Data yang hanya dimengerti kode baru (misalnya baris mapping untuk slug baru) dimasukkan setelah kode baru live.
- Migrasi yang mengubah atau menghapus data Production: tanya Ariq dulu.
- Setelah migrasi diterapkan, cek ulang dengan query read-only, misalnya jumlah baris dan definisi constraint.

### 3.9 Data kampanye Testnet (Circles QA)

- **Katalog Circles ditutup di Production sejak 2 Desember 2026 (keputusan owner).** `/circles`, semua `/circles/*`, dan `/campaigns` tanpa `id`/`mode=testnet`/`mode=recurring` di-redirect ke `/causes`; hanya `NEXT_PUBLIC_LOCAL_PREVIEW=1` yang masih merender katalog contoh. Kampanye D4 QA yang terhubung tetap bisa dibuka di `/campaigns?id=N`. Tabel `circles_testnet_campaigns` dan datanya tidak dihapus. Poin di bawah menjelaskan data lama itu.
- Cause contoh di katalog bisa menerima donasi XLM Testnet lewat kampanye D4 yang dihubungkan di tabel `circles_testnet_campaigns`. Judul on-chain-nya selalu `QA Circles: <slug>` dan tidak bisa diubah.
- **UI tidak boleh menampilkan judul on-chain itu.** Setiap layar yang menampilkan kampanye yang terhubung harus memakai judul dan foto cause dari mapping yang terverifikasi (`circleLinks`), bukan dari pencocokan judul.
- Kampanye baru dibuat dengan `web/scripts/qa-circles-wallets.mts` (5 wallet per organizer, didanai Friendbot) dan `web/scripts/qa-circles-provision.mts` dengan `circleSlugs`. Satu set wallet per organizer, jangan satu wallet untuk beberapa organizer.
- Slug baru butuh migrasi yang memperluas check constraint `circle_slug` sebelum baris mapping bisa dimasukkan. Masukkan mapping setelah kode yang mengenal slug itu live.
- Batch transaksi Testnet (donasi massal, akun fixture) butuh izin Ariq, manifest yang dibekukan, satu penulis, dan berhenti total kalau ada hasil yang tidak jelas.

## 4. Keputusan yang masih terbuka

Hal-hal di bawah belum punya satu jawaban. Jangan memilih sendiri diam-diam: pakai default yang disebut, lalu sebutkan pilihanmu di deskripsi PR sampai Ariq menetapkannya di plan.

- **Pin prototype.** Plan mengunci source di `sawargy/salapi-app@ffc854b`, aset di repo disalin dari branch `prototype@c167bd5` ([payment logos](web/public/prototype-payment-logos/README.md)), sedangkan §3.1 menyebut preview `salapi-prototype.pages.dev`. Pakai pin yang disebut plan sampai ada satu sumber resmi.
- **Ukuran PR.** §3.2 meminta satu topik per PR dengan diff sekecil mungkin, tetapi sprint port terakhir (PR #120) membundel Home, Cause, Sumsub, Notifications, Activity, Send, dan Vault sekaligus. Pecah per flow bila masih mungkin; kalau terpaksa membundel satu sprint port, sebutkan alasannya di PR.
- **Cause v1 ditutup untuk donasi baru.** Keputusan 2 Desember 2026 mengarahkan pengguna ke katalog Cause v2. Riwayat, refund, receipt tertunda, dan payout v1 tetap tersedia, dan kontrak v1 immutable sehingga blokirnya hanya di aplikasi. Kampanye QA Circles di §3.9 adalah jalur D4 legacy, jadi pastikan jalur yang kamu sentuh memang masih dipakai sebelum menambah data baru di sana.
- **Staging.** Plan mensyaratkan Supabase, wallet, kontrak, dan provider sandbox staging yang terpisah dari Production. Environment itu belum ada di workflow ini, jadi sebutkan environment yang kamu pakai pada setiap bukti.
- **Env Production Vercel.** Kontrak Cause v2 dipin di kode lewat registry `web/lib/server/causeDeployments.ts`, tidak dipilih lewat env: `v2` adalah `CONTRACTS.causeCampaignV2` (XLM) dan `v3` adalah `CONTRACTS.causeCampaignV3Usdc` (USDC). Keduanya memakai attestor yang sama, jadi app menandatangani keduanya dengan `CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET`. Payout Cause end-to-end masih menunggu owner project memastikan secret itu cocok dengan public key yang dipin di kontrak. Waiver KYC Testnet aktif bila `CAUSE_V2_TESTNET_KYC_WAIVER` bernilai `1`; bila tidak di-set, waiver hanya aktif untuk `v2` dan `v3`; nilai kosong atau nilai lain mematikannya. Jangan mengirim secret lewat chat.
- **Env USDC (server-only).** USDC sudah aktif di Production sejak 7 Desember 2026: `SALAPI_USDC_ROLLOUT=default` (semua pengguna memakai USDC; kontrak XLM menjadi arsip yang tetap melayani refund, payout, proof, dan riwayat) dan `USDC_GRANT_MODE=signup` (setiap pendaftar baru mendapat 100 USDC Testnet, sekali per akun Google). Status dan langkah yang masih terbuka ada di [docs/usdc-migration/README.md](docs/usdc-migration/README.md) dan [CONTEXT.md](docs/usdc-migration/CONTEXT.md). Mengubah atau mematikannya adalah keputusan Ariq dan Farrel. Rollback dilakukan dengan mengganti env lalu redeploy build terbaru, jangan dengan Instant Rollback Vercel (DESIGN.md §3.7). Arti tiap nilai:
  - `SALAPI_USDC_ROLLOUT` (`web/lib/server/usdcRollout.ts`): `off` default, juga untuk nilai lain, berarti XLM seperti biasa. `preview` memberi USDC hanya ke user id di `SALAPI_USDC_ROLLOUT_OWNERS`; di Production, daftar kosong berarti `off`. `default` memberi USDC ke semua orang dan menjadikan Cause v2 serta vault `legacy-v4` arsip.
  - Grant 100 USDC Testnet (`web/lib/server/usdcGrants.ts`): `USDC_GRANT_MODE=signup` langsung mulai memberi grant ke wallet baru, termasuk lewat Vercel Cron `/api/cron/usdc-grants` setiap 10 menit (`web/vercel.json`; `.github/workflows/usdc-grants.yml` tinggal cadangan manual). Nilai lain berarti `off`, dan deployment Preview atau Development selalu `off`. Setelan lain: `USDC_GRANT_SINCE` (kosong berarti app tidak memberi grant ke wallet mana pun), `USDC_GRANT_DAILY_CAP` (default 200), `USDC_GRANT_TREASURY_MIN_XLM` (50), `USDC_GRANT_EPOCH` (1), dan `USDC_GRANT_REFERRAL_RESERVE` (200). Nilai yang salah format mematikan grant.
  - `REFERRAL_REWARD_TREASURY_SECRET` dan `REFERRAL_REWARD_TREASURY_PUBLIC` (`web/lib/server/usdcTreasury.ts`) adalah treasury yang membayar grant dan referral. Treasury hanya dipakai bila secret cocok dengan public key.
  - Isi env grant dan treasury hanya di environment Production Vercel. Deployment Preview tidak boleh memegangnya.
  - Kontrak USDC sudah di-deploy pada 4 Desember 2026 dan dipin di kode (`CONTRACTS.causeCampaignV3Usdc` dan `CONTRACTS.disasterV4Usdc`), dengan catatan di [docs/operations/deployments.md](docs/operations/deployments.md). `scripts/deploy-disaster-v4-usdc-testnet.sh` dan `scripts/deploy-cause-campaign-v2-usdc-testnet.sh` (dry run kecuali `--execute`) hanya untuk deploy ulang dengan otoritas yang ditentukan Ariq. `web/scripts/verify-usdc-deployments.mts` memverifikasinya.
- **Env sponsor fee jaringan (server-only).** Sejak 8 Desember 2026 sekitar 17:28 WIB, Production memakai `NETWORK_FEE_SPONSOR_MODE=on` dengan batas fee `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS`, sejak 22 Desember 2026 malam `1000000000` (100 XLM per transaksi, karena sewa data Testnet melonjak; sebelumnya 10 lalu 2,5 XLM). Akun sponsor `GB7IAQ…RJDU` membayar fee transaksi pengguna yang disiapkan dan dikonfirmasi (fee-bump) selama di bawah batas fee, 50 transaksi, dan 200 XLM per wallet per 24 jam (dua batas per wallet itu berlaku bersamaan). Pendaftaran baru berhenti saat akun sponsor tinggal 1.000 XLM. Di atas batas itu transaksi ditolak tanpa terkirim dan tidak pernah dibebankan ke XLM pengguna. Langkah trustline di layar referral belum disponsori. Sponsor juga membayar reserve akun wallet baru dan trustline dari Enable USDC manual, jadi wallet baru yang dibuat saat sign-in mulai dengan 0 XLM. Reserve wallet baru sudah terbukti di Production pada 8 Desember 2026: sign-up @sopranos mulai dengan 0 XLM, lalu pendaftaran username dan Send-nya dibayar sponsor. Donasi v3 dari wallet 0 XLM juga sudah terbukti pada 9 Desember 2026 (1 USDC dari @sopranos, fee dibayar sponsor). Enable USDC manual dari wallet 0 XLM belum diverifikasi. Trustline dari grant 100 USDC tetap disponsori treasury, dan akun yang belum ada saat grant berjalan dibuat oleh sponsor seperti saat sign-in, bukan Friendbot. Rincian, bukti, dan pertanyaan yang masih terbuka ada di [docs/usdc-migration/FEE-SPONSORSHIP.md](docs/usdc-migration/FEE-SPONSORSHIP.md). Mengubah atau mematikannya adalah keputusan Ariq, dikoordinasikan dengan Farrel yang meminta fitur ini. Wallet 0 XLM sudah ada sejak 8 Desember 2026, jadi mematikannya membuat wallet itu tidak bisa membayar fee.

## 5. Format laporan ke Ariq

Tiga poin pendek, satu kalimat per poin:

- **Hasil** · Sudah live, masih berjalan, atau tertahan, beserta apa yang dirasakan pengguna. Kalau tertahan, sebut penghalangnya dan apa yang dibutuhkan dari Ariq.
- **Tes** · Cakupan tes dan batas verifikasi yang penting.
- **Bukti** · Link PR dan link Production atau receipt Testnet.

Simpan log, hash, dan rincian teknis di PR. Status yang dipakai: direncanakan, sedang berjalan, selesai, terverifikasi.

## 6. Checklist cepat

- [ ] Reproduksi dan temukan akar masalah. Daftar semua layar dan pemanggil yang terdampak.
- [ ] Baca bagian plan untuk layar/flow ini; tidak ada decision gate yang masih kosong.
- [ ] Branch baru dari `origin/main` terbaru, di worktree sendiri. Tidak ada PR terbuka atau sesi lain yang menyentuh file yang sama (§3.2 Kerja paralel).
- [ ] Implementasi minimal, 4 bahasa diperbarui, tidak ada "QA" yang terlihat.
- [ ] Parity ledger dan screenshot pada ukuran yang sama untuk setiap state yang disentuh.
- [ ] `tsc`, lint, suite terdampak, lalu semua suite CI lulus di lokal. Cek di browser untuk UI.
- [ ] Commit dan PR dengan Tested dan Not checked.
- [ ] CI hijau untuk head yang sama, base masih ujung `main`, tidak ada PR yang bertabrakan.
- [ ] Merge, deploy Production `success`, CI `main` hijau, E2E deployed dicek.
- [ ] Migrasi dan data Production diterapkan dengan urutan yang aman (dan izin Ariq bila mengubah data).
- [ ] Semua layar terdampak dicek di salapi.app.
- [ ] Laporan Hasil, Tes, Bukti.

## 7. Prompt siap kirim ke Claude

> Ikuti alur di `CLAUDE.md` untuk tugas ini, dan baca bagian yang relevan di `docs/product/plan-v42.md` sebelum menyentuh layar atau flow apa pun. Mulai dari `origin/main` terbaru di branch baru. Reproduksi dulu dan cari akar masalahnya, termasuk semua layar yang menampilkan data yang sama. Implementasikan perubahan minimal, jalankan `tsc`, lint, dan suite tes CI yang terdampak, lalu cek di browser. Buka PR dengan catatan Tested dan Not checked. Tunggu CI hijau untuk head yang sama, pastikan base masih ujung `main`, merge, cek deploy Production dan CI `main`, lalu verifikasi di salapi.app. Tanya saya dulu sebelum migrasi yang mengubah data Production, deploy kontrak, atau apa pun yang menyentuh pembayaran. Laporkan dalam format Hasil, Tes, Bukti.
>
> **Tugas kali ini**
> [Bug atau fitur, layar yang terdampak, link atau screenshot, dan batasan seperti "lokal dulu" atau "jangan deploy".]

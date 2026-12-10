# Cluster: cause detail dan donate (signed in)

Status: investigasi baca kode + curl endpoint publik. Tidak ada file di web/ yang diubah. Halaman yang butuh login (donate) tidak diukur: ditandai "unverified".

## Ringkasan

| # | Gejala | Akar masalah | Label |
|---|--------|--------------|-------|
| 1 | Organizer tampil sebagai wallet mentah lalu @handle + foto | `CauseOrganizerRow` mengabaikan `display.organizerUsername` yang sudah ada di server dan memuat ulang lewat fetch client saat mount | [Pasti] |
| 2 | Donate: thumbnail muncul belakangan | `<img>` memakai file asli Supabase (bukan versi optimizer), URL berbeda dari list/detail, jadi tidak pernah cache hit; ditambah skeleton karena render server | [Pasti] untuk URL, unverified untuk durasi |
| 3 | Setelah donasi, 5.88 USDC lama masih tampil | Cause page: pop history memulihkan payload router lama lalu `router.refresh()`. List: katalog di-cache edge (SWR 24 jam) + `unstable_cache` 60 s, tidak pernah di-invalidate | [Pasti] list, [Kemungkinan Besar] cause page |

## 1. Organizer: wallet mentah, lalu @handle + foto

Alur ujung ke ujung:

- Tap kartu di /causes: `Link` di `web/components/screens/PrototypeCausesScreen.tsx:195` (prefetch loading frame saja). Kartu memakai `creatorUsername` dari katalog (`CauseV1CausesScreen.tsx:320`) dan foto dari `usePublicAccountPhotos` (fetch client terpisah, `lib/ui/usePublicAccountPhotos.ts`). Tidak ada data yang diteruskan ke halaman detail.
- `web/app/cause/[id]/page.tsx` menunggu `readCauseV2` lalu `publicCauseV2Display(...)`. Fungsi itu (`lib/server/causeCampaignV2.ts:192-203`) SUDAH membaca `username_of` dan mengembalikan `organizerUsername`. Nilainya dipakai untuk eyebrow "Organized by @..." (`CauseV2DetailScreen.tsx:404`) tetapi TIDAK diberikan ke baris organizer.
- `CauseV2DetailScreen.tsx:485` merender `<CauseOrganizerRow wallet place />`. Komponen itu (`components/ui/CauseOrganizerRow.tsx:30-33`) memanggil `usePublicCauseOrganizer(wallet)` yang `fetch("/api/public/cause-organizers/<wallet>")` di `useEffect` (`lib/ui/usePublicCauseOrganizer.ts:13`), state awal `null`, jadi frame pertama = `GDCBP5…535L` + inisial (`OrganizerRowView` baris 14).
- Pengukuran curl (wallet GDCBP5…535L, cause v3-16): panggilan pertama 2.30 s, berikutnya 0.11 s (cache memori proses 30 s, `lib/server/causeOrganizer.ts` `CACHE_MS`). Rute `app/api/public/cause-organizers/[wallet]/route.ts:27` hanya memberi `Vercel-CDN-Cache-Control` bila `profile` ada, yaitu scope=profile; scope summary tidak pernah di-cache edge. Jadi kunjungan dingin kena ~2 s. Foto lalu satu request lagi (`photoUrl` -> `/api/public/account-photo/...`). Itu cocok dengan "~2 s".
- Halaman cause sendiri (TTFB): 1.2 s tanpa cookie, itu skeleton ~1 s.
- Kenapa tidak reuse list: katalog tidak menyimpan handle ke tempat yang dibaca detail, dan detail tidak menerima apa pun dari list. Render server sudah punya handle, jadi reuse list tidak perlu.

Perbaikan terkecil:

1. `CauseOrganizerRow` menerima prop `handle` (dari `display?.organizerUsername`) dan `photoUrl`. Render `OrganizerRowView` dengan nilai server pada frame pertama, fetch hanya untuk rating.
2. Foto: di `publicCauseV2Display` baca `readPublicAccountPhotos([creator])` (sudah dipakai `causeOrganizer.ts`) bersamaan dengan `usernameRead` (tidak menambah serial latency) dan kembalikan `organizerPhotoUrl`. Ini nyata (URL publik akun itu), bukan placeholder.
3. Rating: ringkasan rating butuh pembacaan verifikasi penuh (2.3 s dingin), jadi jangan di-await di server. Pertahankan sebagai tambahan inline di baris `<small>` yang sudah ada (tinggi baris 40 px tidak berubah). Keputusan owner: tampilkan rating hanya bila sudah ada (bergeser horizontal kecil) atau hilangkan rating dari baris ini sampai dibaca server dengan cache edge.
4. Cache klien per wallet (Map modul, seperti `known` di `usePublicAccountPhotos`) di `usePublicCauseOrganizer`, supaya mount ulang (pop history) tidak mulai dari null.

Source v4.2: `campaign.organizer` (name, place) ada di objek campaign yang dipegang store sinkron (`Causes.tsx:67`), jadi frame pertama sudah lengkap. Padanannya di Next: data organizer ikut payload server.

Tes yang mengunci perilaku sekarang: `web/e2e/cause-organizer-profile.spec.ts` (mock `?scope=profile`), `web/e2e/public-account-photo.spec.ts:118,138` (mock `/api/public/cause-organizers/*` untuk foto dan handle di baris cause), `web/scripts/cause-v2-donor-display.test.mts:208` (mock fetch organizer), `web/scripts/home-campaigns.test.mts:253,260` (kontrak peek). Tes `public-account-photo.spec.ts` mengunci bahwa baris cause menunggu fetch; ubah ekspektasinya bersama perubahan.

Risiko: wallet tanpa username harus tetap menampilkan wallet pendek (itu real, tetap benar). `display` bisa `undefined` bila publikasi tidak terverifikasi (`publicCauseV2Display` return undefined), fallback ke perilaku lama.

## 2. Donate: skeleton lalu form tanpa thumbnail lalu thumbnail

- `web/app/donate/[id]/(amount)/loading.tsx` -> `DonateLoading` (skeleton header + dua kartu). Sementara itu `CauseV2DonationRoute.tsx` (server) berjalan serial: `readAccountWallet` -> `publicCauseV2Detail` (RPC Stellar) -> `publicCauseV2Display` (DB + `username_of`) -> (v2) `getMarketPrices`. Durasi pasti di halaman login: unverified (halaman redirect ke /signin tanpa sesi); skeleton ~1 s konsisten dengan TTFB cause page 1.2 s.
- Thumbnail: `CauseV2DonationScreen.tsx:631` `<img src={cover} width={72} height={72}>` dengan `cover` = URL asli Supabase (`:160`), file penuh ~1500 px, 180 sampai 350 KB, `private, no-cache` (`lib/ui/optimized-media.ts` header). Kartu list memakai `next/image` (URL `/_next/image?...&w=`), detail memakai `MediaImg` (w 384 sampai 1080). URL donate berbeda dari keduanya, dan file asli `no-cache` selalu divalidasi ulang, jadi tidak pernah dari cache. `<img>` tanpa dimensi dari cache ini baru muncul saat bytes selesai: itu "thumbnail menyusul". Hal yang sama di kartu hadiah `:765`.

Perbaikan terkecil:

1. Ganti dua `<img src={cover}>` di `CauseV2DonationScreen.tsx` (631, 765) dengan `MediaImg`/`mediaSources(cover, "72px", { max: 256 })`. URL kecil (~5 KB) di-cache panjang oleh optimizer. Untuk cache hit nyata dari layar sebelumnya, pakai lebar yang sama dengan hero detail (384) di thumbnail; ukuran 128 sampai 256 cukup dan murah.
2. Opsional, hilangkan skeleton: tidak mungkin sepenuhnya tanpa data cause. Opsi aman: cause page menyimpan `{title, cover, handle}` (fakta yang tidak berubah) ke memori modul saat render, dan `DonateLoading` merender kartu cause dari situ. Figur progres (raised) jangan ditampilkan di loading karena bisa berubah. Keputusan owner: apakah frame loading boleh punya kartu cause parsial (bukan "semua lengkap").
3. Percepat server: jalankan `publicCauseV2Display` tanpa menunggu RPC detail tidak bisa (butuh `campaign`), tetapi `readAccountWallet` dan `publicCauseV2Detail` bisa `Promise.all` (saat ini `account` di-await dulu, baris 30-31). Itu menghemat satu round trip (unverified besarnya).

Source v4.2: `DonateAmount31.tsx:67` `<img src={campaign.cover} width=72 height=72>` dari store sinkron (aset bundel), jadi tidak ada fase load.

Tes: `web/scripts/cause-v2-donate.test.mts`, `web/e2e/cause-v2-donate.spec.ts`, `web/e2e/cause-v3-donate.spec.ts` (mengunci form donate), `web/scripts/section-loading.test.mts` (kontrak loading frame). Cek apakah ada asersi `img[src=...]` pada cover donate sebelum mengubah.

Risiko: `next/image` / optimizer hanya menerima origin Supabase (`isOptimizableMedia`); cover lain tetap file asli (fallback `MediaImg`).

## 3. Setelah donasi: 5.88 -> 10.78 di cause page, list tetap 5.88 / 1.89%

Semua cache yang terlibat:

| Lapisan | Lokasi | Umur | Di-invalidate setelah donasi? |
|---------|--------|------|-------------------------------|
| Edge (Vercel CDN) katalog | `lib/server/publicCatalogSnapshot.ts:19` `max-age=60, stale-while-revalidate=86400`, dipakai `causePublicRoutes.ts:31,92` | 60 s segar, lalu basi dilayani seketika sampai 24 jam | Tidak. Terukur: `curl .../cause-campaign-v3/catalog?offset=0&scope=browse` -> `Age: 267`, `X-Vercel-Cache: STALE` |
| `unstable_cache` katalog | `publicCatalogSnapshot.ts:37` `revalidate: 60`, tag `public-cause-catalog` | 60 s, lalu basi dilayani dan di-refresh sesudah respons | Tidak. `git grep revalidateTag\|updateTag\|revalidatePath` di lib/app/components: kosong. Tag didefinisikan, tidak pernah dipakai |
| Cache klien list | `CauseV1CausesScreen.tsx:86,123` `cache: "no-store"` | tidak ada | n/a (tidak menahan data, jadi tidak jadi masalah) |
| Router client cache Next | `useExitFlow.ts`: Done = `history.go(-n)` lalu `router.refresh()` setelah `popstate` | entri yang dipulihkan memakai payload lama | Hanya refresh asinkron |
| Helper just-donated | `lib/cause-v2-just-donated.ts`, dipakai `CauseActivityFeed.tsx:55-68` | 15 menit | Hanya menambah baris Activity, TIDAK menyentuh figur raised/persen |
| Private cache akun | `lib/ui/private-cache.ts` `invalidateMoneyReads` | 1 jam | Hanya key akun (`/api/account/*`, home-wallet). Tidak menyentuh katalog publik |
| Detail cause server | `publicCauseV2Detail` membaca RPC langsung, tanpa cache lintas request (`cache()` hanya per request) | 0 | n/a |
| Ringkasan organizer | `lib/server/causeOrganizer.ts` `CACHE_MS = 30_000` | 30 s | Tidak, tapi tidak memuat total raised |

Penjelasan gejala:

- Cause page: [Kemungkinan Besar] Done memulihkan entri history dengan payload RSC lama (5.88), lalu `router.refresh()` menggantinya, hasilnya lompatan ke 10.78. Organizer kembali ke wallet karena komponen klien mount ulang dan `usePublicCauseOrganizer` mulai dari null (poin 1). Belum direproduksi di browser (butuh login).
- List: [Pasti] dua lapis SWR di atas. Setelah donasi, kunjungan pertama ke /causes menerima salinan basi (bisa berumur menit sampai hari), refresh di latar belakang baru terlihat di kunjungan berikutnya.
- Home pick sudah 3.47%: Home membaca lewat jalur lain (`HomeCausePicks.tsx`); jalur tepatnya tidak ditelusuri (unverified).

Perbaikan terkecil (urutan):

1. Server action konfirmasi donasi (`causeV2ConfirmDonation` di `app/cause-v2-actions`) memanggil `updateTag("public-cause-catalog")` (Next 16, tersedia untuk server action: `node_modules/next/dist/docs/01-app/01-getting-started/09-revalidating.md`) saat hasil `ok`. Ini membuang snapshot `unstable_cache` dan memberi read-your-own-writes untuk instance server. Juga untuk konfirmasi manage/refund yang mengubah total.
2. Edge tetap basi karena `Vercel-CDN-Cache-Control` per URL. Pilihan terkecil: setelah konfirmasi, klien menyimpan flag di sessionStorage (mis. 8 hex pertama tx hash, diisi `rememberCauseV2Donation`), dan `CauseV1CausesScreen` menambahkan `&fresh=<flag>` ke fetch katalog (kunci cache edge baru = miss). Rute harus memvalidasi `fresh` dengan regex ketat `^[a-f0-9]{8}$` dan menaruhnya di allowlist query (saat ini query tak dikenal ditolak), serta tidak memasukkannya ke kunci snapshot. Flag dihapus setelah satu fetch sukses. Alternatif: turunkan SWR edge dari 86400 ke mis. 10 s (mengorbankan kehangatan katalog untuk tamu). Keputusan owner.
3. Cause page: pada Done untuk donate, gunakan `router.replace(dest)` (fetch RSC baru, tampil `loading.tsx` lalu halaman benar) alih-alih pop ke entri cache, bila ada record just-donated yang terkonfirmasi. `useExitFlow` sudah punya jalur `replace()` (`plan.then === "replace"` / `plan.back === 0`). Dengan begitu tidak ada tampilan 5.88 lalu 10.78. Alternatif tanpa ubah history: tahan render figur sampai `router.refresh()` selesai, jadi skeleton, tidak nyata-tapi-basi.
4. Jangan menambahkan nominal donasi ke angka list secara optimistis: total on-chain `netTotal` memotong fee organizer dan Salapi (donasi 5 = bukan +5), jadi angka itu akan tampak nyata tapi salah.

Source v4.2: store lokal diperbarui sinkron saat donasi (`DonateReview31b` -> campaign.raisedCents), jadi semua list langsung konsisten. Padanannya di Next: invalidasi cache server + membaca ulang saat flow selesai.

Tes: `web/scripts/private-cache.test.mts` (invalidasi akun, tidak berubah), `web/scripts/cause-v2-donor-display.test.mts` (just-donated), `web/e2e/back-after-success.spec.ts` (Done/Back setelah Success, wajib lulus bila `useExitFlow` diubah), `web/scripts/read-transport.test.mts` dan `web/scripts/cause-v3-routes.test.mts` (header route katalog dan allowlist query), `web/scripts/cause-v1-catalog.test.mts`. Tes baru yang disarankan: route katalog menolak `fresh` yang tidak sesuai regex dan menerima yang sesuai; konfirmasi donasi memanggil `updateTag`.

## Bagaimana cause page tampil final sekaligus dengan data nyata

- Sudah di server, tinggal dipakai: judul, cover, figur, story (RSC), handle organizer (`display.organizerUsername`), tempat (`display.place`).
- Tambah ke server (paralel dengan `usernameRead`): foto organizer publik.
- Tidak bisa final tanpa biaya: rating organizer (2.3 s dingin). Opsi: ruang disediakan di baris yang sudah ada dan rating ditulis sekali saat tiba, atau ditunda sampai route ringkasan punya cache edge (tambahkan `Vercel-CDN-Cache-Control` untuk scope summary, nilainya tidak sensitif seperti profile) lalu di-await di server dengan batas waktu.
- Activity dan Reviews sudah streaming dengan shimmer di tempatnya (`page.tsx` "streams in after the page"): tidak menggeser layout atas.
- Loading frame (`CauseDetailLoading`) tetap satu-satunya fase sebelum paint penuh; dengan perubahan di atas, tidak ada fase kedua untuk organizer.

## Keputusan owner

1. Rating organizer di cause page: boleh muncul belakangan (geser horizontal kecil) atau ditunda/dihilangkan di first paint?
2. Edge katalog: pakai `fresh` param setelah donasi (kehangatan dipertahankan) atau turunkan SWR edge?
3. Donate loading: boleh menampilkan judul + cover + handle dari halaman sebelumnya (tanpa figur progres)?

## Belum diverifikasi

- Durasi skeleton donate dan urutan paint di Android Chrome (butuh login; tidak boleh login di sini).
- Perilaku router cache pada Done di build produksi (hanya dibaca dari `useExitFlow`).
- Jalur data Home pick.

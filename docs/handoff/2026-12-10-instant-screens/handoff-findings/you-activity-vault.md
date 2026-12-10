# Temuan: You, Activity, Disaster Vault (signed in), 10 Des 2026

Basis: `origin/main` f9530c5, branch `perf/instant-screens`. Tidak ada file di `web/` yang diubah. Semua path relatif ke `web/`.
Label: [Pasti] = alur dibaca dari ujung ke ujung. [Kemungkinan Besar] = inferensi dari kode. "unverified" = tidak bisa dicek tanpa login/perangkat.

Ukuran publik (curl, tanpa cookie, 10 Des 2026): RSC `/activity`, `/you`, `/vault` TTFB 0,14 s sampai 0,25 s. `GET /api/public/disaster-vault/events?vault=legacy-v4` 3,03 s dingin lalu 0,10 s hangat (edge `max-age=10, swr=20`). `GET /api/public/disaster-vault` 0,72 s dingin lalu 0,12 s. Server Action `disasterV4State` tidak bisa diukur tanpa login (unverified).

Source v4.2 (`sawargy/salapi-app@ffc854b`): `You57.tsx`, `Activity55.tsx`, `Vault44.tsx` tidak punya state loading sama sekali. Semua data datang dari store sinkron, jadi layar selalu lengkap pada frame pertama. Baris Activity membuka `/activity/<id>` lewat `navigate(...)` dari objek `activity` yang sudah dipegang daftar (`Activity55.tsx:103`). Vault kosong hanya digambar bila `vaultCents === 0` (`Vault44.tsx:142`), yaitu keadaan nyata, bukan keadaan menunggu.

---

## 1. You: kartu "Loading your profile", header berubah tinggi, kembali setelah kontribusi Vault

### Akar masalah

**1a. Frame pertama selalu loading, kopian tersimpan baru dipakai setelah efek berjalan.** [Pasti]
- `components/screens/SettingsScreen.tsx:98-99` menginisialisasi `nameStatus = "loading"`, `name = null`, `addr = ""`, `supaEmail = null`, `authChecked = false`.
- Kopian tersimpan (`PRIVATE_KEYS.you`) baru dibaca di dalam `useEffect` lewat `privateCacheOwner().then(...)` (baris 135-142). `privateCacheOwner` async (`lib/ui/private-read.ts:26-31`, menunggu `sessionOwnerId()`), jadi minimal satu frame di-commit dengan `profileStatus === "loading"` (baris 281-282) sebelum nilai tersimpan masuk. Pada rekaman 1 fps ini terlihat sebagai kartu "Loading your profile" lalu avatar + @kingponzi69 + wallet. "Instan di kunjungan kedua" hanya berarti frame loading-nya sangat singkat.
- Beda dengan `useOwnedAccountRead` (`lib/ui/useOwnedAccountRead.ts:26-28`) yang memakai `useState(() => knownOwner() ? placeholder(...) : loading)`: ia membaca kopian secara sinkron di render pertama. You tidak memakai pola itu.

**1b. Transaksi uang menghapus kopian You, padahal isinya bukan uang.** [Pasti]
- `lib/ui/private-cache.ts:41-44`: `isMoneyKey` memasukkan `PRIVATE_KEYS.you`. `invalidateMoneyReads()` (private-cache.ts ~220) menjatuhkan semua key uang. `useUnresolvedSubmission.ts:49` memanggilnya di `finally` setiap `run()`, termasuk kontribusi Vault (`DisasterControls`/`TransparencyScreen` memakai `useUnresolvedSubmission("disaster:v4")`).
- Isi `YouKept` (SettingsScreen.tsx:~80-82) hanya `handle`, `address`, `email`, dan `counts` (jumlah cause dan saved). Tidak ada saldo atau gerakan uang. Kontribusi Vault tidak mengubah satu pun dari itu.
- Akibatnya setelah kontribusi, kunjungan berikutnya tidak punya kopian dan harus menunggu `youOverview()` (Server Action, antre di belakang Server Action lain; `app/you-read-actions.ts:44-52` menjalankan `settingsHandle`, `walletState`, dan tiga bacaan histori cause) plus `supabase.auth.getUser()` (SettingsScreen.tsx:~190-210). Selama itu kartu "Loading your profile" tampil lagi. #299 memang menutup profil via `PRIVATE_KEYS.you`, tetapi key itu dibuang oleh aturan "money key".

**1c. Geometri loading tidak sama dengan loaded.** [Pasti]
- Loading (SettingsScreen.tsx:313-325, 328-331): avatar placeholder bulat 44 px (`.profileAvatarPlaceholder`), satu baris nama 24 px berisi teks "Loading your profile", dan **tidak ada baris wallet** (`profileStatus !== "ready" ? null`). Loaded menambah tombol wallet `.walletCopy` (`margin-top: 2px`, tinggi 20 px, `SettingsRevamp.module.css:21`). Kartu `.profile` jadi sekitar 22 px lebih tinggi, jadi seluruh daftar di bawahnya turun.
- Baris Username: loading tanpa `trailing` dan `onClick`, loaded memberi `@name` (baris 335-340). Baris "Your causes" dan "Saved causes" tanpa angka sampai `count()` terisi.
- Angka `counts` bergantung pada pembacaan foto: `useAccountCounts(photo.profile?.ownerId ?? null, ownedCounts)` (`useAccountCounts.ts:9-12`) mengembalikan `null` sampai `GET /api/account/photo` selesai. Jadi angka dan avatar foto muncul bertahap, terlambat dari handle/wallet. Foto hanya disimpan di memori (`useAccountPhoto.ts` `writeCached(..., { persist: false })`), jadi hilang pada setiap muat ulang, dan state awalnya `loading` (baris 17).

### Perbaikan terkecil

1. **Hapus You dari money key** (`private-cache.ts:41-44`, buang `|| key === PRIVATE_KEYS.you`). Jatuhkan secara spesifik hanya pada penulisan yang mengubah isinya: `completeUsername` (`components/UsernameOnboarding.tsx:191`) dan pembuatan/pengelolaan cause (`CauseV1/V2ManageScreen`) lewat `invalidateCached(k => k === PRIVATE_KEYS.you)` (sudah di-export, private-cache.ts ~212). Perbarui `scripts/instant-taps-stubs.mts:12` bila perlu. Ukuran: S.
2. **Baca kopian secara sinkron di render pertama.** Di SettingsScreen, ganti `useState` awal untuk `name/nameStatus/addr/supaEmail/authChecked/ownedCounts` dengan inisialisasi malas dari `readCached(knownOwner(), PRIVATE_KEYS.you)` (validasi `ownerId === knownOwner()`), persis pola `useOwnedAccountRead`. Aman terhadap hydration: pada muat penuh `knownOwner()` masih `null` sehingga SSR dan render klien pertama sama. Efek yang ada tetap berjalan sebagai revalidate. Ukuran: S.
3. **Satu geometri untuk loading dan loaded.** Saat `loading` render baris wallet placeholder dengan tinggi sama (`.profileSub`/`walletCopy` 20 px + margin 2 px) dan avatar tetap 44 px. Lebih baik ganti teks "Loading your profile" dengan `SkeletonLine` selebar kira-kira `@handle`, tetap `aria-busy` dan teks `sr-only` (teks `profileLoading` dikunci tes). Beri `trailing` placeholder ber-lebar tetap di baris Username dan dua baris cause agar tinggi baris tidak berubah. Ukuran: S.
4. **Hilangkan penundaan foto dan angka.** Pakai `ownedCounts.ownerId === owner` sebagai verifikasi alternatif untuk `useAccountCounts` bila kopian tersimpan ada (ownernya sudah terverifikasi `readCached`), dan inisialisasi `useAccountPhoto` dari `readCached(knownOwner(), PRIVATE_KEYS.photo)` secara sinkron. Foto lintas muat ulang butuh keputusan pemilik (lihat bawah). Ukuran: M.

### Source v4.2
`You57.tsx` tidak punya loading. Header kartu, nama, wallet, dan baris selalu lengkap. Target kita: nilai kopian atau, tanpa kopian, geometri identik.

### Tes yang mengunci perilaku sekarang
- `scripts/settings-profile-loading.test.mts:241,265` (state `data-profile-state="loading"` dan teks `profileLoading` di empat bahasa). Perlu diperbarui bila teks diganti skeleton.
- `e2e/settings-loading.spec.ts:18-28` (loading netral, tanpa "Salapi user", tanpa tombol Claim).
- `scripts/private-cache.test.mts:186-317` (key `you-overview` jatuh/dipertahankan). Tambah kasus baru: setelah `invalidateMoneyReads`, `you-overview` tetap terbaca; setelah `invalidateCached` khusus, hilang.
- `scripts/revamp-account-i18n.test.mts:169`, `scripts/settings-handle.test.mts`, `scripts/settings-signout.test.mts`.

### Risiko
- Handle/jumlah cause bisa berbeda dari kenyataan sampai revalidate selesai. Handle hanya berubah lewat `completeUsername`; jumlah cause lewat create/manage; keduanya bisa dijatuhkan targeted. Jumlah "Saved causes" berubah lewat tombol simpan (`app/cause-saved-actions`); pemanggil perlu menjatuhkan key You juga (belum diperiksa pemanggilnya, unverified).
- Menyimpan foto ke localStorage: `persist: false` dipilih sengaja di `useAccountPhoto.ts`. Mengubahnya menyentuh privasi.
- Sign-out sudah memanggil `clearPrivateCache` (SettingsScreen.tsx:~255), jadi kopian tidak bocor antar akun.

### Keputusan pemilik
Apakah foto profil boleh disimpan di perangkat sampai 1 jam (seperti kopian You) supaya avatar ada pada frame pertama setelah muat ulang? Tanpa itu avatar foto tetap muncul sesudah first paint pada muat penuh (bukan pada navigasi lunak).

---

## 2. Activity: satu frame kosong dari tab bar; ketuk baris: kosong, skeleton, baru kuitansi

### Akar masalah

**2a. Daftar tidak bisa muncul pada frame pertama.** [Pasti untuk kodenya; frame kosong persisnya unverified]
- `components/screens/ActivityScreen.tsx:176` `owner` mulai `undefined`, jadi `loading = owner === undefined || ...` (baris 358) benar pada render pertama. Yang ditampilkan: kartu "Checking your account…" dengan orbit sparkle (baris 419-424), bukan daftar. Owner baru diketahui setelah `supabase.auth.getUser()` (baris ~292) atau `onAuthStateChange`, lalu `refresh()` (baris 193) baru membaca `readCached` dan menampilkan daftar. Padahal `knownOwner()` (`private-cache.ts:203`) sudah terisi setelah Home memanaskan cache (`warmPrivateReads` di `private-read.ts:56-70`) dan kopian Activity ada. Jadi pada navigasi lunak semua data nyata tersedia secara sinkron tetapi tidak dipakai di render pertama.
- Frame "kosong" yang dilihat pemilik adalah gabungan fade tab (`RouteMotion.tsx:38`, kelas `sl-state-enter`, tab hanya fade, mulai dari transparan) dan kartu "Checking…". Tidak bisa dipastikan mana yang tertangkap rekaman 1 fps (unverified).
- `/activity` tidak punya `loading.tsx` (hanya `app/activity/[id]/loading.tsx`). Root layout dinamis, jadi Next 16 tidak memprefetch rute ini (catatan PR #311) dan layar lama bertahan selama satu round trip RSC (kira-kira 0,15 s sampai 0,25 s untuk tamu, lebih lama untuk akun masuk, unverified) sebelum halaman baru dirender.

**2b. Ketuk baris: kosong lalu skeleton lalu kuitansi.** [Pasti]
- `ActivityScreen.tsx:583` baris adalah `<Link href={detailHref} prefetch={false}>`. Tanpa prefetch, frame `loading.tsx` baru tiba setelah respons pertama dimulai, jadi ada jeda dengan layar lama (terlihat "kosong"). Lalu `ActivityReceiptLoading` (skeleton) tampil sampai `app/activity/[id]/page.tsx:20` `await currentWalletActivity(null, detail)` selesai. Itu bacaan terpisah tanpa cache (`lib/server/walletActivity.ts:172` hanya menyimpan pendek bila `!detail`; jalur detail memanggil `readWalletActivityDetail` ke Horizon lalu `ownedActivity` lengkap: identitas, judul, nilai saat transaksi, grant, tip). `TransferActivityDetail` (`"use client"`) menerima `receipt: WalletActivityItem`, `address`, `identities`, dan item daftar adalah tipe yang sama dari pipeline `ownedActivity` yang sama.
- Perbedaan yang mungkin: baris daftar dan detail dibangun dari `normalizeWalletActivity` yang sama, tetapi detail hanya menjalankan lookup untuk satu item. Apakah field fee-bump (`FEE_BUMP_DEADLINE_MS`, walletActivity.ts:25) selalu ada di baris daftar belum dibandingkan (unverified).

### Perbaikan terkecil

1. **Owner dan daftar sinkron di render pertama.** Inisialisasi `owner` dari `knownOwner()` dan `history` dari `readCached(knownOwner(), PRIVATE_KEYS.activity)` (divalidasi `ok` dan `ownerId`), lalu biarkan `getUser`/`refresh` mengonfirmasi. Sama dengan perbaikan You #2. `loading` jadi `false` pada frame pertama bila kopian ada. Kopian sudah dijaga: `readCached` mengembalikan `null` untuk owner berbeda, terlalu tua, atau setelah drop. Ukuran: S.
2. **Tanpa kopian, bentuk skeleton daftar sama dengan daftar** (reserved space dengan tinggi baris kartu) menggantikan kartu "Checking…", sehingga tidak ada loncatan tinggi. Ukuran: S.
3. **Tambah `app/activity/loading.tsx`** (frame judul + filter + skeleton daftar) mengikuti pola `app/notifications/loading.tsx` supaya tab bar langsung menampilkan frame dari prefetch, bukan menahan layar lama. Ukuran: S.
4. **Kuitansi dilukis dari baris yang sudah dipegang.** Sebelum navigasi, simpan item yang diketuk beserta `address` dan `identities` ke penyimpanan memori/sessionStorage ber-owner (key per `receipt.id`, atau pakai `readCached(activity)` yang sudah ada karena item ada di sana). Buat `app/activity/[id]/page.tsx` tetap server component untuk 404/redirect, tetapi `loading.tsx` (client) membaca `readCached(owner, activity)`, mencari item dengan `${hash}.${id}` yang cocok dengan `useParams`, dan merender `TransferActivityDetail` langsung dari data itu. Saat server selesai, halaman asli menggantikan dengan data yang identik. Bila item tidak ada di kopian (tautan langsung, notifikasi), pakai skeleton seperti sekarang. Ukuran: M.
5. Untuk menghilangkan jeda tanpa prefetch: ganti `prefetch={false}` dengan navigasi `router.push` dari klik (frame `loading.tsx` tetap datang dari respons), atau prefetch baris yang terlihat. #311 sengaja mempertahankan `prefetch={false}` (anggaran request daftar panjang), jadi lebih aman cukup #4 karena frame loading sudah mengandung data nyata. Ukuran: S.

### Source v4.2
`Activity55.tsx:103`: `onOpen={() => navigate('/activity/${a.id}')}` dengan `ActivityCard` yang memegang `activity` penuh. Kuitansi dirender dari objek yang sama, tanpa loading.

### Tes yang mengunci perilaku sekarang
- `scripts/activity-receipt-page.test.mts`, `scripts/wallet-activity-ui.test.mts`, `scripts/wallet-activity-live.test.mts`, `scripts/section-loading.test.mts` (boundary ada, tidak ada boundary folder-wide), `scripts/navigation-performance.test.mts`, `scripts/private-cache.test.mts`.
- `e2e/section-loading.spec.ts`, `e2e/navigation.spec.ts`, `e2e/transfer-motion.spec.ts`.
- Tes baru yang disarankan: render pertama `ActivityScreen` dengan `knownOwner()` dan kopian terisi harus memuat baris tanpa kartu "Checking…" (`data-personal-history-state="ready"`).

### Risiko
- Hydration: pada muat penuh `knownOwner()` null, jadi tidak ada mismatch. Pada navigasi lunak tidak ada hydration.
- Kuitansi dari baris bisa memakai label/nilai yang berbeda tipis dari bacaan detail (lihat fee-bump). Halaman server tetap menggantikan; bila ada perbedaan terlihat, angka bergerak setelah first paint. Perlu dibandingkan satu per satu sebelum dirilis.
- Item di kopian bisa sampai 1 jam. Kuitansi gerakan yang sudah dikonfirmasi tidak berubah (transaksi Stellar immutable), tetapi nama identitas/foto bisa.

### Keputusan pemilik
Tidak ada yang blokir. Opsional: apakah kuitansi boleh sedikit berbeda dari versi server (misalnya tanpa fee-bump) selama beberapa ratus ms bila itu menyelamatkan satu skeleton.

---

## 3. Disaster Vault: piggy kosong + "Reading…", lalu terisi; setelah Contribute + Done kembali kosong; tab Activity skeleton

### Akar masalah

**3a. Pool dan feed hanya hidup di `useState` komponen, jadi hilang setiap kali layar dibuat ulang.** [Pasti]
- `components/screens/TransparencyScreen.tsx:186` `const [pool, setPool] = useState<Pool | null>(null)`; diisi `disasterV4State(vaultKey)` (Server Action, baris 213-216) setelah mount (`useEffect` baris 219-222, `setTimeout 0`).
- Feed: `components/DisasterControls.tsx:117` `useState<EventFeed | null>(null)`, diisi `readVaultEvents` (GET) di `refresh` (baris 145-165).
- `/vault/contribute` adalah rute terpisah (`app/vault/contribute/page.tsx`) dengan instans `TransparencyScreen` sendiri. Done memanggil `exitFlow(FLOW_EXITS.vault(...), { refresh: true })` (TransparencyScreen.tsx:~363), yang kembali ke `/vault` dan membuat ulang layar, jadi `pool` mulai dari `null` lagi walau kontribusi barusan sudah membaca pool segar (baris ~341 `await refresh()`).

**3b. State loading menggambar piggy KOSONG, yang secara visual berarti saldo nol.** [Pasti]
- `DisasterControls.tsx:226-262` (`(!pool || !pool.ok) && tab === "activity"`): selalu memakai `/illustrations/disaster-vault-empty.webp` + glass shimmer + twinkles dan teks "Reading the configured v4 Testnet pool…" (baris 245). Setelah pool tiba (baris 294, 562) poster berganti ke `disaster-vault-funded.webp`, uang kertas melayang (`VAULT_NOTES`), dan angka muncul. Itu perubahan bertahap: dua gambar berbeda, bukan sekadar angka.
- Di tab Vault, angka dalam kartu "How the vault pays out" memakai skeleton `unavailableValue` (baris 528), yang secara geometri aman.
- Tombol Contribute `disabled={!pool?.ok}` selama loading (baris 249-251), lalu aktif.

**3c. Tab Activity: skeleton baris sampai feed tiba.** [Pasti]
- `DisasterControls.tsx:602`: `!feed ? <SkeletonRows rows={3}/>`. Feed adalah GET publik; bacaan dingin ukuran 3,03 s (curl 10 Des), hangat 0,10 s. Edge menyimpan 10 s (`app/api/public/disaster-vault/events/route.ts`), jadi kunjungan beruntun cepat, tetapi tanpa kopian di klien tetap ada frame skeleton.

**3d. Pool butuh Server Action, antre.** [Kemungkinan Besar]
- `disasterV4State` (`app/disaster-v4-actions.ts:48-64`) adalah Server Action, yang berjalan satu per satu di klien. Ia membaca kontrak (`status`) dan viewer (`currentWalletPublicKey`). Sebagian besar isinya publik (`balance`, `cap`, `config`), hanya `viewer` yang per akun. Sudah ada GET publik hangat untuk saldo (`/api/public/disaster-vault`, 0,12 s) tetapi hanya untuk vault aktif dan hanya `balance`+`asset`, bukan pool penuh.

### Perbaikan terkecil

1. **Jangan gambar piggy kosong saat menunggu.** Saat `pool === null` render adegan dengan ruang yang sama (rasio 3:2, `.vaultScene`) berisi blok `sl-skel` atau poster netral tanpa banknote/shimmer, dan angka sebagai `SkeletonLine` dengan lebar tetap (bukan kalimat "Reading…"; `role="status"` + teks `sr-only` tetap). Poster kosong hanya untuk `balance === "0"` yang terverifikasi. Ukuran: S.
2. **Simpan pool terakhir yang nyata per vault.** Gunakan `lib/ui/private-cache.ts` dengan key baru, mis. `` `vault-pool:${vaultKey}` ``, ber-owner (pool membawa `viewer`, alamat wallet), `persist: true`. Pada `TransparencyScreen` inisialisasi `pool` dari `readCached(knownOwner(), key)` yang divalidasi (`ok`, `vaultKey` cocok, `ownerId`), tanpa mengubah `refresh` yang tetap membaca ulang. Tulis dengan `writeCached(..., { since: mulaiBaca })` setelah setiap bacaan `ok`. Ukuran: S sampai M.
3. **Setelah kontribusi, simpan pool yang dibaca sesudah penulisan.** `useUnresolvedSubmission.ts:49` menjatuhkan key uang di `finally`. TransparencyScreen lalu `await refresh()` (baris ~341) yang adalah bacaan nyata setelah penulisan. Jadikan key pool bukan money key (atau tulis ulang lewat `writeCached` dengan `since` setelah drop; `writeCached` menolak bacaan yang mulai sebelum drop sehingga aman). Dengan begitu Done membuka `/vault` yang langsung menampilkan $22,52, bukan $12,52 lama dan bukan "Reading…". Syarat: bacaan `status` kontrak sesudah konfirmasi sudah mencerminkan kontribusi (unverified; periksa dengan satu kontribusi Testnet). Bila tidak, jatuhkan saja key-nya (perilaku sekarang) dan tampilkan skeleton ber-geometri sama dari #1. Ukuran: S.
4. **Simpan feed terakhir.** Cache modul + sessionStorage per `vaultKey` (data publik, sama untuk semua orang, tanpa owner) di `readVaultEvents`; `useState(() => kept ?? null)`. Setelah kontribusi, GET bisa mengembalikan salinan edge 10 s lama sehingga baris baru muncul setelah first paint. Atasi dengan satu bacaan ulang tertunda atau tampilkan feed tersimpan tanpa baris baru lalu sisipkan (keputusan pemilik di bawah). Ukuran: S.
5. (Opsional, M) GET publik untuk pool penuh dengan `?vault=` seperti route events dengan cache edge, dan `viewer` dari sesi yang sudah ada, supaya bacaan pool tidak antre di Server Action. Mengubah route `app/api/public/disaster-vault/route.ts` yang kini menolak query apa pun (`size > 0` menghasilkan 400).

### Source v4.2
`Vault44.tsx:142,184,194-201`: kondisi kosong adalah keadaan data (`vaultCents === 0`) dengan teks dan CTA sendiri ("Unfortunately, the vault is empty right now."), bukan keadaan menunggu. Poster dipilih dari `vaultFunded`/`vaultEmpty` (baris 7-8) berdasarkan data yang sudah ada saat render.

### Tes yang mengunci perilaku sekarang
- `scripts/vault-read-performance.test.mts`, `scripts/vault-activity-amounts.test.mts`, `scripts/disaster-v4-activity.test.mts`, `scripts/usdc-vault.test.mts`, `scripts/vault-no-xlm.test.mts`, `scripts/section-loading.test.mts` (boundary `vault/(home)/loading.tsx`), `scripts/private-cache.test.mts`.
- `e2e/disaster.spec.ts`, `e2e/section-loading.spec.ts`.
- Tambah: render pertama dengan pool tersimpan tidak memuat teks "Reading the configured v4 Testnet pool…" dan tidak memuat gambar `disaster-vault-empty` kecuali `balance === "0"`.

### Risiko
- Menampilkan saldo tersimpan yang basi dari pool bersama (orang lain juga berkontribusi). Dibatasi 1 jam oleh `PRIVATE_CACHE_MAX_AGE_MS`, dan selalu diganti bacaan baru. Angka bisa berubah setelah first paint bila pool berubah di antara dua kunjungan (itu perubahan data nyata).
- Rollout USDC: kopian harus per `vaultKey` (`legacy-v4` XLM, `usdc-v4`), dan `asset`-nya divalidasi agar XLM tidak pernah diformat sebagai USDC (aturan "dollars only", `usdc-vault.test.mts`).
- Guardian: `pool.viewer` menentukan kontrol penandatangan. Kopian lama hanya boleh dipakai untuk tampilan; tombol aksi guardian tetap menunggu bacaan segar (`disabled` sampai bacaan `ok` baru). Pertahankan itu.

### Keputusan pemilik
Setelah Contribute + Done, mana yang dipilih: (a) saldo terbaru hasil bacaan setelah penulisan langsung tampil (perlu verifikasi satu kontribusi Testnet), atau (b) skeleton ber-geometri sama sampai bacaan segar tiba, tanpa angka lama? Rekomendasi: (a) dengan fallback (b) bila bacaan setelah konfirmasi ternyata belum mencerminkan kontribusi.

---

## Ringkasan prioritas

1. Pola inisialisasi sinkron dari kopian tersimpan (You, Activity, Vault) menutup tiga keluhan sekaligus: `useState(() => readCached(knownOwner(), key))`.
2. Keluarkan `you-overview` dari money key.
3. Jangan pernah gambar keadaan kosong sebagai placeholder loading (piggy kosong, kartu "Loading your profile", kartu "Checking…"). Pakai ruang cadangan ber-geometri identik.
4. Kuitansi dari baris yang dipegang daftar (Activity) memerlukan keputusan kecil soal parity data dengan bacaan detail.

Status: temuan terdokumentasi, belum ada perubahan kode, belum diuji di perangkat. Semua pernyataan tentang tampilan di Android/rekaman 1 fps adalah inferensi dari kode (Kemungkinan Besar).

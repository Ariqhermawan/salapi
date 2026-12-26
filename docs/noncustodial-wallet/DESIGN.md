# Wallet non-custodial dengan Turnkey, alamat G tetap

*Desain, 16 Desember 2026 (WIB). Status per 24 Desember 2026: Turnkey disetujui Ariq untuk akun tertentu dulu; yang sudah dan belum dibangun ada di [bagian akhir](#status-implementasi-24-desember-2026-allowlist-saja). Isi di bawah adalah usulan awal. Label: [Pasti] = bukti langsung (kode `origin/main` di `d65596df`, dokumen resmi, atau tes), [Kemungkinan Besar] = inferensi, [Menebak] = bukti lemah, "belum terverifikasi" = belum dicek sama sekali.*

Bacaan latar: `SALAPI-NONCUSTODIAL-WALLET-2026-12-15.md` dan `reports/Wallet Stellar alamat G non custodial.md` (lokal milik Ariq, tidak di repo), serta [FEE-SPONSORSHIP.md](../usdc-migration/FEE-SPONSORSHIP.md).

## 0. Ringkasan

- **Tujuan:** Salapi tidak lagi bisa memindahkan dana pengguna, supaya centang Play "I confirm that my app is a non-custodial software wallet" jujur. Alamat tetap G, karena Binance menolak alamat C.
- **Model:** setiap pengguna punya sub-organization Turnkey sendiri. Satu-satunya root-nya adalah pengguna dengan passkey. Salapi (parent org) hanya bisa membaca.
- **Alur tanda tangan:** server tetap membangun transaksi tanpa tanda tangan (Prepare, seperti sekarang). Pengguna menandatangani hash-nya lewat Turnkey di origin tanda tangan yang terpisah. Server memeriksa tanda tangan itu, membungkusnya dengan fee-bump sponsor yang sudah ada, lalu mengirim. Aturan sponsor (batas fee, 50 transaksi per hari, saldo minimum) tidak berubah.
- **Yang berubah di kode:** sekitar 60 titik yang sekarang memakai kunci pengguna di server (§3.6). Jalur Prepare → Confirm (Send, tip, donasi, Vault, withdraw) hanya perlu mengganti "server menandatangani" dengan "server memeriksa tanda tangan pengguna". Jalur yang langsung menandatangani tanpa review (`invokeAs`), dan jalur server yang menandatangani tanpa pengguna (grant 100 USDC, pembuatan akun saat sign-in, sapu saldo saat hapus akun), perlu dirancang ulang.
- **Pengguna lama:** alamat G yang sama diberi signer Turnkey, lalu bobot kunci server dibuat 0. Ini bisa dicek siapa saja di chain.
- **Biaya Turnkey** (halaman harga, dibaca 16 Des 2026): sekitar $97,50 per bulan untuk 1.000 tanda tangan dan $599 per bulan untuk 10.000 tanda tangan. **Batas wallet** paket Pay as You Go 1.000 dan Pro 2.000, di atas itu harus Enterprise (§8).
- **Spike:** PR draf terpisah menyiapkan kode server dan halaman uji lokal. Bukti hash Testnet dengan Turnkey **masih terblokir** sampai Ariq membuat akun Turnkey (§10).
- **Di luar cakupan:** attestor payout Cause dan guardian Disaster Vault masih kendali Salapi. Ini urusan desain kontrak dan pengacara, bukan centang Play.

## 1. Kondisi sekarang [Pasti]

- `web/lib/server/userWallet.ts`: setiap pengguna yang login punya baris `wallets` (`public_key`, `secret_cipher`). Kunci ed25519 dibuat server (`Keypair.random()`), dienkripsi AES-GCM (`walletCrypto.ts`), dan didekripsi setiap kali server perlu menandatangani.
- `web/lib/server/stellar.ts`: sembilan fungsi menerima secret pengguna: `preparedContractCallHashAs`, `preparedContractCallsHashAs`, `submitPreparedContractCallAs`, `submitPreparedContractCallsAs`, `submitPreparedUsdcPaymentAs`, `setupUsdcTrustlineAs`, `sweepUsdcToTreasuryAs`, `invokeAs` (ditambah pembungkus `invokeSponsored`), dan `createSponsoredAccountAs`. Totalnya 16 baris `.sign(` di berkas itu, termasuk tanda tangan sponsor dan signer demo.
- Sponsor fee (`NETWORK_FEE_SPONSOR_MODE=on`, PR #240): pengguna menandatangani transaksi dalam, lalu `submitUserSigned` membungkusnya dengan fee-bump, mencatatnya di `network_fee_sponsorships` di bawah batas harian, ditandatangani sponsor, lalu dikirim. Pembuatan akun dan trustline Enable USDC memakai sponsored reserves (CAP-33).
- `web/app/actions.ts` punya 7 panggilan `getSigner(` (baris 126, 152, 180, 198, 219, 667, 716). Tiga di antaranya hanya membaca `publicKey`, tetapi `getSigner` tetap membuat dan mendanai wallet baru bila belum ada.

## 2. Model kunci

### 2.1 Bentuk per pengguna

| Bagian | Isi | Dasar |
|---|---|---|
| Sub-organization | Satu per pengguna, dibuat oleh Auth Proxy Turnkey saat pengguna mendaftar dengan passkey | [Pasti] contoh resmi `with-stellar` dan [Auth Proxy](https://docs.turnkey.com/reference/auth-proxy) |
| Root user | Hanya pengguna itu. Root quorum threshold 1 | [Kemungkinan Besar] Turnkey menyebut pengguna "usually the only root user of their sub-organization, with a threshold of one" ([securing](https://docs.turnkey.com/security/securing-your-integration)). Spike membaca nilainya langsung |
| Authenticator | Passkey saja. Email OTP dimatikan saat sub-org dibuat (`disableOtpEmailAuth: true`) | [Pasti] opsi ada di [email auth](https://docs.turnkey.com/authentication/email). Pemulihan di §5 |
| Kunci wallet | HD wallet, `ADDRESS_FORMAT_XLM`, `CURVE_ED25519`, path `m/44'/148'/0'/0'/0`, alamat G | [Pasti] contoh resmi |
| API key Salapi di sub-org | **Tidak ada** | Syarat desain |
| Parent org (Salapi) | Hanya baca. Tidak bisa menghapus sub-org tanpa partisipasi sub-org | [Pasti] "read-only visibility into all of its sub-organizations" dan "A parent org cannot delete a sub-organization without its participation" ([sub-organizations](https://docs.turnkey.com/concepts/sub-organizations)) |
| Akun di chain (pengguna baru) | Master key = kunci Turnkey, bobot 1, threshold bawaan. Tidak ada signer lain | Syarat desain |

### 2.2 Konfigurasi yang ditolak

- **2-of-2 dengan API key Salapi:** Turnkey masih menyebutnya non-custodial, tetapi Salapi ikut memegang separuh kendali. Regulator dan Play bisa menilai Salapi ikut mengendalikan [Kemungkinan Besar].
- **API key Salapi sebagai root:** custodial.
- **Delegated access user atau session signer milik backend:** Turnkey sendiri menyebutnya risiko pemulihan bila backend bisa menambah kredensial ke sub-org pengguna ([securing](https://docs.turnkey.com/security/securing-your-integration)).
- **Kunci pemulihan yang dipegang Salapi** (termasuk menjalankan dua server SEP-30 sendiri): Salapi kembali punya kendali.

### 2.3 Yang perlu dibuktikan, bukan diasumsikan

Dokumen Turnkey tidak menulis secara eksplisit bahwa parent org **tidak bisa** menandatangani untuk sub-org. Yang tertulis hanya akses baca. Karena itu spike menyertakan dua cek:
1. Halaman spike membaca konfigurasi sub-org (`getOrganizationConfigs`, `getUsers`, `getApiKeys`) dan menampilkan root quorum, daftar root user, authenticator, dan API key. Yang diharapkan: satu root user, threshold 1, satu passkey, dan hanya API key sesi milik pengguna yang berumur pendek.
2. Ariq mencoba `signRawPayload` ke wallet sub-org dengan API key parent org dari dashboard. Hasil yang diharapkan: ditolak. Cek ini belum dikerjakan dan butuh akun Turnkey.

## 3. Alur tanda tangan

### 3.1 Prinsip

1. **Prepare (tidak berubah):** server membangun transaksi Testnet tanpa tanda tangan dengan sumber = alamat G pengguna, lalu menyimpannya di `confirmation_intents` (pola Prepare → Confirm → Reconcile di plan).
2. **Review dan tanda tangan (baru, di origin tanda tangan, §6):** origin tanda tangan mengambil XDR intent, **men-decode sendiri** operasinya (tujuan, jumlah, aset, kontrak, method), mencocokkannya dengan ringkasan yang direview pengguna, lalu menghitung hash dengan network passphrase yang dipasang di kode (Testnet sekarang). Setelah pengguna menyetujui, Turnkey menandatangani hash itu: `httpClient.signRawPayload({ signWith: G, payload: hashHex, encoding: "PAYLOAD_ENCODING_HEXADECIMAL", hashFunction: "HASH_FUNCTION_NOT_APPLICABLE" }, StamperType.Passkey)`. Hasilnya `r || s` menjadi tanda tangan ed25519 64 byte [Pasti, contoh resmi dan tipe `@turnkey/core@2.16.0`].
3. **Confirm (berubah sedikit):** server menerima `intentId` dan tanda tangan, lalu `transaction.addSignature(G, signature)`. Fungsi ini memverifikasi tanda tangan terhadap hash transaksi dan menolak bila tidak cocok [Pasti, `js-stellar-base` `TransactionBase.addSignature`]. Setelah itu `submitUserSigned` berjalan **tanpa perubahan**: fee-bump, kebijakan sponsor, pencatatan, kirim, dan rekonsiliasi.

Kenapa hash yang ditandatangani: dukungan Stellar di Turnkey ada di tingkat kurva. Turnkey tidak mem-parse XDR Stellar, jadi policy Turnkey tidak bisa membatasi isi transaksi [Kemungkinan Besar: jenis transaksi di `@turnkey/core@2.16.0` hanya `TRANSACTION_TYPE_BITCOIN`, `ETHEREUM`, `SOLANA`, dan `TRON`]. Pemeriksaan isi transaksi harus ada di origin tanda tangan. Kalau origin tanda tangan menandatangani hash apa pun yang dikirim server tanpa men-decode-nya, server yang dibobol bisa menyodorkan transaksi lain, dan klaim non-custodial jadi lemah.

### 3.2 Hash fee-bump

Hash transaksi dalam tidak mencakup tanda tangan, tetapi hash fee-bump mencakup amplop dalam beserta tanda tangannya. Kode sekarang (`preparedContractCallHashAs`) menghitung hash fee-bump sebelum mengirim dan mengandalkan ed25519 yang deterministik. Dengan Turnkey, tanda tangan dibuat **sekali per intent**, disimpan bersama intent, lalu dipakai untuk menghitung hash maupun untuk mengirim. Hasilnya konsisten, entah Turnkey deterministik atau tidak [Kemungkinan Besar, belum dites dengan Turnkey].

### 3.3 Kontrak Soroban (donasi v3, tip, Vault)

Semua alur pengguna yang masih hidup memanggil kontrak dengan pengguna sebagai sumber transaksi, sehingga `require_auth` pengguna dipenuhi oleh tanda tangan transaksi (kredensial source-account). Tidak ada auth entry yang perlu ditandatangani terpisah [Pasti untuk kode sekarang: `git grep authorizeEntry` di `web/app` dan `web/lib` kosong, dan `prepareContractCallsAs` selalu memakai sumber = pengguna]. Contoh:
- Send USDC: `transfer(from, to, amount)` di SAC USDC.
- Tip: `tip(from, to, amount)` di tip router.
- Donasi v3: `donate(cause_id, donor, amount)` di `CONTRACTS.causeCampaignV3Usdc`.
- Vault v4: `contribute` di `disasterV4Usdc`.

Kalau nanti ada alur dengan sumber transaksi yang bukan pengguna (misalnya sponsor sebagai sumber), auth entry pengguna harus ditandatangani terpisah: hash `HashIdPreimage` `ENVELOPE_TYPE_SOROBAN_AUTHORIZATION`, juga lewat `signRawPayload` dan juga di-decode untuk ditampilkan. Desain ini tidak membutuhkannya.

### 3.4 Daftar (sponsored reserves, CAP-33)

**Usulan: satu transaksi saat daftar**, dengan sumber = sponsor:
1. `beginSponsoringFutureReserves(G)` oleh sponsor
2. `createAccount(G, 0)`
3. `changeTrust(USDC)` dengan sumber G
4. `endSponsoringFutureReserves` dengan sumber G

Transaksi ini butuh tanda tangan sponsor dan pengguna. Dampaknya:
- Pengguna cukup satu sentuhan passkey dan satu tanda tangan Turnkey untuk akun dan trustline.
- Grant 100 USDC berubah menjadi **pembayaran saja** dari treasury, karena trustline sudah ada. Bentuk pembayaran saja sudah ada di `usdcGrants.ts` (`expectedEnvelope(..., withTrustline=false)`). Cron grant tidak perlu kunci pengguna lagi.
- Menerima USDC tidak pernah butuh tanda tangan pengguna.

Dua hal yang harus diubah:
- `validEnvelope` di `networkFeeSponsor.ts` membatasi `newReserves <= 2`, sedangkan akun plus trustline butuh 3. Perlu dinaikkan untuk jenis `account`. Ini tidak butuh migrasi karena tabel `network_fee_sponsorships` tidak menyimpan jumlah reserve.
- **Sequence sponsor:** transaksi dengan sponsor sebagai sumber menahan nomor urut sponsor selama pengguna menyentuh passkey. Kalau dua orang mendaftar bersamaan, salah satunya gagal dengan `tx_bad_seq`. Fee-bump tidak memakai nomor urut sponsor, jadi Send dan donasi aman. Untuk daftar, pakai beberapa channel account, atau bangun ulang transaksinya dan minta tanda tangan lagi bila gagal. Pada jumlah pendaftar sekarang, cukup coba ulang [Kemungkinan Besar].
- **XDR yang kembali dari origin tanda tangan:** karena sumbernya sponsor, server harus menolak precondition v2 (minimum sequence, ledger bounds, extra signer) dan nomor urut selain urutan berikutnya milik sponsor. Tanpa cek itu, tanda tangan sponsor bisa melompatkan nomor urut sponsor dan memblokir semua pendaftaran berikutnya. Celah ini ditemukan saat review spike dan sudah ditutup di #451 [Pasti, tes].

Spike sengaja memakai **dua transaksi** (akun dulu, lalu trustline) dengan bentuk yang sama persis dengan kode sekarang, supaya kebijakan sponsor tidak perlu diubah.

### 3.5 Tanda tangan per tindakan

| Tindakan | Tanda tangan Turnkey | Sentuhan passkey |
|---|---|---|
| Daftar (akun dan trustline dalam satu transaksi) | 1 | 1 |
| Menautkan wallet ke akun Salapi (§4) | 1 | 1 |
| Terima USDC, grant 100 USDC | 0 | 0 |
| Send, tip, donasi, Vault contribute, withdraw | 1 | 1 |
| Fee-bump sponsor | 0 (kunci sponsor di server) | 0 |
| Daftar @username, ganti @username | 1 | 1 |

### 3.6 Inventaris titik yang memakai kunci pengguna di server

Diverifikasi ulang di `origin/main` `d65596df` pada 16 Desember 2026 [Pasti, `git grep`]. Fungsi `stellar.ts` yang disebut ada di §1.

**A. Prepare → Confirm.** Server sudah membangun transaksi sebelum review, jadi yang diganti hanya langkah tanda tangan di Confirm.
- Send dan tip ke @username: `app/actions.ts` `confirmUsernameSend`.
- Withdraw: `usdc-wallet-actions.ts` `confirmWalletUsdcWithdrawal`.
- Cause v2/v3: `cause-v2-actions.ts` `causeV2ConfirmDonation`, `ConfirmProof`, `ConfirmRating`, `ConfirmRelease`, `ConfirmRefund`, `ConfirmManageAction`. `cause-v2-edit-actions.ts` `ConfirmMetadataEdit`, `ConfirmGoalEdit`.
- Create Cause dan Cause v1: `cause-v1-actions.ts` `submitPublish`, `ConfirmRating`, `ConfirmGoalEdit`, `ConfirmMetadataEdit`, `ConfirmManageAction`.
- Vault v4: `disaster-v4-actions.ts` `contributeUsdc`, `disasterV4Contribute`.
- Jalur lama: `campaign-actions.ts` (D4), `recurring-campaign-actions.ts` (D5), `sprint-2/settlement/actions.ts`.

**B. `invokeAs` langsung, tanpa langkah review.** Perlu diubah menjadi Prepare → Confirm, atau ditutup untuk wallet Turnkey.
- Masih dipakai: `registerUsername` dan `renameUsername` (`actions.ts` 182, 200), `saveOnboardingUsername` (`usernameOnboarding.ts` 79).
- Guardian Vault: `disaster-v4-actions.ts` `guardianAction` dan `disasterV4AcceptPartner`. Guardian adalah tim Salapi, jadi wallet mereka boleh tetap custodial sampai desain guardian diputuskan.
- Sudah ditutup atau jalur lama (sembunyikan untuk wallet Turnkey): Paluwagan (3 titik), Smart Savings (3), Arisan di `actions.ts` (17), `arisan-funding-actions.ts` (3), `circle-donation-actions.ts` (1), Disaster D3 di `disaster-actions.ts` (2). Catatan: `arisanCommitment.ts` menurunkan secret undian Arisan dari kunci privat pengguna. Ini mustahil dilakukan dengan Turnkey, tetapi Arisan sudah ditutup sejak 8 Desember 2026.

**C. Server menandatangani tanpa interaksi pengguna.** Perlu dirancang ulang.
- Pembuatan akun saat sign-in: `userWallet.ts` `readyBalance` → `createSponsoredAccountAs`. Diganti transaksi daftar di §3.4.
- Grant 100 USDC: `usdcGrants.ts` `signSponsoredGrantAsUser`, dipanggil cron lewat `loadCustodialSigner`. Diganti pembayaran saja.
- Sapu saldo saat hapus akun: `account-delete-actions.ts` → `sweepUsdcToTreasuryAs`. Untuk wallet Turnkey, sisa saldo milik pengguna. Pengguna diminta menandatangani penarikan atau mengekspor wallet. Salapi tidak bisa menyapu.
- Enable USDC (`usdc-wallet-actions.ts` `enableWalletUsdc`) dan trustline referral (`referralPayouts.ts` `setupReferralUsdcTrustline`): pengguna hadir, jadi cukup diubah menjadi prepare, tanda tangan, lalu submit.

**D. Bukan kunci pengguna (tidak disentuh):** attestor Cause (`causeCampaignV2.ts`), treasury (`usdcGrants.ts`, `referralPayouts.ts`, `usdcTreasury.ts`), sponsor fee, dan signer demo.

### 3.7 Perubahan tipe di server

```ts
// Siapa yang menandatangani transaksi dalam milik pengguna.
type UserSigning = string /* secret custodial, seperti sekarang */ | { publicKey: string; signature: string /* base64, 64 byte */ };
```

Fungsi `stellar.ts` yang sekarang menerima `secret` menerima `UserSigning`. Untuk secret, perilakunya sama persis. Untuk tanda tangan, kunci sumber harus cocok dan `addSignature` harus lulus. `getAuthenticatedSigner` mengembalikan salah satu bentuk itu sesuai `wallets.custody`. Untuk wallet Turnkey, ia **tidak pernah** mendekripsi apa pun. Spike menerapkan ini untuk `submitPreparedContractCallAs`, `preparedContractCallHashAs`, akun sponsor, dan trustline sponsor (§10).

## 4. Login: Turnkey dan Supabase (Google)

- **Login aplikasi tetap Supabase Google.** Profil, @username, riwayat, dan semua baris Supabase tetap terikat ke `auth.users.id`.
- **Turnkey tidak dipakai untuk login aplikasi.** Sub-org dibuat saat pengguna menyiapkan wallet di origin tanda tangan (Auth Proxy, sign-up passkey). Sesudahnya, passkey hanya diminta saat menandatangani. Pengguna tidak login dua kali: Google sekali untuk aplikasi, lalu passkey setiap kali uang bergerak.
- **Google tidak dijadikan authenticator Turnkey.**
  - Root tetap passkey saja.
  - Salapi memiliki OAuth client Google, dan Supabase menerima `id_token` saat login. Nonce Turnkey mengikat token ke kunci sesi tertentu, sehingga token Supabase tidak bisa dipakai ulang [Kemungkinan Besar]. Meski begitu, menambah authenticator yang alurnya lewat aplikasi Salapi memperlebar kepercayaan yang harus dijelaskan ke pengacara.
- **Menautkan wallet ke akun Salapi dengan bukti kepemilikan:**
  1. Server membuat challenge sekali pakai yang terikat ke `user_id`, alamat G, nonce, dan waktu kedaluwarsa.
  2. Origin tanda tangan menandatangani `sha256("salapi-wallet-link-v1\n" + user_id + "\n" + G + "\n" + nonce + "\n" + exp)`. Awalan domain ini membuat hash challenge tidak mungkin sama dengan hash transaksi Stellar.
  3. Server memverifikasinya dengan `Keypair.fromPublicKey(G).verify`, lalu menulis `wallets` (`custody = 'turnkey'`, `turnkey_sub_org_id`, `public_key`, `secret_cipher = null`).
  4. Tanpa langkah ini, seseorang bisa mengklaim alamat orang lain sebagai wallet-nya.
- **Origin tanda tangan dan sesi Supabase:** `wallet.salapi.app` satu situs (same-site) dengan `salapi.app`, sehingga cookie Supabase berjenis `SameSite=Lax` ikut terkirim ke API `salapi.app` dari sana. Origin tanda tangan tidak perlu menyimpan sesi sendiri [Kemungkinan Besar, cek domain cookie Supabase saat implementasi].

## 5. Pemulihan

Salapi tidak boleh memegang jalur pemulihan apa pun. Pilihan yang tersisa (urutan rekomendasi):

1. **Passkey yang tersinkron** (iCloud Keychain, Google Password Manager). Kebanyakan pengguna yang ganti HP pulih dengan sinkronisasi ini. Passkey Windows Hello tidak tersinkron.
2. **Passkey kedua** (perangkat lain atau security key), ditambahkan pengguna sendiri lewat `CREATE_AUTHENTICATORS_V2` [Pasti, nama aktivitas di [email auth](https://docs.turnkey.com/authentication/email)]. Ditawarkan setelah setoran pertama.
3. **Email OTP sebagai authenticator kedua**, diaktifkan oleh pengguna:
   - Turnkey yang mengirim email. Kode dienkripsi ke enclave, dan aplikasi tidak bisa melihatnya [Pasti, "Plaintext OTP material must remain on the client"].
   - Parent org bisa mengirim dan memverifikasi kode untuk sub-org, tetapi tidak bisa login dengan OTP sendiri [Pasti, halaman yang sama].
   - Risikonya: siapa pun yang menguasai email pengguna bisa mengambil wallet. Itu tetap kendali pengguna, bukan Salapi.
   - Turnkey menandai alur "email recovery" lama sebagai deprecated. Pakai OTP auth yang baru [Pasti].
   - Pengirim dan template email kustom hanya ada di Enterprise. Email akan datang dari Turnkey.
4. **Ekspor kunci** lewat export iframe (`https://export.turnkey.com`) [Pasti, domain ada di `@turnkey/core`]. Ini juga jalan keluar kalau Turnkey berhenti beroperasi (risiko vendor).
5. Opsional: **signer cadangan di chain** (kunci kedua milik pengguna di LOBSTR atau Freighter) dengan bobot 1. Pemulihan ini tidak bergantung pada Turnkey.

Kalau pengguna kehilangan semua passkey dan tidak punya cadangan, wallet tidak bisa dipulihkan oleh siapa pun, termasuk Salapi. Layar setup harus mengatakannya dengan jelas.

## 6. UX tanda tangan dan keamanan browser

### 6.1 Pilihan

| | Passkey per transaksi (`stampWith: StamperType.Passkey`) | Sesi (kunci P-256 di IndexedDB, bawaan 900 detik) |
|---|---|---|
| Sentuhan | Satu per transaksi | Satu per sesi |
| Kalau ada XSS atau skrip pihak ketiga yang jahat di origin yang sama | Bisa menukar hash tepat sebelum prompt. Prompt passkey dari OS tidak menampilkan isi transaksi | Bisa menandatangani apa saja tanpa sentuhan selama sesi aktif |
| Biaya Turnkey | Sama (dihitung per tanda tangan) | Sama |

Dasar: `@turnkey/core@2.16.0` menerima `stampWith` di `signRawPayload` [Pasti]. Sesi disimpan sebagai kunci non-extractable di IndexedDB dengan panjang bawaan 900 detik ([sessions](https://docs.turnkey.com/authentication/sessions)) [Pasti].

### 6.2 Risiko di salapi.app

- `web/proxy.ts` mengizinkan skrip GA4, Meta Pixel, dan X Pixel bila ID-nya diisi [Pasti]. Skrip pihak ketiga yang dibobol, atau XSS, berjalan dengan hak penuh di origin itu.
- Kalau passkey memakai rpId `salapi.app`, kode di `salapi.app` bisa meminta assertion passkey yang sama dan membuat stamp Turnkey untuk payload pilihannya sendiri. Belum terverifikasi apakah Turnkey memeriksa origin di `clientDataJSON` atau hanya rpId.

### 6.3 Usulan

- **Origin tanda tangan terpisah**, misalnya `wallet.salapi.app` (nama final perlu diputuskan sebelum pengguna pertama, karena passkey terkunci ke rpId):
  - Aplikasi kecil tanpa analytics, tanpa pixel, dan tanpa skrip pihak ketiga.
  - **rpId = `wallet.salapi.app`**, bukan `salapi.app`. Dengan begitu `salapi.app` tidak bisa memakai passkey ini sama sekali, karena rpId harus sufiks dari origin pemanggil.
  - Isinya hanya setup wallet, layar tanda tangan (decode XDR, ringkasan, tombol Setujui), tambah passkey, dan ekspor.
  - CSP: `default-src 'none'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self'; connect-src 'self' https://api.turnkey.com https://authproxy.turnkey.com https://salapi.app; frame-src https://export.turnkey.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'`.
- **Passkey per transaksi** (bukan sesi), karena origin tanda tangan hanya dibuka saat ada transaksi.
- **Sesi login tetap ada walau tanda tangan memakai passkey.** Spike (§10) membuktikan login Auth Proxy membuat kunci sesi 900 detik di browser [Pasti, Check custody 16 Desember 2026]. Selama sesi itu, skrip di origin yang sama bisa menandatangani tanpa sentuhan passkey. Origin tanda tangan perlu policy sub-org yang menolak `SIGN_RAW_PAYLOAD` dari kunci sesi, atau login tanpa membuat sesi. Mana yang didukung Turnkey belum dicek. *Status 24 Desember 2026: kit Turnkey hanya dipakai saat membuat passkey; sesinya langsung ditutup dan kunci sesinya dihapus dari browser. Sesudah itu setiap tanda tangan diminta langsung dari passkey, tanpa sesi.*
- **Navigasi top-level, bukan iframe**: `salapi.app` membuat intent (Prepare), lalu membuka `wallet.salapi.app/sign#<intentId>`. Halaman itu mengambil intent lewat API `salapi.app`, menampilkan ringkasan dari XDR, menandatangani, mengirim tanda tangan, lalu kembali ke tanda terima di `salapi.app`.
  - Passkey di iframe lintas origin butuh `allow="publickey-credentials-get"`, dan dukungan browser berbeda-beda (belum terverifikasi di Safari iOS dan Android WebView).
  - Iframe juga membuka risiko clickjacking.
  - Di TWA, origin tanda tangan perlu masuk Digital Asset Links atau terbuka di Custom Tab (belum terverifikasi).
- **`salapi.app` tidak memuat SDK Turnkey sama sekali**, jadi CSP-nya tidak perlu domain Turnkey dan bundle-nya tidak membesar. `@turnkey/react-wallet-kit@2.10.0` menarik viem, `@solana/kit`, fontawesome, dan lottie [Pasti, `npm view`]. Setelah dipasang di spike, `npm audit` juga menandai advisory pada viem, ethers, ws, dan `@turnkey/core` bawaannya [Pasti, 16 Desember 2026]. Origin tanda tangan sebaiknya memakai klien yang lebih ramping, misalnya `@turnkey/core` dengan stamper passkey, bukan kit UI lengkap.

## 7. Migrasi pengguna lama (alamat G yang sama)

Wallet pengguna lama adalah akun G dengan master key yang disimpan server. Alamat, saldo, @username, peran organizer di Cause, dan riwayat **tetap**.

1. Pengguna membuat sub-org Turnkey di origin tanda tangan dan mendapat kunci baru `K` (alamat Turnkey-nya berbeda, misalnya `G_t`).
2. Penautan (§4) membuktikan pengguna memegang `K`.
3. **Transaksi 1 (ditandatangani kunci server, atas permintaan pengguna):** `begin(sponsor → G)`, `setOptions(signer: K, weight 1)`, `end(G)`. Sponsor menanggung reserve signer (0,5 XLM). Threshold akun tetap 0/0/0, jadi `K` dengan bobot 1 cukup untuk semua operasi.
4. **Transaksi 2:** `setOptions(masterWeight: 0)`.
   - **Usulan: ditandatangani `K` oleh pengguna**, bukan oleh kunci server. Alasannya: (a) membuktikan `K` benar-benar bisa menandatangani untuk akun ini sebelum kunci server dimatikan, sehingga tidak ada risiko akun terkunci; (b) langkah terakhir yang mencabut kuasa Salapi dilakukan pengguna sendiri.
   - Varian sesuai brief (ditandatangani kunci server atas permintaan pengguna) juga sah di chain. Risikonya: kalau `K` ternyata tidak bisa menandatangani, akun terkunci permanen.
   - Keputusan Ariq (§11).
5. Server menandai `wallets.custody = 'turnkey'` setelah membaca dari Horizon bahwa master weight = 0 dan `K` ada di daftar signer. Sejak itu kode tidak pernah mendekripsi `secret_cipher` milik baris itu.
6. **Menghapus `secret_cipher` butuh izin Ariq.** Kunci itu sudah tidak berguna di chain (bobot 0, bisa dicek di stellar.expert). Menghapusnya hanya mengurangi risiko kebocoran.

Catatan:
- Jenis sponsor baru (signer) perlu ditambah ke check constraint `network_fee_sponsorships.kind` (migrasi skema yang menambah, perlu izin Ariq), atau memakai jenis `trustline` yang sudah ada dengan reserve 1.
- Ekspor Turnkey menghasilkan kunci `K`. Wallet lain (LOBSTR) akan menampilkan `G_t`, bukan `G`. Pengguna yang mengekspor harus tahu akunnya `G` dengan signer `K`. Wallet yang mendukung akun multisig bisa membukanya [Menebak].
- Pengguna yang tidak bermigrasi tetap custodial. Centang Play hanya jujur kalau tidak ada pengguna aplikasi Play yang wallet-nya masih custodial. Perlu batas waktu migrasi (§11).

## 8. Biaya Turnkey

Dibaca dari [turnkey.com/pricing](https://www.turnkey.com/pricing) pada 16 Desember 2026 WIB. Halamannya tidak bertanggal.

| Paket | Bulanan | Per tanda tangan | Batas wallet | Catatan |
|---|---|---|---|---|
| Pay as You Go | Tanpa biaya bulanan | 25 gratis per bulan, lalu $0,10 | 1.000 | Perlu kartu kredit setelah 25 tanda tangan gratis |
| Pro | $99 | $0,05 | 2.000 | "Low monthly minimums" |
| Enterprise | Custom (tahunan) | "As low as $0.0015" | Tak terbatas | |

| Tanda tangan per bulan | Pay as You Go | Pro |
|---|---|---|
| 1.000 | (1.000 − 25) × $0,10 = **$97,50** | $99 + 1.000 × $0,05 = **$149,00** |
| 10.000 | (10.000 − 25) × $0,10 = **$997,50** | $99 + 10.000 × $0,05 = **$599,00** |

- Pro lebih murah mulai sekitar 2.030 tanda tangan per bulan.
- **Batas wallet lebih menentukan daripada jumlah tanda tangan:** setiap pengguna = satu wallet. Lebih dari 2.000 pengguna berarti Enterprise.
- **Penagihan yang sudah dicek (16 Desember 2026, diverifikasi ulang secara terpisah):**
  - Daftar gratis tanpa kartu. Kartu dan paket baru diperlukan untuk melewati 25 tanda tangan per bulan, dan jatah 25 itu berulang tiap bulan kalender ([pricing](https://www.turnkey.com/pricing)) [Pasti].
  - Organisasi tanpa kartu yang melewati jatah **diblokir, bukan ditagih**: error `SIGNING_QUOTA_EXCEEDED`, dan sub-org ikut terblokir bila parent-nya melewati jatah ([errors](https://docs.turnkey.com/api-reference/overview/errors)) [Pasti].
  - Dengan kartu, pemakaian ditagih otomatis di akhir bulan kalender ([terms](https://www.turnkey.com/legal/terms) §7) [Pasti].
  - Batas wallet menghitung wallet account dan private key di parent dan semua sub-org, bukan jumlah sub-org ([resource limits](https://docs.turnkey.com/reference/resource-limits)) [Pasti].
  - Tidak ada sandbox gratis. Docs menyarankan organisasi uji terpisah, tanpa harga khusus ([organizations](https://docs.turnkey.com/features/organizations)) [Pasti].
- **Terukur di spike (§10), dashboard Billing → Usage, 16 Desember 2026:** Signatures **5**, persis lima `signRawPayload` yang terkirim, dan Activities 12 [Pasti].
  - Satu `signRawPayload` = satu tanda tangan, dan tanda tangan Testnet ikut dihitung.
  - Sign-up, pembuatan sub-org dan wallet, sesi login, cek custody, dan perubahan setelan dashboard tercatat sebagai Activities, bukan Signatures, jadi tidak memakai jatah 25.
  - Biaya periode tertulis "—" (masih di dalam jatah gratis, tanpa kartu).
- Masih belum jelas: apakah 25 tanda tangan gratis ikut berlaku di Pro.
- Fee-bump, grant, dan menerima uang tidak memakai tanda tangan Turnkey (§3.5). Biaya broadcast Turnkey ($0,20 per transaksi) tidak berlaku, karena Salapi mengirim sendiri.

## 9. Feature flag dan urutan rilis

- **Env server-only `NONCUSTODIAL_WALLET_MODE`:** `off` (bawaan, juga untuk nilai lain) atau `allowlist`. Pada `allowlist`, hanya user id di `NONCUSTODIAL_WALLET_OWNERS` yang mendapat wallet Turnkey **saat membuat wallet pertama kali**. Polanya sama dengan `SALAPI_USDC_ROLLOUT_OWNERS`. Production tetap `off` sampai Ariq memutuskan.
- **Migrasi skema yang menambah** (butuh izin Ariq, diterapkan sebelum kode):
  - `wallets.custody text not null default 'server' check (custody in ('server','turnkey'))`
  - `wallets.turnkey_sub_org_id text null`
  - `secret_cipher` boleh null, dengan check: `(custody = 'server') = (secret_cipher is not null)`
  - `confirmation_intents.user_signature text null` (base64, 64 byte)
- **Urutan:**
  1. Spike lokal (PR draf).
  2. Origin tanda tangan dan alur Prepare → Confirm dengan tanda tangan, di belakang flag.
  3. Akun uji baru di Production lewat allowlist.
  4. Migrasi pengguna lama secara sukarela.
  5. Tenggat migrasi.
  6. Centang Play.
- Mainnet tetap terpisah dan menunggu pengacara.

## 10. Spike (PR draf terpisah)

Target: satu akun uji di Testnet bisa daftar, membuat akun dan trustline USDC yang disponsori, menerima USDC, Send ke @username, dan donasi ke cause v3, dengan semua fee di-fee-bump sponsor.

PR draf: #451 (`spike/turnkey-noncustodial`, jangan di-merge).

- **Selesai tanpa ID Turnkey:** perubahan `stellar.ts` (§3.7) beserta pasangan prepare/submit untuk akun dan trustline yang disponsori, aksi server dan halaman `/spike/turnkey` yang hanya aktif dengan `TURNKEY_SPIKE=1` di luar Vercel, CSP khusus rute itu, dan tes offline. Tes membuktikan bahwa tanda tangan `r || s` atas hash (seperti Turnkey) menghasilkan fee-bump yang byte-nya identik dengan tanda tangan kustodial, dan bahwa tanda tangan atau XDR yang salah ditolak sebelum kebijakan sponsor mencatat apa pun. Amplop dengan bentuk itu sudah diterima Testnet setiap hari di Production sejak 8 Desember 2026.
- **Batas spike:** spike tidak memakai `confirmation_intents`, jadi fee panggilan kontrak hanya dibatasi cap sponsor (2,5 XLM). Ini hanya aman karena spike lokal. Implementasi sungguhan wajib mengikat XDR di server (§9).
- **Hasil Testnet (16 Desember 2026, 02.25 sampai 02.40 WIB):** organisasi Turnkey uji, Auth Proxy passkey saja, dijalankan di `localhost:3119` dengan passkey Windows Hello Ariq dan sponsor Production `GB7IAQ…RJDU`. Semua transaksi sukses:

| Langkah | Transaksi | Isi |
|---|---|---|
| Buat akun (disponsori) | [`40add1ed66…`](https://stellar.expert/explorer/testnet/tx/40add1ed66e19f450f97423cf7e44cb86c29dd5f73b6d9aa63c95f40a90ebcfa) | Sumber sponsor; akun mulai 0 XLM, signer satu-satunya kunci wallet |
| Aktifkan USDC | [`da7ee2c07c…`](https://stellar.expert/explorer/testnet/tx/da7ee2c07c6dca2fc22d8188f9a66e43a466ffd2cd718bc1908b6c3f98182a12) | Fee-bump sponsor; reserve trustline disponsori |
| Send 2 USDC ke @ariqhermawan | [`0ae954910c…`](https://stellar.expert/explorer/testnet/tx/0ae954910ccbc269303cf4a02403a347316545bfe28d051a5080fa77850e533b) | Fee-bump; `transfer` USDC |
| Send 5 USDC ke @ariqhermawan | [`ca740ab733…`](https://stellar.expert/explorer/testnet/tx/ca740ab7339d7b62b4e0874689cc51f079e3a59465a4f6b8fec526a85c562d14) | Fee-bump; `transfer` USDC |
| Donasi 1 USDC ke Cause v3 #14 | [`a3cbede7aa…`](https://stellar.expert/explorer/testnet/tx/a3cbede7aa4697cdf2c5f6ef3e163bbf60b122bea3ea938993ad38f5c750fa3f) | Fee-bump; `donate(14, wallet, 10000000)` |

  - Alamat wallet [`GAAARSPU…XZ3S`](https://stellar.expert/explorer/testnet/account/GAAARSPULHTAV3NGVZWY7EZNW34QQZMJMKKZADISPKV6AMIXCBD3XZ3S) dibuat Turnkey saat sign-up. Wallet berakhir dengan 12 USDC dan 0 XLM: semua fee dan reserve dibayar sponsor.
  - Check custody: root quorum sub-org 1 dari 1, yaitu pengguna dengan satu passkey; organisasi induk tidak ada di quorum [Pasti]. Pengguna juga memegang dua API key sementara di browser (60 detik dan sesi 900 detik), lihat §6.3.
  - USDC masuk dari faucet Testnet Circle (20 USDC), karena Send Salapi hanya membayar @username akun Salapi.
  - Rinciannya ada di deskripsi #451.

## 11. Keputusan untuk Ariq

1. **Turnkey final?** Pilihannya Turnkey, atau Para dan Privy sebagai pembanding. Para gratis sampai 1.200 MAU, tetapi modelnya MPC dengan share Para. Rekomendasi: Turnkey, karena contoh Stellar resmi, root passkey saja, dan parent hanya bisa membaca. Konsekuensinya: batas 2.000 wallet di Pro.
2. **Nama origin tanda tangan** (`wallet.salapi.app`?), yang sekaligus menjadi rpId passkey dan tidak bisa diganti tanpa membuat ulang passkey.
3. **Passkey per transaksi atau sesi.** Rekomendasi: per transaksi.
4. **Pemulihan minimum yang diwajibkan:** passkey kedua, email OTP, atau ekspor.
5. **Transaksi terakhir migrasi** ditandatangani pengguna (`K`) atau kunci server. Rekomendasi: pengguna.
6. **Tenggat migrasi** pengguna lama, dan apa yang terjadi pada wallet yang tidak bermigrasi sebelum listing Play.
7. **Migrasi skema §9** dan jenis sponsor `signer` (§7), saat implementasi.
8. **Sponsor untuk spike lokal:** kunci sponsor Production (`GB7IAQ…RJDU`) di `.env.local` Ariq, atau sponsor Testnet khusus spike. Brief meminta sponsor yang sudah ada.
9. **Cause v3 tujuan donasi spike:** donasi langsung ke kontrak dari spike tercatat di chain dan menambah jumlah terkumpul, tetapi tidak membuat baris donor di Supabase. Rekomendasi: cause uji milik Ariq.
10. **Hapus `secret_cipher`** pengguna yang sudah bermigrasi, dan kapan.

## 12. Belum terverifikasi

- Parent org benar-benar tidak bisa menandatangani untuk sub-org passkey saja (cek §2.3).
- Apakah kunci sesi yang dibuat login (§6.3) bisa dicegah menandatangani lewat policy sub-org.
- Permintaan `sign_raw_payload` dengan cap passkey (`X-Stamp-Webauthn`) tanpa sesi login Turnkey, terhadap Turnkey sungguhan. Sejak 24 Desember 2026 halaman wallet memakai cara ini; baru diuji dengan authenticator virtual dan Turnkey tiruan.
- Turnkey memeriksa origin di assertion passkey (relevan untuk §6.2).
- Passkey di TWA dan di Safari iOS untuk origin tanda tangan.
- Spike hanya dicek di Chrome Windows milik Ariq; Firefox, Safari, ponsel, dan passkey dari perangkat lain belum.

## 13. Sumber

- Contoh resmi `tkhq/sdk` `examples/chain-integrations/with-stellar`, commit terakhir `81c242a5` (3 Desember 2026): `SendTransaction.tsx` (hash → `signRawPayload` → `r || s`), `constants.ts` (ADDRESS_FORMAT_XLM, path).
- Paket npm `@turnkey/react-wallet-kit@2.10.0` dan `@turnkey/core@2.16.0` (dibaca 16 Des 2026): `signRawPayload(input, stampWith?)`, enum `StamperType` (`Passkey`, `ApiKey`, `Wallet`), `passkeyConfig.rpId`, dan domain `api.turnkey.com`, `authproxy.turnkey.com`, `export.turnkey.com`.
- Dokumen Turnkey (dibaca 16 Des 2026): [sub-organizations](https://docs.turnkey.com/concepts/sub-organizations), [Auth Proxy](https://docs.turnkey.com/reference/auth-proxy), [sessions](https://docs.turnkey.com/authentication/sessions), [email auth](https://docs.turnkey.com/authentication/email), [securing your integration](https://docs.turnkey.com/security/securing-your-integration), [harga](https://www.turnkey.com/pricing). Halaman `embedded-wallets/sub-organizations-as-wallets` yang dikutip handoff 15 Des sekarang 404.
- Stellar: [fee-bump (CAP-15)](https://developers.stellar.org/docs/build/guides/transactions/fee-bump-transactions), [sponsored reserves (CAP-33)](https://developers.stellar.org/docs/build/guides/transactions/sponsored-reserves), [multisig](https://developers.stellar.org/docs/learn/fundamentals/transactions/signatures-multisig).
- Kode Salapi `origin/main` `d65596df`: `web/lib/server/stellar.ts`, `userWallet.ts`, `networkFeeSponsor.ts`, `usdcGrants.ts`, `web/proxy.ts`, dan migrasi `20261207130000_network_fee_sponsorships.sql`.

## Status implementasi (24 Desember 2026, allowlist saja)

Ariq menyetujui Turnkey untuk akun tertentu dulu di `wallet.salapi.app`. Yang dibangun:

- **Fondasi** (PR #582, migrasi `20261219130000_passkey_wallets.sql` sudah diterapkan di Production): `wallets.custody` (`server` | `turnkey`), `signer_public_key`, `turnkey_sub_org_id`; tabel `passkey_wallet_setups`; kolom `user_signature`/`user_signer` di `wallet_confirmation_intents`; jenis sponsor `signer`. Tidak ada jalur server yang bisa memakai kunci wallet passkey; Confirm hanya menerima tanda tangan pemiliknya yang sudah diverifikasi terhadap transaksi review.
- **Origin wallet**: `proxy.ts` melayani hanya `/` (pindah wallet) dan `/sign` (setujui) di `wallet.salapi.app`, dengan CSP sendiri dan `frame-ancestors 'none'`; kedua halaman 404 di host lain. Halaman `/sign` hanya boleh menghubungi `api.turnkey.com` dan `salapi.app`; Auth Proxy Turnkey hanya untuk `/`. Bahasa dan tema dibawa tautan pembukanya (`?lang=id&theme=dark`), kalau tidak ada dipakai bahasa browser. API `/api/passkey-wallet` di salapi.app hanya menerima write (langkah pindah wallet dan tanda tangan review) dari origin wallet; aplikasi sendiri hanya membaca status dan review. Penolakan berupa kode yang diterjemahkan halaman (`web/lib/i18n/passkey-wallet.ts`, 4 bahasa).
- **Pindah wallet** (`MoveWallet.tsx`, `lib/server/passkeyWallet.ts`), tiga langkah dengan satu tombol dan paling banyak satu permintaan passkey tiap langkah: buat passkey → hubungkan (K menandatangani tantangan, lalu K jadi signer dengan reserve disponsori) → matikan kunci Salapi (ditandatangani K). Custody jadi `turnkey` hanya setelah Horizon menunjukkan master weight 0, K di atas semua threshold, dan tidak ada signer lain. Alamat G, saldo, @username, dan riwayat tetap.
- **Berhenti di tengah**: langkah berikutnya dibaca dari baris setup dan akun di chain, jadi halaman yang dibuka lagi melanjutkan di langkah yang benar. Jawaban yang hilang di langkah terakhir diselesaikan oleh pembacaan status berikutnya. Passkey yang sudah dihubungkan tidak pernah ditimpa. Sebelum langkah terakhir pemilik bisa membatalkan (`undo`): K dilepas dari akun dulu, baru setup dihapus; ini juga berlaku untuk akun yang sudah dikeluarkan dari allowlist.
- **Yang belum boleh pindah**: akun yang pernah meluncurkan cause versi mana pun (langkah organizer masih ditandatangani kunci Salapi), akun yang USDC-nya belum aktif, dan akun yang uangnya masih ada di target tabungan, di ruang Arisan yang belum selesai, atau di kampanye lama (D4 dan recurring) yang ia jalankan dan masih bisa dicairkan. Pesanan isi saldo atau tarik dana yang sedang jalan juga ditunggu sampai selesai. Ini dibaca dari kontraknya sebelum setiap langkah, termasuk langkah terakhir; kalau tidak terbaca, langkahnya ditolak. Kampanye lama yang sudah lewat masa review tanpa cukup persetujuan tidak menahan, karena uangnya hanya bisa diambil kembali oleh donaturnya. Refund milik sendiri sebagai donatur di kampanye lama juga tidak menahan; halaman pindah menyebutnya belum bisa.
- **Yang belum bisa dengan wallet passkey**: membuat dan mengelola cause, tabungan, Arisan, isi saldo dan tarik dana dalam mata uang lokal, refund dari kampanye lama (D4, recurring, Cause v1), membuat username, dan menghapus akun. Halaman pindah wallet menyebut daftar ini di setiap langkah. Di aplikasi masing-masing ditolak dengan satu kalimat yang jelas dalam 4 bahasa, sebelum review disimpan atau terpakai (`lib/server/confirmationIntent.ts`, dan `getAuthenticatedSigner` untuk jalur tanpa review). Aksi baru ditolak juga sampai ia meminta passkey dan didaftarkan di `PASSKEY_ACTIONS`.
- **Aksi uang dengan passkey**: Send, Withdraw USDC ke alamat atau exchange, Donate (termasuk tip di dalamnya), refund Cause v5, Tip organizer, refund Cause v2 sampai v4, dan rating. Semuanya memakai pola yang sama: jendela setujui dibuka di tap Confirm, halaman membaca transaksinya sendiri dan menuliskannya dengan kata-kata hanya untuk kontrak Salapi yang dipin dan untuk penarikan USDC (alamat, memo, biaya Salapi, jumlah yang diterima), passkey menandatangani hash, server memeriksa tanda tangan itu terhadap review, lalu Confirm berjalan seperti biasa. Confirm yang datang tanpa tanda tangan ditolak dan tidak mengirim apa pun; layarnya lalu menyiapkan review baru. Jendela setujui yang masih terbuka selalu memuat review terbaru. Kalau wallet dipindah di tab lain, aplikasi membacanya lagi saat halamannya tampil kembali dan pada tap berikutnya.
- **Baris di Security**: ajakan "Pindahkan wallet kamu ke passkey" tampil hanya untuk akun di allowlist dan hanya kalau halaman wallet menjawab (dicek server paling lama 2 detik, hasilnya disimpan 5 menit, atau 1 menit kalau gagal). Kalau wallet sudah atau sedang dipindah dan halamannya tidak terjangkau, barisnya mengatakan itu dan tidak bisa ditekan.
- **Ukuran halaman** (JavaScript gzip, build lokal, 24 Desember 2026): `/sign` 802 KB → 446 KB, langkah 2 dan 3 964 KB → 442 KB. Langkah 1 tetap sekitar 970 KB, karena di situ kit Turnkey masih dipakai. Sisanya sebagian besar kode layout utama Salapi; menghilangkannya butuh root layout sendiri untuk host wallet.
- **Default yang dipakai sampai Ariq menetapkan lain**: passkey diminta per transaksi; recovery hanya passkey yang tersinkron (iCloud, Google, Windows); `secret_cipher` tidak dihapus; jendela popup (bukan navigasi top-level) supaya state review tiap layar tetap.
- **Domain**: `wallet.salapi.app` hidup sejak 25 Desember 2026. Dicek 26 Desember 2026: `/` dan `/sign` menjawab 200, halaman lain 404.
- **Belum**: belum ada wallet yang pindah di Production saat bagian ini ditulis (24 Desember 2026). Disaster Vault dan Enable USDC juga masih menolak wallet passkey (USDC memang harus aktif sebelum pindah). Perangkat sungguhan (iPhone, Android, TWA) belum dicoba. Recovery tambahan dan pelebaran di luar allowlist butuh keputusan Ariq baru.

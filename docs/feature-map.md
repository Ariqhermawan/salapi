# Peta fitur Salapi

Untuk menerjemahkan sebutan sehari-hari ("si side bar", "pil saldo") ke layar dan berkas yang tepat. Baca bagian yang
relevan saja. Rute dan berkas di sini dijaga `scripts/feature-map.test.mts`: tesnya gagal kalau ada yang pindah atau hilang.

- Semua berkas relatif ke `web/`. **HP** berarti ponsel dan tablet, juga gambar ponsel di komputer. **Komputer** berarti versi web: lebar mulai 1024 px dengan mouse, dan cookie `salapi_view=web` (`lib/web-view.ts`), dibuka lewat `/web`.
- Dua tampilan itu sering memakai komponen berbeda. Kalau keluhannya tidak menyebut perangkat, cek keduanya.
- Lihat layarnya: `npm run look -- /username --web --dark --locale id` (dari `web/`, hasil di `web/out/look`). Beranda, Aktivitas, dan Kirim versi komputer butuh tambahan `--guest`.
- **Berlaku di semua layar:** bahasa dan mata uang dari `components/I18nProvider.tsx`, tema dari `lib/ui/theme-store.ts`, teks 4 bahasa di `lib/i18n`. Cek Light dan Dark, 4 bahasa, tamu dan akun masuk, serta nama yang panjang.

## 1. Menu utama
- **Sebutan:** navbar, tab bar, menu bawah (HP), menu atas (komputer), tombol plus. **Buka:** di HP di bawah layar, di komputer di baris atas setiap halaman; hilang di dalam alur seperti Donasi, Kirim, dan Buat.
- **Berkas:** `components/BottomNav.tsx`, `lib/ui/app-tabs.ts` (kapan tersembunyi, tab mana yang menyala), `components/AppShell.tsx`. Satu komponen untuk keduanya; letak dan bentuk di komputer ada di `app/globals.css`, judul panjang di `lib/ui/web-title.ts`.
- **Cek:** tab yang menyala, Back sesudah pindah tab, posisi scroll. `e2e/navigation.spec.ts`; di komputer judul tidak tertabrak menu dalam 4 bahasa, `e2e/web-top-menu.spec.ts`.

## 2. Beranda
- **Sebutan:** Home, halaman depan aplikasi. **Rute:** `/app`.
- **HP:** `components/screens/PrototypeHomeScreen.tsx`, `components/HomeCausePicks.tsx` (kartu foto yang digeser, `components/CauseSwipeCard.tsx` di dalam `components/ui/SwipeStrip.tsx`), `components/HomeDonationTicker.tsx` (strip LIVE), `components/HomeLanguageMenu.tsx` (pil bahasa di header).
- **Komputer:** `components/web/WebHome.tsx` (kartu galang dana besar, "This week on Salapi", "More causes", kartu berita, ajakan membuat galang dana), lalu bagian Donasi dalam gulungan yang sama (`components/web/WebHomeDonate.tsx`, isinya `components/web/WebCauses.tsx`; alamat tetap `/app`, tanda menu ikut gulungan). Animasi masuk dari landing: `WEB_ENTER_BOOT_SCRIPT` di `lib/web-view.ts`. `e2e/web-top-menu.spec.ts`, `e2e/home-runs-into-donate.spec.ts`.
- **Setelan:** mata uang, sembunyikan saldo.
- **Cek:** muat satu layar di HP tanpa scroll, tidak bergeser saat dimuat. `e2e/home-viewport-fit.spec.ts`, `e2e/no-shift-on-load.spec.ts`.

## 3. Kartu saldo dan pil saldo
- **Sebutan:** kartu biru, Total balance, pil saldo (pilihan USDC, PHP, IDR, VND di samping angka), ikon mata. **Buka:** `/app`; di komputer ada di kolom kanan.
- **Berkas:** `components/screens/PrototypeHomeScreen.tsx`, `components/LiveBalance.tsx` (saldo bergerak sendiri saat uang masuk).
- **Setelan:** sembunyikan saldo `lib/ui/hide-balance.ts` (sama dengan sakelar di Keamanan). Pil saldo dan Mata uang di Pengaturan adalah satu setelan (`components/I18nProvider.tsx`).
- **Cek:** angka yang sama di Kirim, Donasi, dan Tarik dana; saldo tersembunyi tidak bocor di layar lain. `scripts/prototype-home-live.test.mts`.

## 4. Panel pengaturan
- **Sebutan:** side bar, laci, drawer, garis tiga. **Buka:** foto akun di header Beranda, atau garis tiga di Profil; panel masuk dari kanan di HP dan komputer.
- **Rute:** `/settings`, `/settings/account`, `/settings/language`, `/settings/currency`, `/settings/appearance`, `/settings/security`.
- **Berkas:** `components/SettingsPanel.tsx`, `components/screens/SettingsScreen.tsx`, `components/HomeAccountButton.tsx`, `components/YouHeader.tsx`. Halaman penuh di komputer: `components/web/WebSettings.tsx`.
- **Unduh bukti transaksi (Download receipts):** baris di `components/screens/SettingsScreen.tsx` yang mengunduh CSV milik akun sendiri dari `/api/receipts/export`; bukti Kirim, tip, dan galang dana. Bukti yang belum selesai dicek di `lib/server/transactionReceipts.ts`. Halaman uji settlement Sprint 2 ada di `/sprint-2/settlement` (`app/sprint-2/settlement/SettlementScreen.tsx`): siapa pun boleh membaca, dan hanya akun yang terdaftar yang bisa bertindak.
- **Cek:** pilihan langsung terasa di semua layar dan tetap ada sesudah dimuat ulang; Esc dan ketukan di luar menutup panel. `e2e/web-settings.spec.ts`.

## 5. Daftar galang dana
- **Sebutan:** tab Donasi, Causes, katalog. **Rute:** `/causes`, `/causes/[category]`, `/saved`.
- **Berkas:** data dan pilihan versi `components/screens/CauseV1CausesScreen.tsx`; tampilan HP `components/screens/PrototypeCausesScreen.tsx` dengan kartu `components/CauseSwipeCard.tsx`; komputer `components/web/WebCauses.tsx`.
- **Setelan:** galang dana tersimpan `lib/ui/useSavedCauses.ts` (milik akun, bukan perangkat).
- **Cek:** jumlah dan urutan sama dengan Beranda, judul panjang, foto yang belum dimuat. `e2e/cause-v1-catalog.spec.ts`, `e2e/causes-first-list.spec.ts`.

## 6. Halaman satu galang dana
- **Sebutan:** detail cause, halaman cause. **Rute:** `/cause/[id]`, alamatnya seperti `/cause/v3-<id>`; laporan di `/cause/[id]/report`.
- **Berkas:** `components/screens/CauseV2DetailScreen.tsx` (v2 sampai v4), `components/screens/CauseV1DetailScreen.tsx` (v1), `components/cause-v5/DonorScreen.tsx` (v5), tab Proof di `components/cause/CauseProof.tsx` (isinya dari `components/cause/CauseProofOfDelivery.tsx` untuk v2 sampai v4 dan `components/cause-v5/MoneyWent.tsx` untuk v5), `components/CausePeek.tsx` (jendela intip di HP dari Beranda, Donasi, Tersimpan, dan halaman penggalang; v3 sampai v5).
- **Komputer:** "Baca cerita" membuka cerita di atas halaman, `components/web/WebStory.tsx`; foto atau judul kartu membuka popup donasi, `components/web/WebCauseLinks.tsx`.
- **Cek:** Back kembali ke posisi semula, komentar donatur, sisa hari menurut zona waktu pembaca. `e2e/cause-donor-comments.spec.ts`.

## 7. Donasi dan tip
- **Sebutan:** layar bayar, popup donasi, Thank you, tip. **Rute:** `/donate/[id]`, `/donate/[id]/success`, `/organizer/[username]/tip`.
- **Berkas:** `components/screens/CauseV2DonationScreen.tsx`, `components/cause-v5/DonateScreen.tsx`, `components/cause/DonateTipSheet.tsx`, `components/screens/TipScreen.tsx`.
- **Komputer:** popup `components/web/WebQuickDonate.tsx`, bingkainya sudah menunggu di `/donate/ready` sebelum diklik (`lib/ui/ready-frame.ts`); untuk tamu `components/web/GuestDonate.tsx`.
- **Setelan:** mata uang menentukan nominal yang diketik (`lib/ui/useLocalAmount.ts`); yang terkirim tetap USDC persis.
- **Cek:** jalur uang (Prepare, Confirm, Reconcile), saldo kurang, rupiah dan dong yang panjang. `e2e/cause-v3-donate.spec.ts`, `e2e/web-quick-donate-fit.spec.ts`.

## 8. Buat dan kelola galang dana
- **Sebutan:** tombol plus, form Create, Manage. **Rute:** `/create`, `/create/live/[id]`, `/manage/[id]`. Daftarnya ada di Profil, tab Your causes (bagian 13); `/manage` mengalihkan ke sana.
- **Berkas:** `components/screens/PrototypeCreateCauseScreen.tsx`, `components/screens/CauseV2ManageScreen.tsx`, `components/screens/CauseV2EditScreen.tsx`, `components/cause-v5/ManageScreen.tsx`, `components/cause-v5/IncomeSend.tsx` (fee dan tip ke exchange), `components/cause-v5/CauseSettings.tsx` (tombol gerigi: jeda, sembunyikan, ubah, akhiri) dengan `components/cause-v5/CauseEdit.tsx`.
- **Komputer:** pratinjau di samping form `components/web/WebCreatePreview.tsx`.
- **Cek:** draf tidak hilang saat kembali, satu tombol Back, foto diperkecil di perangkat. Setelan v5: `e2e/cause-v5-settings.spec.ts`, `scripts/cause-v5-edit.test.mts`.
- **Admin:** semua cause, uangnya, tahan atau sembunyikan, dan riwayat tindakan di `admin.salapi.app/?section=causes` (`lib/admin-causes-view.ts`, dibaca `lib/server/adminCauses.ts`, ditulis `lib/server/causeControls.ts`); laporan, ulasan, dan komentar di sebelahnya. `scripts/admin-causes.test.mts`.

## 9. Disaster Vault
- **Sebutan:** Vault, celengan babi, dana bencana. **Rute:** `/vault`, `/vault/contribute`, `/vault/success/[id]`, `/vault/aid-groups/[slug]`.
- **Berkas:** `components/screens/TransparencyScreen.tsx`, `components/DisasterControls.tsx`, `components/DisasterPartnersV4.tsx` (khusus penjaga dan mitra), `components/vault/DisasterShowcase.tsx`.
- **Komputer:** `components/web/WebVault.tsx`, popup kontribusi `components/web/WebContribute.tsx`.
- **Setelan:** sedang dinonaktifkan lewat `VAULT_HIDDEN` di `lib/vault-key.ts` (disembunyikan 24 Des 2026, dinonaktifkan penuh 2 Jan 2027; `false` menyalakannya lagi). Rute Vault, `/transparency`, dan `/ngo/[id]` pindah ke `/causes` (`proxy.ts` dan halamannya), kontribusi baru ditolak server, dan bagian 1% ditulis "Disaster relief". Penjaga, mitra, aksi pencairan, dan data publiknya ikut ditutup (`lib/server/vaultShown.ts`); pencatat riwayat jalan sekali sehari, dan resi lama di `/vault/success/[id]` tetap terbuka.
- **Cek:** saldo dan sumbangan terbaru bergerak sesudah ada donasi, pesan saat jaringan gagal. `e2e/vault-tabs.spec.ts`, `e2e/disaster.spec.ts` (di server lokal memakai cookie pembuka dari `playwright.config.ts`), `e2e/vault-hidden.spec.ts` (tanpa cookie), `scripts/vault-hidden.test.mts`.

## 10. Aktivitas dan resi
- **Sebutan:** riwayat, History, bukti transaksi, resi. **Rute:** `/activity`, `/activity/[id]`.
- **Berkas:** `components/screens/ActivityScreen.tsx`, `components/screens/ActivityDiary.tsx` (satu daftar rapi di HP: kartu per hari, baris seragam), `components/screens/TransferActivityDetail.tsx` (resi), `components/screens/ReceiptPosterSheet.tsx` (gambar untuk dibagikan).
- **Komputer:** `components/web/WebActivity.tsx` (ringkasan bulan, tabel, dan History orang yang dipilih), `components/web/WebActivityCause.tsx` (kartu, donasi, dan bukti cause v3 sampai v5 dari donasi yang dipilih).
- **Cek:** hari dan jam menurut zona waktu pembaca (`lib/time-zone.ts`), total bulan sama dengan jumlah barisnya, tip cause v3/v4 menyatu dengan donasinya hanya kalau pasti (`foldGiftTipRows` di `lib/wallet-activity.ts`). `scripts/activity-diary.test.mts`, `e2e/wallet-activity.spec.ts`, `e2e/wallet-activity-live.spec.ts`.

## 11. Kirim dan terima
- **Sebutan:** Send, transfer lewat @username, QR. **Rute:** `/send`, `/send/success/[id]`, `/receive`.
- **Berkas:** `components/screens/SendScreen.tsx`, `components/screens/ReceiveScreen.tsx`, `components/wallet/TransferShareSheet.tsx`.
- **Komputer:** panel samping `components/web/WebSendPreview.tsx`.
- **Cek:** jalur uang, username lama, penerima yang belum bisa menerima USDC. `e2e/send-usdc.spec.ts`, `e2e/receive.spec.ts`.

## 12. Isi saldo dan tarik dana
- **Sebutan:** Top up, Add money, Withdraw, ramp, mitra uji. **Rute:** `/topup`, `/withdraw`, `/withdraw/success/[id]`, status pesanan di `/topup/order/[id]` dan `/withdraw/order/[id]`.
- **Berkas:** `components/screens/TopUpScreen.tsx`, `components/screens/UsdcFaucetScreen.tsx`, `components/screens/WithdrawScreen.tsx`, `components/screens/UsdcWithdrawScreen.tsx`.
- **Mata uang lokal (simulasi Testnet dengan Stellar test anchor):** `components/ramp/RampStart.tsx` (pilih mata uang, jumlah, cara), `components/ramp/RampOrderScreen.tsx` (status), `components/ramp/RampParts.tsx`, teks `lib/i18n/ramp.ts`. Server: `app/ramp-actions.ts`, `lib/server/rampOrders.ts` (pesanan dan satu-satunya pembayaran), `lib/server/rampAnchor.ts` (percakapan dengan mitra). USDC yang dikembalikan mitra dibuktikan di Horizon lewat memo order oleh `readReturn` dan hanya tampil di halaman order; penarikan yang gagal sesudah USDC keluar bisa dibuka lagi dari `/withdraw` selama 14 hari.
- **Setelan:** `SALAPI_RAMP` (`lib/server/rampRollout.ts`): `off` memakai layar lama, `preview` hanya pemilik, `default` semua orang.
- **Admin:** daftar pesanan di `admin.salapi.app/?section=ramp` (`lib/admin-ramp.ts`, `lib/server/adminRamp.ts`); yang macet lebih dari 30 menit atau gagal disebut di digest harian.
- **Cek:** semuanya Testnet, "Coming soon" tetap tidak bisa dipakai, pesanan yang sama terbuka lagi sesudah muat ulang, dan satu penarikan tidak pernah dibayar dua kali. `e2e/payment-channels.spec.ts`, `scripts/ramp-orders.test.mts`, `scripts/provider-demo-flow.test.mts`.
- **Uang Salapi (admin):** Ringkasan di `admin.salapi.app`, Fee masuk (`?section=fee-wallets`), dan Gas fee (`?section=gas-fee`): tampilannya `lib/admin-money-view.ts`, angkanya dari tabel `fee_ledger` (`lib/server/feeLedger.ts`), siapa yang dihitung di `isCounted` (`lib/admin-users.ts`): orang asli dan akun tim, termasuk admin; jenis tiap akun di `lib/server/accountSegments.ts`. Memindahkan USDC dari wallet fee: `lib/admin-fee-wallets.ts`, `lib/server/feeWalletMoves.ts`, tabel `fee_wallet_moves`. Daftar akun di `?section=users` (`lib/admin-view.ts`). `scripts/admin-money-view.test.mts`, `scripts/fee-ledger.test.mts`, `scripts/account-segments.test.mts`, `scripts/admin-fee-wallets.test.mts`.

## 13. Profil dan halaman penggalang
- **Sebutan:** tab Profil, You, profil publik, organizer. **Rute:** `/you`, `/organizer/[username]`, `/ngo/[id]`.
- **Berkas:** `components/YouProfile.tsx`, `components/YouTabs.tsx`, `components/screens/SettingsScreen.tsx` (isi `/you`), `components/screens/OrganizerProfileScreen.tsx`.
- **Your causes:** satu-satunya daftar kelola galang dana, `/you?tab=causes` (`YOUR_CAUSES_PATH` di `lib/ui/app-tabs.ts`). Kartu dan lembar uangnya `components/YourCauses.tsx`; daftar semua versi kontrak `lib/owned-causes.ts`; langkah berikutnya per keadaan hanya di `lib/owned-cause-step.ts`. Di preview lokal: `/you?causes=none|one|old|many`.
- **Followers, Following, Causes supported:** di `/you` ketiganya tombol; dua yang pertama membuka lembar `components/FollowListSheet.tsx`, yang ketiga membuka tab Supported. Namanya hanya untuk pemilik daftar (`readOwnFollowList` di `lib/server/organizerFollows.ts`); di profil publik tetap angka. Halaman uji: `/qa-your-causes?card=3,0`.
- **Riwayat uang per cause:** satu daftar `components/cause/CauseHistory.tsx` untuk tiga tempat: lembar Money and history, bagian Money by cause di tab Trust profil publik (`components/organizer/OrganizerMoney.tsx`), dan halaman cause v5. Isinya dari `lib/cause-history.ts` dan `lib/server/causeHistory.ts`; versi publiknya `/api/public/cause-history/[id]`, hanya uang yang sudah sampai dan fotonya. Tiap penarikan menyebut fee yang ikut keluar (`components/cause/WithdrawalFees.tsx`, juga di bawah Funds released halaman v2 sampai v4): angka yang tercatat di kontrak atau baris tersimpan, bukan hitungan persen. Gagal baca ditulis gagal dengan Try again, bukan "belum ada".
- **Cek:** yang terlihat orang lain sama dengan pilihan "Hanya kamu", foto profil, pengikut, yang butuh tindakan paling atas. `e2e/cause-organizer-profile.spec.ts`, `e2e/web-notifications-manage.spec.ts`, `e2e/you-people.spec.ts`.

## 14. Masuk, sambutan, dan username
- **Sebutan:** halaman welcome, Sign in, popup username, onboarding. **Rute:** `/signin`, `/username`, `/heard`.
- **Berkas:** `components/welcome/Welcome.tsx`, `components/welcome/WelcomeSheet.tsx`, `components/screens/SignInScreen.tsx` (tombol Google: `components/GoogleSignIn.tsx`; komputer: welcome yang sama lewat `components/web/WebSignIn.tsx`; kartu di `components/web/WebSignInStage.tsx` hanya untuk `/signin?email=1`), `components/UsernameOnboarding.tsx`. Popup username di Beranda: `components/UsernameOnHome.tsx` (kapan muncul), `components/UsernameHomeSheet.tsx`, dan `components/UsernameAtWork.tsx` (tampilannya). Komputer: `components/web/WebEntryCard.tsx`.
- **Setelan:** masuk dengan email dan kata sandi (akun tim dan akun tes) ada di `/signin?email=1`, tidak ditautkan dari layar umum; cookie `salapi_welcome` menandai sambutan yang sudah dilihat (`lib/welcome.ts`); popup username paling banyak sekali dalam 24 jam (`lib/ui/username-ask.ts`), di preview lokal lewat `/app?username-popup` (tambah `--wait 8` di `npm run look`).
- **Cek:** kembali ke layar asal sesudah masuk, akun baru dan akun lama. `e2e/signin.spec.ts`, `e2e/signin-web.spec.ts` (komputer), `e2e/google-signin-own-domain-desktop.spec.ts`, `e2e/welcome.spec.ts`, `e2e/username-onboarding.spec.ts`.

## 15. Landing, kartu pembaruan, dan yang baru
- **Sebutan:** halaman promosi, Try the App, kartu update, What's new, lonceng. **Rute:** `/landing`, `/notifications`.
- **Berkas:** `public/landing/index.html` (dua panel, komik, dan tanya jawab; gerakannya di `public/landing/comic.js`, terjemahannya di `public/landing/comic-words.js`), `components/AppShell.tsx` (kartu pembaruan), `components/WhatsNewSheet.tsx`, `components/WhatsNewHistory.tsx` (riwayat dengan kalender), `lib/release-notes.ts` (isi catatan), `components/screens/NotificationsScreen.tsx`.
- **Cek:** di landing, kalimat, angka, dan dua panel muat di layar pertama, dan komik di bawahnya tidak melebar ke samping. Kartu pembaruan tidak menggeser Beranda. `e2e/landing-hero.spec.ts`, `e2e/whats-new.spec.ts`.

**Sedang disembunyikan:** layar ajak teman (`/you/invite`, `/you/referrals`) lewat `REFERRAL_HIDDEN` di `lib/referral.ts` (PR 681), Disaster Vault lewat `VAULT_HIDDEN` di `lib/vault-key.ts` (bagian 9), dan Arisan untuk ruang baru.

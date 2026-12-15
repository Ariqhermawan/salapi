# Salapi Android (TWA)

Proyek Android yang membungkus salapi.app sebagai Trusted Web Activity untuk Google Play. Dibuat pada 16 Desember 2026 dengan Bubblewrap 1.28.1 (`npx @bubblewrap/cli@1.28.1`). Isinya hanya shell Android, sedangkan seluruh app tetap berasal dari salapi.app.

Folder ini tidak memengaruhi Production. `web/vercel.json` hanya men-deploy perubahan di `web/`, dan CI tidak mem-build folder ini.

## Isi

| Berkas | Isi |
|---|---|
| `twa-manifest.json` | Sumber kebenaran proyek. Ubah setelan di sini, lalu generate ulang (lihat di bawah). |
| `app/`, `build.gradle`, `settings.gradle`, `gradle/` | Proyek Android hasil generate: targetSdk 36 (syarat Play untuk app baru sejak 31 Agustus 2026), minSdk 24, androidbrowserhelper 2.8.0. |
| `manifest-checksum.txt` | Dipakai Bubblewrap untuk mendeteksi perubahan `twa-manifest.json`. |

Setelan penting di `twa-manifest.json`:
- **`packageId: app.salapi`**, dikonfirmasi Ariq pada 16 Desember 2026. Package name permanen setelah upload pertama ke Play, jadi jangan diubah.
- **`startUrl: /app`**, scope `https://salapi.app/`, `display: standalone`, `orientation: portrait`.
- **`fallbackType: customtabs`**, bukan `webview`. Google memblokir login OAuth di WebView.
- **`enableNotifications: false`**. Salapi tidak memakai Web Push.
- **Warna splash dan bar** mengikuti token Light (`#f7f7f7`) dan Dark (`#171717`) app.
- **`signingKey.path`** menunjuk ke `C:\Users\Lenovo\salapi-keys\salapi-upload.keystore` di mesin Ariq. Kunci tidak pernah masuk repo. Di mesin lain, ubah path ini secara lokal dan jangan commit perubahannya.

Draf materi listing Play (teks, Data safety, grafis, screenshot) dan dokumen kesiapan disimpan di luar repo, di `C:\Users\Lenovo\salapi-twa\` milik Ariq.

## Build lokal untuk uji (tanpa kunci rilis)

Jalankan dari root repo:

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.19.10-hotspot"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
cd android
.\gradlew.bat assembleDebug bundleRelease
```

Hasilnya:
- `app\build\outputs\apk\debug\app-debug.apk`, ditandatangani debug key standar Android;
- `app\build\outputs\bundle\release\app-release.aab`, belum ditandatangani.

Folder build diabaikan git. Kalau checkout ada di OneDrive, jalankan `.\gradlew.bat clean` setelah selesai supaya hasil build (sekitar 100 MB) tidak ikut tersinkron.

Kalau `twa-manifest.json` diubah, generate ulang dari folder ini, lalu commit hasilnya:

```powershell
npx -y @bubblewrap/cli@1.28.1 update --skipVersionUpgrade --manifest=./twa-manifest.json
```

## Build rilis (dikerjakan Ariq)

1. **Buat upload key sekali saja**, di luar repo dan di luar OneDrive. Simpan password di password manager, dan simpan cadangan berkasnya.

   ```powershell
   New-Item -ItemType Directory -Force C:\Users\Lenovo\salapi-keys
   & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -v -keystore C:\Users\Lenovo\salapi-keys\salapi-upload.keystore -alias salapi-upload -keyalg RSA -keysize 2048 -validity 10000
   ```

2. **Pakai Play App Signing** (default untuk app baru). Google menyimpan kunci app signing. Berkas di atas hanya upload key, dan kalau hilang bisa di-reset lewat Play support.

3. **Build AAB bertanda tangan.** Bubblewrap akan meminta password keystore dan key.

   ```powershell
   npx -y @bubblewrap/cli@1.28.1 build --skipPwaValidation
   ```

   Hasilnya `app-release-bundle.aab` untuk diunggah dan `app-release-signed.apk` untuk dipasang langsung saat uji. Keduanya diabaikan git.

4. **Naikkan `appVersionCode`** di `twa-manifest.json` setiap kali mengunggah AAB baru, lalu commit.

5. **Isi fingerprint untuk assetlinks.** Setelah AAB pertama diunggah, salin SHA-256 dari Play Console › Test and release › App integrity › App signing key certificate. Fingerprint upload key bisa dilihat dengan perintah berikut:

   ```powershell
   & "$env:JAVA_HOME\bin\keytool.exe" -list -v -keystore C:\Users\Lenovo\salapi-keys\salapi-upload.keystore -alias salapi-upload
   ```

   Keduanya diisi ke `web/public/.well-known/assetlinks.json` (PR #448). Tanpa itu, app menampilkan bar URL Chrome.

## Uji di emulator

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd SalapiAudit20261006Api36 -read-only -no-snapshot-save
& $adb install -r app\build\outputs\apk\debug\app-debug.apk
& $adb shell am start -n app.salapi/.LauncherActivity
```

Selama assetlinks belum live, app tampil dengan bar URL.

Untuk melihat mode layar penuh di emulator saja, jalankan Chrome dengan flag uji `--disable-digital-asset-link-verification-for-url=https://salapi.app`. Caranya lewat `/data/local/tmp/chrome-command-line` dan `adb shell am set-debug-app --persistent com.android.chrome`. Jangan pakai cara ini di HP pribadi.

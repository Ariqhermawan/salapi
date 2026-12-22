# Data kampanye Testnet (Circles QA)

Data lama dari katalog Circles yang sudah ditutup. Dipindahkan dari `CLAUDE.md` §3.9 pada 23 Desember 2026.

- **Katalog Circles ditutup di Production sejak 2 Desember 2026 (keputusan owner).** `/circles`, semua `/circles/*`, dan `/campaigns` tanpa `id`/`mode=testnet`/`mode=recurring` di-redirect ke `/causes`; hanya `NEXT_PUBLIC_LOCAL_PREVIEW=1` yang masih merender katalog contoh. Kampanye D4 QA yang terhubung tetap bisa dibuka di `/campaigns?id=N`. Tabel `circles_testnet_campaigns` dan datanya tidak dihapus. Poin di bawah menjelaskan data lama itu.
- Cause contoh di katalog bisa menerima donasi XLM Testnet lewat kampanye D4 yang dihubungkan di tabel `circles_testnet_campaigns`. Judul on-chain-nya selalu `QA Circles: <slug>` dan tidak bisa diubah.
- **UI tidak boleh menampilkan judul on-chain itu.** Setiap layar yang menampilkan kampanye yang terhubung harus memakai judul dan foto cause dari mapping yang terverifikasi (`circleLinks`), bukan dari pencocokan judul.
- Kampanye baru dibuat dengan `web/scripts/qa-circles-wallets.mts` (5 wallet per organizer, didanai Friendbot) dan `web/scripts/qa-circles-provision.mts` dengan `circleSlugs`. Satu set wallet per organizer, jangan satu wallet untuk beberapa organizer.
- Slug baru butuh migrasi yang memperluas check constraint `circle_slug` sebelum baris mapping bisa dimasukkan. Masukkan mapping setelah kode yang mengenal slug itu live.
- Batch transaksi Testnet (donasi massal, akun fixture) butuh izin Ariq, manifest yang dibekukan, satu penulis, dan berhenti total kalau ada hasil yang tidak jelas.

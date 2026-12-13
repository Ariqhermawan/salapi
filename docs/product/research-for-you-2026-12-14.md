# Riset: rekomendasi "Untukmu" Salapi

*14 Desember 2026. Disusun dari tiga jalur riset paralel (platform besar, platform donasi + privasi, implementasi GitHub) ditambah data salapi.app, sekitar 45 sumber primer.*

Label bukti:

| Label | Artinya |
|---|---|
| **[Sumber]** | dibaca langsung di sumbernya |
| **[Cuplikan]** | hanya dari cuplikan hasil pencarian |
| **[Data Salapi]** | dari kode atau API live |
| **[Inferensi]** | kesimpulan saya |
| **[Rekomendasi]** | usulan |

## Ringkasan

1. **Data Salapi masih terlalu kecil untuk feed ala TikTok.** [Data Salapi]
   - Ada 12 cause terbuka di 6 kategori, masing-masing kategori hanya 2 cause.
   - Ke-12 cause dibuat oleh 12 penggalang dana yang berbeda.
   - Donaturnya 3 sampai 13 per cause, total 70 pasangan donatur dan cause.

   Akibatnya, "lebih banyak yang mirip B" hari ini paling banyak hanya menghasilkan satu cause lain di kategori yang sama. Pola "orang yang bantu B juga bantu C" (co-donation) datanya masih terlalu jarang untuk diandalkan.
2. **Yang ditiru dari platform besar adalah aturannya, bukan modelnya.** [Sumber] X, Instagram, TikTok, dan YouTube memasang aturan eksplisit di atas skor relevansi:
   - diskon untuk penulis yang berulang;
   - larangan dua item mirip berturut-turut;
   - slot eksplorasi;
   - dorongan untuk item baru.

   Justru aturan ini yang paling mudah dipakai di katalog kecil.
3. **Platform donasi jarang mempersonalisasi feed.** [Sumber] GoFundMe, DonorsChoose, dan GlobalGiving bersandar pada kategori, lokasi, kurasi, dan urgensi. Yang mempersonalisasi feed hanya JustGiving dan Kickstarter, dan JustGiving menyebutnya profiling dengan opsi berhenti.
4. **Rekomendasi:** bangun "Untukmu v1" berbasis aturan di TypeScript. [Rekomendasi]
   - Tanpa ML, tanpa library baru, tanpa migrasi.
   - Porsi personal naik sesuai jumlah donasi pengguna.
   - Kategori yang berulang didiskon.
   - Satu dari empat kartu untuk cause yang belum banyak dibantu.
   - Setiap kartu diberi label alasan, dan ada tombol "Urutan umum".

   Collaborative filtering (CF) dan bandit ditunda sampai datanya cukup.

## 1. Cara platform besar menyeimbangkan "yang kamu suka" dan "hal baru"

### X (Twitter)

- **Asal post.** [Sumber] Sekitar 50% berasal dari akun yang kamu follow. Sisanya dari luar jaringan (SimClusters, RealGraph, TwHIN, UTEG), dan skornya dikali 0,75. Sumber: [README](https://github.com/twitter/the-algorithm), `OONTweetScalingScorer.scala`.
- **Diskon penulis.** [Sumber] Post ke-n dari penulis yang sama dikali `0,75 × 0,5^n + 0,25`, jadi 1,0, lalu 0,625, lalu 0,44, dengan batas bawah 0,25. Sumber: `home-mixer/.../DiversityDiscountProvider.scala`.
- **"See fewer".** [Sumber] Skor penulis itu dikali 0,2, lalu pulih dalam 140 hari. Sumber: `FeedbackFatigueScorer.scala`.
- **Rilis xAI 2026.** [Sumber] Sumber: [xai-org/x-algorithm](https://github.com/xai-org/x-algorithm).
  - Satu post baru dari penulis kecil (umur kurang dari 2 jam, kurang dari 200 impresi) diangkat ke posisi 15. Pemilihnya Thompson sampling Beta(0,75 + like, 49,25 + view − like). Sumber: `author_cold_start.rs`.
  - Eksplorasi Plackett-Luce untuk 64 kandidat teratas ada di kode, tetapi default-nya mati.

### TikTok

Sumber: [newsroom #ForYou](https://newsroom.tiktok.com/en-us/how-tiktok-recommends-videos-for-you), [update Des 2021](https://newsroom.tiktok.com/an-update-on-our-work-to-safeguard-and-diversify-recommendations?lang=en), [transparency](https://www.tiktok.com/transparency/en-us/recommendation-system/). [Sumber]

- Tidak ada dua video berturut-turut dari creator atau sound yang sama.
- Video di luar minat sengaja diselipkan.
- Ada pemeriksaan kemiripan yang mengganti video yang terlalu mirip.
- Pengguna baru memilih kategori minat. Kalau dilewati, mereka mendapat feed populer.
- Paper Monolith ([arXiv 2209.07663](https://arxiv.org/abs/2209.07663)) membahas training real-time, bukan eksplorasi.
- Klaim "video baru diuji ke audiens kecil dulu" tidak ada di sumber resmi. **Belum terverifikasi.**

### Instagram (Explore dan Reels)

- **Seed account.** [Sumber] Explore dimulai dari akun yang pernah kamu like atau save, lalu mencari akun mirip lewat ig2vec + FAISS. Post dari penulis atau seed yang sama mendapat penalti yang makin berat ke bawah. Sumber: [Meta AI 2019](https://ai.meta.com/blog/powered-by-ai-instagrams-explore-recommender-system/).
- **Rerank akhir.** [Sumber] Memakai aturan bisnis, termasuk shuffle untuk diversity. Sumber: [Meta Engineering 2023](https://engineering.fb.com/2023/08/09/ml-applications/scaling-instagram-explore-recommendations-system/).
- **Asal konten.** [Sumber] Sebagian besar isi Explore datang dari akun yang tidak kamu follow. Sumber: [Instagram ranking explained](https://about.instagram.com/blog/announcements/instagram-ranking-explained/).

### YouTube

- **Umur contoh.** [Sumber] Fitur ini dipakai agar konten segar bisa naik, dan dibingkai sebagai exploration/exploitation. Sumber: [DNN 2016](https://research.google/pubs/deep-neural-networks-for-youtube-recommendations/).
- **Diversity.** [Sumber] Semua heuristik diversity yang diuji (batas per uploader, sliding window, penalti) merugi. DPP di 100 kandidat teratas menaikkan penonton puas 0,63% dan watch time 0,52%. Sumber: [DPP 2018](https://doi.org/10.1145/3269206.3272018).
- **Eksplorasi.** [Sumber] K′ item teratas diambil langsung, sisanya di-sample. ε-greedy dinilai tidak layak di skala YouTube. Sumber: [REINFORCE 2019](https://arxiv.org/abs/1812.02353).

### Pelajaran untuk Salapi

[Inferensi] Semua platform punya tiga lapis:

1. skor afinitas;
2. aturan diversity;
3. slot eksplorasi.

Di 12 sampai 30 cause, lapis kedua dan ketiga yang paling menentukan rasa "tidak itu-itu saja".

## 2. Dunia donasi: apa yang dipakai dan apa yang terbukti

### Platform

- **GoFundMe.** [Sumber] Discover memakai 18 kategori ditambah halaman editorial. Personalisasi yang diungkapkan hanya untuk nominal donasi (Intelligent Ask Amount), dengan opt-out. Sumber: [privacy](https://www.gofundme.com/c/privacy/data).
- **Kickstarter.** [Sumber] Rekomendasi dari riwayat backing dan browsing, ditambah "projects near you". Versi 2016 memakai co-backing. Sumber: [help](https://help.kickstarter.com/en-us/articles/16236664).
- **JustGiving.** [Sumber] Feed diurutkan dari like, klik, dan transaksi. Mereka menyebutnya profiling, menyatakan tidak ada "significant consequences", dan memberi opt-out. Sumber: [kebijakan ADM](https://www.justgiving.com/about/info/privacy-policy/automated-decision-making-v30).
- **DonorsChoose.** [Sumber] Urutan berdasarkan urgensi, kemiskinan, dan kedaluwarsa, plus filter "guru yang belum pernah didanai". Tidak ada feed personal. Sumber: [API](https://www.donorschoose.org/api/docs/project-listing/json-requests).
- **Kitabisa.** Data publik tentang feed personal tidak ditemukan.

### Riset

- **Donasi pertama paling berharga.** [Sumber] Satu donasi acak ke proyek Kickstarter menaikkan peluang dapat dana lanjutan dari 39% ke 70%. Sumber: [van de Rijt dkk., PNAS 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4024896). Artinya, paparan untuk cause yang masih sepi paling bernilai.
- **Optimasi total pendanaan.** [Cuplikan] Rekomendasi yang memaksimalkan total pendanaan menaikkan jumlah proyek terdanai 17% dalam simulasi DonorsChoose. Sumber: [Song, Li, Sahoo 2022](https://ideas.repec.org/a/inm/ormnsc/v68y2022i1p355-375.html).
- **Alasan donatur kembali.** [Sumber] Kabar dari penerima dan laporan dampak, bukan rekomendasi. Sumber: [Althoff & Leskovec 2015](https://arxiv.org/abs/1503.02729).
- **Biaya pengingat.** [Sumber] Pengingat berulang menaikkan donasi sekaligus unsubscribe, dan manfaatnya terlihat 10 kali lebih besar kalau biaya itu diabaikan. Sumber: [Damgaard & Gravert 2018](https://econpapers.repec.org/RePEc:eee:pubeco:v:157:y:2018:i:c:p:15-26).
- **Keadilan untuk penerima kecil.** [Sumber] Re-ranking yang adil menambah cakupan penerima kecil dengan sedikit pengorbanan akurasi. Sumber: [Burke 2017](https://arxiv.org/abs/1707.00093), [Liu & Burke 2018](https://arxiv.org/abs/1809.02921). Kiva menguji slate khusus untuk pinjaman yang kurang dana tanpa menurunkan KPI. [Cuplikan]

## 3. Privasi dan etika

**UU PDP** [Sumber] ([pasal.id](https://pasal.id/peraturan/uu/uu-no-27-tahun-2022/pasal-4))

- **Pasal 4:** data spesifik mencakup kesehatan dan **data keuangan pribadi**, sedangkan agama termasuk data umum. Riwayat donasi kemungkinan besar termasuk data keuangan pribadi. [Inferensi]
- **Pasal 10:** hak menolak profiling hanya berlaku bila ada akibat hukum atau dampak signifikan. Feed rekomendasi kemungkinan besar tidak sampai ke ambang itu. [Inferensi]
- **Pasal 34:** DPIA wajib untuk data spesifik dan penskoran sistematis, jadi DPIA singkat diperlukan. [Inferensi]

**Data Privacy Act Filipina** [Sumber] ([RA 10173](https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html))

- Kesehatan, agama, dan politik termasuk data sensitif.
- Pengguna berhak mendapat informasi tentang proses otomatis.

**DSA (UE), dipakai sebagai acuan desain, tidak wajib bagi Salapi** [Sumber]

- Art. 27: jelaskan parameter utama urutan.
- Art. 38: sediakan satu opsi tanpa profiling.
- Art. 25: tidak boleh ada antarmuka yang menyesatkan.

**Penjelasan di UI** [Sumber]

- Penjelasan berbasis alasan nyata ("karena kamu bantu X") membantu pengguna menilai dengan tepat. Sumber: [Bilgic & Mooney 2005](https://www.cs.utexas.edu/~ai-lab/pub-view.php?PubID=51494).
- Pengguna cenderung mengira semuanya murni personal, jadi tujuan keadilan perlu diungkapkan. Sumber: [Sonboli dkk. 2021](https://arxiv.org/abs/2103.08786).

## 4. Implementasi open-source yang relevan

| Pola | Sumber | Cocok untuk Salapi |
|---|---|---|
| ItemCF murni SQL: `sim(i,j) = co_donor(i,j) / sqrt(donor(i) × donor(j))` | [blog Vonng](https://blog.vonng.com/en/pg/pg-recsys/) | Ya, untuk tahap 2. Cukup satu SQL function. Beri penyusutan agar satu donatur bersama tidak langsung menghasilkan kemiripan 1. |
| Blend bertahap: porsi personal 20% (user dingin), 50% (hangat), 80% (aktif). Sisanya dari populer, sedang naik, dan discovery. Maksimal 3 item per penulis. | [graze-social/personalization](https://github.com/graze-social/personalization) (Rust, Apache-2.0, aktif Des 2026) | Ya. Polanya bisa diport sekitar 40 baris TS. |
| Diskon diversity dan eksplorasi Plackett-Luce | [xai-org/x-algorithm](https://github.com/xai-org/x-algorithm) (Apache-2.0) | Ya, rumusnya saja. Kode X lama berlisensi AGPL, jadi jangan disalin. |
| MMR | [langchainjs `maximalMarginalRelevance`](https://github.com/langchain-ai/langchainjs) | Opsional. Sekitar 40 baris tanpa dependency. |
| Gorse, ger, recommendationRaccoon, RecDB, PostgresML | | Tidak cocok: terlalu berat, sudah mati, atau tidak bisa di Supabase. |

## 5. Usulan untuk Salapi

### Tahap 1: "Untukmu v1" (tanpa migrasi, satu PR) [Rekomendasi]

**Sinyal yang sudah tersimpan** [Data Salapi]

- Donasi terkonfirmasi milik pengguna di `cause_campaign_v2_operations` (`owner_id`).
- Follow penggalang dana di `organizer_follows`.
- Kategori dan lokasi cause dari katalog.

**Langkah**

1. **Afinitas per cause.**
   - Naik bila kategorinya sama dengan cause yang pernah kamu bantu. Donasi yang lebih baru lebih berat, dan bobotnya separuh setiap 30 hari.
   - Naik bila penggalang danamu di-follow.
   - Naik sedikit bila negaranya sama.
2. **Skor dasar.** Skor Trending yang sudah ada (PR #421), ditambah dorongan untuk cause yang donaturnya masih sedikit.
3. **Porsi personal.** Tidak pernah 100%.

   | Jumlah donasi pengguna | Porsi personal |
   |---|---|
   | 0 | 0% (urutan seperti sekarang) |
   | 1 sampai 2 | sekitar 40% |
   | 3 atau lebih | sekitar 70% |

4. **Diversity.**
   - Kategori yang berulang dikali 1,0, lalu 0,625, lalu 0,44, dengan batas bawah 0,25 (rumus X).
   - Tidak ada dua kartu berturut-turut dari kategori yang sama (aturan TikTok).
   - Cause yang sudah kamu bantu turun ke bawah, tidak dihilangkan.
5. **Eksplorasi.**
   - Satu dari setiap empat kartu diisi cause dengan donatur paling sedikit atau yang paling baru, dengan label "Belum banyak yang bantu".
   - Urutannya diacak dengan seed per pengguna per hari, jadi stabil sepanjang hari dan tidak lompat saat dibuka ulang.
6. **Penjelasan.** Kartu personal diberi label "Karena kamu bantu {judul}".
7. **Tombol "Urutan umum"** untuk kembali ke urutan yang sama bagi semua orang.
8. **Privasi.**
   - Feed dihitung di server hanya dari data pengguna itu sendiri, dan tidak tampil ke orang lain.
   - Tidak ada tabel baru.
   - Kebijakan privasi ditambah satu paragraf, dan DPIA singkat dicatat.

### Tahap 2: setelah sekitar 50 cause atau 1.000 donasi [Rekomendasi]

- **Catat impresi** (cause, posisi, jenis slot) supaya tingkat donasi per slot bisa diukur. Ini butuh tabel baru, jadi migrasinya ditanyakan dulu.
- **ItemCF dalam SQL** dengan minimal 3 donatur bersama. Ambang ini juga mencegah orang menebak donasi seseorang. [Inferensi]
- **Thompson sampling** untuk memilih isi slot eksplorasi.

### Yang sengaja tidak dibuat [Inferensi]

- ML, embedding, dan pgvector: datanya terlalu kecil.
- Push atau pengingat otomatis berbasis rekomendasi: ada bukti unsubscribe.
- Profil minat agama atau kesehatan: sensitif di Filipina.

## 6. Keputusan Ariq

1. **Tempat tampil.** Rekomendasi saya: daftar Causes ("Semua cause") diurutkan sebagai "Untukmu" untuk pengguna yang pernah berdonasi. Tiga kartu Home (Trending, New, Almost there) tetap publik, sesuai aturan PR #421.
2. **Porsi eksplorasi.** Rekomendasi saya 1 dari 4 kartu.
3. **Tombol "Urutan umum"**: ya atau tidak.
4. **Kebijakan privasi**: tambah satu paragraf tentang urutan personal.

## Batas riset

- Blog X 2023 tidak bisa dibuka (403).
- System card Reels tidak ditemukan (404).
- Situs NPC Filipina tidak bisa dibuka (403); panduan profiling NPC hanya dari cuplikan.
- Data publik Kitabisa tidak ditemukan.
- Klaim "audiens kecil dulu" TikTok belum terverifikasi.
- Parameter aktif X di Production tidak dipublikasikan.
- Data Salapi dibaca dari `/api/public/cause-campaign-v3/catalog` pada 14 Desember 2026.

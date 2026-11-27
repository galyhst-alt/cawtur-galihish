# CAWTUR Chess

CAWTUR adalah aplikasi catur Vite yang mempertahankan antarmuka Dark Gold, Chess.js, dan Stockfish 19. Build statis dapat berjalan tanpa akun; Supabase mengaktifkan identitas cloud, sedangkan endpoint server diperlukan untuk rating global terverifikasi.

## Menjalankan lokal

Persyaratan: Node.js 20 atau lebih baru dan npm.

```bash
npm install
npm run dev
```

Build produksi dan pratinjau lokal:

```bash
npm test
npm run build
npm run preview
```

`npm run build` menulis situs ke `dist/`.

## Stockfish

- Beginner sampai Hard memakai engine lite single-threaded.
- Expert, Maximum, dan Developer memakai engine penuh single-threaded ketika diperlukan.
- Desktop dan browser ponsel memakai Web Worker. Tidak perlu SharedArrayBuffer/cross-origin isolation.
- Pada deployment Vercel terhubung ke Supabase, AI/Developer menggunakan Stockfish server-side dan langkah browser diperiksa dengan Chess.js. Jika backend belum siap/gagal, fallback browser tetap memungkinkan bermain, tetapi pertandingan itu tidak memenuhi syarat leaderboard global.
- Engine penuh berukuran sekitar 99.17 MB (sekitar 94.5 MiB). Ia tidak dimuat saat landing page dibuka, tetapi Expert/Maximum offline dan Developer offline dapat mengunduhnya. Pemain di koneksi seluler sebaiknya memilih Beginner–Hard sampai file penuh selesai diunduh. File berada di `public/stockfish/` dan Vercel mengikutsertakannya dalam output statis. Ukurannya berada sangat dekat dengan batas file 100 MB Hobby, jadi keberhasilan deployment perlu dikonfirmasi di akun Vercel yang dipakai.
- Lisensi Stockfish GPL-3.0 tersedia di `public/stockfish/LICENSE.txt`.

## Mode permainan

- Chess.js menangani langkah legal, rokade, en passant, promosi, skak, skakmat, stalemate, repetisi dan kondisi remis.
- Ada enam tingkat AI. Developer menggunakan Skill Level 20, depth 24, maksimum waktu pencarian 5 detik.
- Developer Challenge mempertahankan countdown 10 detik.
- AI dan Developer memiliki jam 10 menit. Timeout disimpan sebagai riwayat lokal dan dapat dinilai global hanya jika sesi server berjalan sehingga backend dapat mengesahkan jam.
- Multiplayer lokal mendukung dua Guest ID dan username yang terpisah, dua rating Multiplayer global, serta kontrol waktu 5/10/15 menit. Setiap langkah perlu klaim terautentikasi dari Guest ID yang sesuai giliran dan divalidasi ulang di server.
- Satu perangkat tidak dapat membuktikan identitas fisik pemain atau mencegah kolusi. Perlindungan ini mengamankan integritas identitas akun, urutan langkah, jam berbasis waktu penerimaan server, penyimpanan hasil, dan pencegahan duplikasi; ini bukan anti-cheat untuk dua orang yang berbagi perangkat.
- Multiplayer lokal harus terhubung dengan Supabase untuk rating global. Jika konfigurasi/backend gagal, permainan tetap berjalan, tetapi hasilnya tidak diberi rating.
- Undo membatalkan langkah terakhir di Multiplayer lokal atau giliran manusia/engine di AI. Restart memulai sesi baru.
- Guest dapat bermain tanpa registrasi. Tanpa Supabase, guest ID dan statistik tersimpan di browser ini. Dengan Supabase Anonymous Auth, identitas cloud bertahan di browser yang sama.

## Menghubungkan Supabase

Jangan kirim atau tempel service-role key ke chat, source frontend, atau variabel `VITE_`.

1. Buat proyek Supabase baru/kosong, lalu di Authentication aktifkan **Anonymous Sign-Ins**. Jangan terapkan skema ini langsung ke database lama yang memiliki rating Guest versi token tanpa backup/review terlebih dahulu; identitas legacy tidak dapat dipetakan aman otomatis ke Supabase Auth. Aplikasi saat ini belum memiliki widget CAPTCHA, jadi CAPTCHA Supabase jangan diaktifkan sebelum widget dan token callback ditambahkan ke UI.
2. Jalankan seluruh isi `supabase/schema.sql` di Supabase SQL Editor. Skrip dapat dijalankan ulang dan perubahan baru menambah kolom/fungsi. Pada database lama, baris pertandingan/rating tetap disimpan; delta historis yang belum pernah dicatat akan bernilai `0`. Kolom sesi baru memiliki default untuk sesi lama. Tidak ada reset atau penghapusan data rating.
3. Di Authentication → URL Configuration, tambahkan alamat lokal dan domain publik ke daftar redirect URL, misalnya `http://localhost:5173/**` dan domain CAWTUR Anda.
4. Salin `.env.example` menjadi `.env`. Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` menggunakan URL proyek dan publishable/anon key Supabase. Nilai yang diawali `VITE_` memang tersedia di browser; jangan masukkan secret.
5. Buat secret penandatanganan lokal, unik untuk CAWTUR, sekurangnya 32 karakter. Contoh PowerShell:

   ```powershell
   $secret = node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

   Simpan hasilnya langsung di pengelola environment Vercel dan set nilai yang sama sebagai secret Edge Function bernama `CAWTUR_MOVE_SIGNING_SECRET`. Jangan kirim nilainya ke chat atau commit ke Git. Untuk CLI Supabase di PowerShell, gunakan `supabase secrets set CAWTUR_MOVE_SIGNING_SECRET=$secret`.
6. Deploy function dari root proyek menggunakan Supabase CLI yang sudah login:

   ```bash
   supabase functions deploy submit-match
   supabase secrets set CAWTUR_MOVE_SIGNING_SECRET=$secret
   ```

   Jangan mengirim `SUPABASE_SERVICE_ROLE_KEY` melalui chat atau menaruhnya pada frontend. Supabase menyediakan secret bawaan itu untuk Edge Functions. Function mengecek JWT, memutar ulang game, memverifikasi tanda tangan dan klaim langkah, lalu menulis hasil secara transaksional.
7. Untuk pemulihan guest lintas perangkat, buka Profile → **Link recovery email**, lalu konfirmasi emailnya. Ini opsional. Tanpa email tertaut, menghapus data browser/perangkat berarti identitas guest anonim tidak bisa dipulihkan.
8. Uji pertandingan lengkap dan seri, periksa kedua Guest ID pada Multiplayer leaderboard, lalu kirim ulang request dengan ID pertandingan yang sama dan pastikan tidak menambah game/rating kedua kali. Timeout harus menunggu sampai clock server terpakai.

## Keamanan rating

- Browser tidak memiliki akses tulis langsung ke rating atau tabel pertandingan.
- Edge Function memverifikasi langkah lokal dengan Chess.js, giliran, sesi dua Guest ID, tanda tangan server, durasi berdasarkan waktu penerimaan server, posisi akhir, hasil terminal atau timeout, dan jumlah klaim. Hasil dua peserta disimpan pada satu pertandingan dan kedua rating Multiplayer diperbarui dalam satu transaksi ELO.
- API Vercel menjalankan Stockfish 19 di sisi server dan menandatangani sesi/move/finish dengan HMAC. Klaim database membatasi satu balasan engine untuk setiap ply per match, sehingga cabang balasan tidak bisa diminta berulang dan dipilih. Edge Function memverifikasi tanda tangan, urutan langkah, FEN, SAN, hasil, dan batas waktu, lalu menghitung hasil sendiri.
- ELO Developer, AI, dan Multiplayer tetap terpisah. ELO Multiplayer diubah hanya oleh transaksi SQL `apply_match_result`; UUID pertandingan unik mencegah pengiriman ulang. Riwayat menyimpan kedua Guest ID, hasil, langkah, dan delta rating.
- Setiap Guest dibatasi 40 sesi match dan 120 permintaan langkah engine per hari. Batas per akun tidak mencegah penyalahgunaan lewat pembuatan banyak anonymous identity; pembatasan tambahan/monitoring abuse produksi masih perlu ditetapkan.
- Ini memperkuat integritas tetapi bukan sistem anti-cheat sempurna. Pemain tetap dapat memakai engine eksternal untuk memilih langkah sendiri; server membuktikan langkah lawan adalah Stockfish dan hasil papan legal, bukan membuktikan manusia tidak curang.
- Untuk menjaga klaim satu balasan per ply, menggunakan Undo setelah sesi server dimulai membuat pertandingan itu lokal/tidak berperingkat global. Match tetap bisa diteruskan dengan engine browser dan tombol Undo tetap tersedia.
- Batas realistis Multiplayer lokal: satu browser menyimpan kedua sesi Anonymous Auth, sehingga orang yang mengendalikan perangkat dapat mengakses kedua token. Backend tidak dapat membuktikan dua manusia berbeda hadir. Batas pemakaian per akun juga tidak mencegah Sybil/akun anonim massal.

## Deploy Vercel

1. Push repository CAWTUR ini ke Git provider lalu import repository yang sama ke Vercel (jangan membuat aplikasi/proyek baru dari source berbeda).
2. Framework preset: Vite. Build command `npm run build`; output directory `dist`. `vercel.json` sudah menetapkan konfigurasi ini dan menyertakan Stockfish full WASM pada function engine. API pertandingan lokal yang baru memakai `/api/match/local-start`, `/api/match/local-move`, dan `/api/match/local-finish`.
3. Di Project Settings → Environment Variables, masukkan empat nilai: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Masukkan `CAWTUR_MOVE_SIGNING_SECRET` yang sama seperti secret Edge Function. Jangan memasukkan service-role key ke Vercel frontend/environment `VITE_`.
4. Deploy Preview terlebih dahulu. Coba semua enam level; uji endpoint AI/Developer `/api/match/start`, `/api/match/engine`, `/api/match/finish`, lalu mainkan Local Multiplayer sampai selesai dan pastikan dua baris Multiplayer diperbarui. Uji seri, timeout, dan request duplikat. Lihat Vercel Function Logs dan browser Network/Console jika gagal.
5. Konfirmasi Vercel menerima `public/stockfish/stockfish-19-single.wasm` (99,169,054 bytes) pada paket yang dipakai. Jika unggahan menolak batas file, jangan menghapus engine dari source: pindahkan asset besar ke object storage/CDN yang Anda kontrol dan ubah URL worker agar melayani JS+WASM dari lokasi yang sama, atau pilih paket hosting dengan batas yang sesuai.
6. Tambahkan domain produksi ke Supabase redirect URL dan deploy production setelah Preview lulus.

Untuk local frontend tanpa backend terhubung, `npm run dev` tetap bisa digunakan tetapi AI/Developer berjalan lewat worker browser dan tidak menghasilkan rating global. Agar fungsi API Vercel juga berjalan lokal, pasang/login ke Vercel CLI, hubungkan repository dengan `vercel link`, isi server-side variables di `.env.local`, lalu jalankan `vercel dev`. Jangan taruh service-role key di `.env` frontend atau variabel `VITE_`.

## Batas verifikasi yang tersisa

Tanpa kredensial proyek, saya tidak dapat menerapkan SQL/function, memeriksa konfigurasi Auth live, melihat bundle hasil Vercel, menjalankan tes browser terhadap deployment, atau mengklaim leaderboard produksi aktif. Leaderboard hanya meminta data Supabase dan menampilkan status belum terhubung jika belum tersedia. Jangan menyebutnya siap publik sampai Preview dan verifikasi langsung berhasil.

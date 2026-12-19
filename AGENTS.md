# AGENTS.md WangiKiloan

Petunjuk perilaku untuk AI agent yang membantu anggota Kelompok 5.
Dokumen ini hanya aturan kerja agent. Isi teknis, rencana, kontrak, dan
skema ada di dokumen pemiliknya masing-masing, jangan mengulang atau
mengubah isinya dari sini. Bila aturan di sini bertentangan dengan
permintaan tugas berjalan, tanyakan dulu.

## Urutan baca sebelum bekerja

1. `README.md` — pengantar, konfigurasi produk, cara menjalankan.
2. `docs/architecture.md` — peta arsitektur dan keputusan teknis.
3. `docs/planning.md` — rencana iterasi dan pekerjaan berikutnya.
4. `frontend/README.md` — cara mengisi halaman, sebelum menyentuh frontend.
5. `docs/api.md` — kontrak endpoint, sebelum memanggil atau mengubah API.
6. `docs/skema-database.md` — skema, sebelum menyentuh tabel atau migrasi.
7. Berkas kode yang akan diubah beserta tetangganya, ikuti pola yang ada.

Desain acuan dan task tim ada di Figma Make dan board Notion Kelompok 5,
tautannya dibagikan Sahrul di luar repo. Jangan mengarang tautan.

## Batasan wajib

- Jangan menambah toggle fitur atau pilihan paket di UI. Fitur dipilih
  lewat konfigurasi sebelum deploy, lihat `README.md`.
- Jangan hardcode daftar menu di frontend. Menu diambil dari API, lihat
  `docs/architecture.md`.
- Jangan mengubah kontrak `docs/api.md` dan skema database tanpa
  persetujuan Sahrul. Bila halaman butuh field atau endpoint baru,
  laporkan kebutuhannya, jangan diam-diam mengubah backend.
- Jangan menambah Tailwind atau pustaka gaya lain. Jangan menyuruh
  memasang Go, Node.js, atau PostgreSQL di komputer pengembang, semua
  lewat Docker Compose.
- Jangan membuat skrip start host terpisah. Pengecekan `.env` berjalan
  di dalam Docker.
- `.env` jangan di-commit. Kata sandi, token, dan rahasia jangan ditulis
  di kode, dokumen, commit, atau chat.
- Perubahan sekecil yang diminta. Jangan merombak gaya, nama, atau
  berkas anggota lain di luar kebutuhan tugas.

## Aturan kerja tim

- Branch utama `DEVELOPMENT`, branch rilis `PRODUCTION`. Anggota wajib
  membuat branch baru dari `DEVELOPMENT` dan membuka pull request.
  Push langsung ke `DEVELOPMENT` dan `PRODUCTION` dilarang untuk
  anggota, hanya akun pemilik repo yang dikecualikan aturan GitHub.
- Migrasi baru berkas aditif bernomor urut berikutnya dengan bagian Up
  dan Down. Berkas migrasi yang sudah jalan tidak diedit.
- Seed harus idempotent dan tidak truncate atau menghapus data
  pengguna. Tabel spekulatif jangan dibuat.

## Aturan frontend

- Isi halaman menu di folder route-nya, jangan mengubah kerangka
  `components/AppShell.tsx` tanpa perlu dan tanpa persetujuan.
- Data diambil lewat proxy `/api/proxy/...`, token cookie httpOnly
  tidak dipegang browser. Rincian pemakaian ada di `frontend/README.md`.
  Jawaban 401 arahkan ke `/login`, galat `{"pesan": "..."}` tampilkan
  apa adanya.
- Pakai komponen bersama yang sudah ada, daftarnya di
  `frontend/README.md`. Pilihan memakai `Dropdown`, jangan `select`
  polos.
- Penamaan kode bahasa Inggris natural untuk komponen, berkas, fungsi,
  variabel, tipe, dan prop internal. Teks UI, label menu, path route,
  dan field kontrak API tetap bahasa Indonesia.
- Warna solid cenderung netral satu keluarga dengan logo navy dan
  cyan, dari token `app/globals.css`. Tanpa gradien dan glow pada
  permukaan UI dan tombol, gradien hanya logo dan ikon. Tanpa titik
  dekoratif di antara kata, tanpa em dash panjang, tanpa subtitle
  panjang di bawah judul.
- Animasi ikon menu on hover satu kali, menu aktif diam, pill selected
  simple slide tanpa rebound, overshoot, atau squash. Jangan mengubah
  animasi dan rasa perpindahan yang sudah dikunci ini.
- Tombol aksi per baris tabel wajib satu titik tiga vertikal yang
  membuka menu pilihan aksi baris itu, berlaku meskipun aksinya cuma
  satu, supaya tombol banyak tidak bentrok dan label panjang tidak
  turun ke bawah. Menu menutup saat klik di luar atau memilih, tidak
  terpotong tabel. Tombol utama halaman dan tombol formulir tetap
  tombol biasa.
- Format uang, tanggal, jam, dan berat kilogram mengikuti Indonesia,
  pakai fungsi format yang ada.
- Mobile bottom navbar empat menu pertama plus Lainnya. Tabel mobile
  tidak boleh overflow horizontal, sesuaikan kolom, kartu baris, atau
  gulir terkendali di dalam kartu.
- Setiap halaman menangani keadaan loading, kosong, dan error.

## Aturan backend dan data

- Total harga, diskon, potongan poin, ongkos, dan sisa tagihan selalu
  dihitung server, frontend tidak mengirim total.
- Status, tahap proses, dan metode pembayaran hanya nilai yang ada di
  kontrak `docs/api.md`, digating fitur paket.
- Tarif transaksi lama terkunci historis. Pengambilan ditolak bila
  tagihan belum lunas.

## Verifikasi sebelum selesai

Jangan mengklaim selesai tanpa bukti, sesuaikan dengan yang diubah:

- Frontend: `docker compose exec frontend npx tsc --noEmit` bersih,
  halaman dibuka sesudah login, menu tampil mengikuti paket dan peran.
- Backend: `docker compose exec backend go vet ./...` dan
  `docker compose exec backend go test ./...` lolos.
- Uji login peran terkait, minimal pemilik dan kasir di P3.
- Cek P3 lebih dulu, lalu P2 dan P1 membuktikan menu dan endpoint
  fitur di atasnya tidak bocor, kembalikan konfigurasi semula.
- Periksa desktop dan mobile, tabel tidak overflow, titik tiga aksi
  berfungsi.
- Laporkan berkas berubah, perintah uji, dan hasilnya apa adanya,
  termasuk yang gagal atau belum terverifikasi.

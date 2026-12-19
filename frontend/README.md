# Frontend WangiKiloan

Next.js, React, TypeScript, CSS kustom. Bukan Tailwind. Tampilan awal
diporting dari WangiKiloanDesign, mobile memakai bottom navbar.

## Menjalankan

Dari akar repo:

```bash
docker compose up --build -d
```

Frontend di http://localhost:3000, backend di http://localhost:8080.
Akun demo pemilik kata sandi demo1234.

## Mengisi halaman menu

Tiap menu punya folder route sendiri di `app/(app)/`, misalnya
`app/(app)/transaksi/page.tsx`. Isi halaman itu, jangan mengubah kerangka
di `components/Kerangka.tsx` tanpa perlu. Menu sidebar dan bottom navbar
dirender dari `GET /api/menu`, jadi jangan hardcode daftar menu di frontend.

Komponen bersama yang sudah ada:

- `components/HalamanKosong.tsx`: `KepalaHalaman` untuk judul dan aksi
  kanan, `KartuKosong` untuk kartu isi.
- `components/Ikon.tsx`: ikon dari nama ikon menu.
- `lib/format.ts`: `rupiah`, `tanggalIndonesia`, `tanggalJamIndonesia`,
  `beratKg`.

## Mengambil data

Token login tersimpan di cookie httpOnly, browser tidak memegang token.
Dari komponen client, panggil proxy:

```ts
const respons = await fetch("/api/proxy/transactions");
const data = await respons.json();
```

Proxy meneruskan ke backend `/api/transactions` dengan token dari cookie.
Path sesudah `/api/proxy/` sama persis dengan path endpoint di
`docs/api.md` tanpa awalan `/api/`. Query string dan badan JSON diteruskan
apa adanya. Jawaban 401 berarti sesi habis, arahkan ke `/login`.

## Aturan tampilan

Warna solid dari token di `app/globals.css`, tanpa gradien permukaan.
Sidebar desktop melayang, menu harian datar dan menu sekeluarga berkelompok
dropdown dari induk menu di API, tanpa separator. Mobile bottom navbar
berisi empat menu daun pertama dan Lainnya untuk sisanya dengan
pengelompokan yang sama. Format uang, tanggal, jam, dan berat mengikuti
Indonesia.

## Merasakan kecepatan aslinya

Mode pengembangan `next dev` tidak menjalankan prefetch dan mengompilasi
rute saat pertama dibuka, jadi perpindahan menu terasa lebih berat
daripada aslinya. Untuk menilai rasa produksi di lokal:

```bash
docker compose -f docker-compose.yml up --build -d
```

Perintah itu memakai berkas compose dasar saja tanpa override
pengembangan. Paket yang jalan tetap mengikuti `PRODUCT_CONFIG` di
`.env`. Kembali ke mode pengembangan dengan `docker compose up -d`.

## Dropdown pilihan

Pakai komponen `components/Dropdown.tsx` untuk pilihan seperti Cabang
Aktif, jangan `select` polos yang daftar pilihannya tidak bisa
distyling. Komponen menerima `label`, `nilai`, `pilihan` berisi
`{ nilai, label }`, dan `onPilih`. Klik luar dan Escape menutup,
panah atas bawah dan Enter memilih.

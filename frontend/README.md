# Frontend WangiKiloan

Cara mengisi halaman frontend. Aturan tampilan dan perilaku agent ada
di `AGENTS.md`, cara menjalankan sistem ada di `README.md` akar repo,
kontrak endpoint ada di `docs/api.md`.

## Mengisi halaman menu

Tiap menu punya folder route sendiri di `app/(app)/`, misalnya
`app/(app)/transaksi/page.tsx`. Isi halaman itu, jangan mengubah
kerangka `components/AppShell.tsx` tanpa perlu. Menu dirender dari
API, jangan hardcode daftar menu.

Komponen bersama:

- `components/EmptyPage.tsx`: `PageHeader` judul dan aksi kanan,
  `EmptyCard` kartu isi.
- `components/Dropdown.tsx`: pilihan dengan prop `label`, `value`,
  `options` berisi `{ value, label }`, dan `onSelect`. Klik luar dan
  Escape menutup, panah atas bawah dan Enter memilih. Jangan memakai
  `select` polos.
- `components/Combobox.tsx`: pilihan yang bisa diketik gaya Select2 untuk
  daftar panjang, prop sama seperti Dropdown ditambah `description` dan
  `searchText` per opsi. `emptyActionLabel` dan `onEmptyAction` menampilkan
  aksi di dropdown saat pencarian kosong, misalnya Tambah Pelanggan.
  Pakai ini, bukan input cari terpisah plus Dropdown.
- `components/Checkbox.tsx`: centang kustom dengan prop `checked`,
  `onChange`, `label`, dan `disabled` bila perlu. Jangan memakai
  checkbox bawaan HTML polos.
- `components/Icon.tsx`: ikon dari nama ikon menu.
- `lib/format.ts`: `formatRupiah`, `formatDate`, `formatDateTime`,
  `formatWeightKg`.

## Mengambil data

Dari komponen client panggil proxy, token cookie httpOnly diteruskan
proxy ke backend:

```ts
const response = await fetch("/api/proxy/transactions");
const data = await response.json();
```

Path sesudah `/api/proxy/` sama dengan path endpoint di `docs/api.md`
tanpa awalan `/api/`. Query string dan badan JSON diteruskan apa
adanya. Jawaban 401 arahkan ke `/login`.

## Merasakan kecepatan aslinya

Mode pengembangan `next dev` mengompilasi rute saat pertama dibuka
(sekitar 1 detik per menu, rute pertama lebih lama), jadi klik pertama
ke menu yang belum pernah dibuka terasa loading. Shell memanaskan rute
menu lain satu per satu di latar sesudah login, dan hover menu juga
mem-prefetch, tetapi sesudah berkas diubah rute terkait dikompilasi
ulang. Turbopack sudah diuji di proyek ini dan lebih lambat di dalam
Docker (rute pertama 14,6 detik lawan 8,2 detik webpack), jadi jangan
dinyalakan. Untuk menilai rasa produksi:

```bash
docker compose -f docker-compose.yml up --build -d
```

Paket tetap mengikuti `PRODUCT_CONFIG` di `.env`. Kembali ke mode
pengembangan dengan `docker compose up -d`.

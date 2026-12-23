-- Alamat pelanggan menjadi single source of truth di alamat_pelanggan.
-- Alamat singkat lama dipindah ke baris alamat utama bila belum ada alamat
-- aktif. Bila alamat terstruktur sudah ada tetapi teks singkat lama belum
-- terwakili, teks itu disimpan sebagai baris aktif non-utama agar tidak hilang.
-- +goose Up
INSERT INTO alamat_pelanggan
    (pelanggan_id, label, jalan, luar_wilayah, utama, aktif)
SELECT p.id,
       CASE WHEN EXISTS (
           SELECT 1 FROM alamat_pelanggan ap
           WHERE ap.pelanggan_id = p.id AND ap.aktif
       ) THEN 'Alamat singkat lama' ELSE 'Rumah' END,
       btrim(p.alamat),
       true,
       NOT EXISTS (
           SELECT 1 FROM alamat_pelanggan ap
           WHERE ap.pelanggan_id = p.id AND ap.aktif
       ),
       true
FROM pelanggan p
WHERE btrim(p.alamat) <> ''
  AND NOT EXISTS (
      SELECT 1 FROM alamat_pelanggan ap
      WHERE ap.pelanggan_id = p.id AND ap.aktif
        AND btrim(ap.jalan) = btrim(p.alamat)
  );
ALTER TABLE pelanggan DROP COLUMN alamat;
-- +goose Down
ALTER TABLE pelanggan ADD COLUMN alamat TEXT NOT NULL DEFAULT '';
UPDATE pelanggan p
SET alamat = COALESCE((
    SELECT ap.jalan FROM alamat_pelanggan ap
    WHERE ap.pelanggan_id = p.id AND ap.aktif
    ORDER BY ap.utama DESC, ap.diperbarui_pada DESC, ap.id DESC
    LIMIT 1
), '');

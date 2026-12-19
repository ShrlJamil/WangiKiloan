package core

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"strings"

	configloader "wangikiloan/backend/config-loader"
)

// SeedDemo mengisi data demo secara idempotent dengan upsert, tanpa
// menghapus data yang sudah ada. Isinya mengikuti konfigurasi produk
// sebatas data master; data fitur Lengkap tetap disiapkan agar demo
// berpindah paket tidak perlu seed ulang.
func SeedDemo(ctx context.Context, db *sql.DB, cfg configloader.Konfigurasi) error {
	kataSandi := os.Getenv("SEED_DEMO_PASSWORD")
	if kataSandi == "" {
		kataSandi = "demo1234"
	}
	hash, err := HashKataSandi(kataSandi)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var cabangID int64
	err = tx.QueryRowContext(ctx, `
		INSERT INTO cabang (kode_cabang, nama_cabang, alamat, nomor_telepon, desa_kode, kampung, rt, rw, kode_pos)
		VALUES ('PUSAT', 'WangiKiloan Pusat', 'Jl. Contoh No. 1', '081200000000', '32.78.01.1001', 'Yudanagara', '001', '002', '46121')
		ON CONFLICT (kode_cabang) DO UPDATE SET nama_cabang = EXCLUDED.nama_cabang,
		    desa_kode = COALESCE(cabang.desa_kode, EXCLUDED.desa_kode),
		    kampung = CASE WHEN cabang.kampung='' THEN EXCLUDED.kampung ELSE cabang.kampung END,
		    rt = CASE WHEN cabang.rt='' THEN EXCLUDED.rt ELSE cabang.rt END,
		    rw = CASE WHEN cabang.rw='' THEN EXCLUDED.rw ELSE cabang.rw END,
		    kode_pos = CASE WHEN cabang.kode_pos='' THEN EXCLUDED.kode_pos ELSE cabang.kode_pos END
		RETURNING id`).Scan(&cabangID)
	if err != nil {
		return fmt.Errorf("seed cabang: %w", err)
	}
	// Cabang kedua untuk demo Banyak Cabang.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO cabang (kode_cabang, nama_cabang, alamat, nomor_telepon)
		VALUES ('SGP', 'WangiKiloan Singaparna', 'Singaparna, Kabupaten Tasikmalaya', '081200000002')
		ON CONFLICT (kode_cabang) DO NOTHING`); err != nil {
		return fmt.Errorf("seed cabang kedua: %w", err)
	}

	// Kurir bukan peran login: baris pegawai penanggung jawab jadwal saja,
	// tanpa peran_pegawai. Admin cabang demo untuk menguji checklist.
	pegawai := []struct{ username, nama, jabatan, peran string }{
		{"pemilik", "Pemilik Laundry", "Pemilik", "PEMILIK"},
		{"admin", "Admin Cabang Laundry", "Admin Cabang", "ADMIN_CABANG"},
		{"kasir", "Kasir Laundry", "Kasir", "KASIR"},
		{"kurir", "Kurir Laundry", "Kurir", ""},
	}
	for _, p := range pegawai {
		var pegawaiID int64
		err = tx.QueryRowContext(ctx, `
			INSERT INTO pegawai (cabang_id, username, nama, jabatan, kata_sandi_hash)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (username) DO UPDATE
			SET cabang_id = EXCLUDED.cabang_id, nama = EXCLUDED.nama,
			    jabatan = EXCLUDED.jabatan,
			    kata_sandi_hash = EXCLUDED.kata_sandi_hash, status_aktif = true
			RETURNING id`,
			cabangID, p.username, p.nama, p.jabatan, hash).Scan(&pegawaiID)
		if err != nil {
			return fmt.Errorf("seed pegawai %s: %w", p.username, err)
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM peran_pegawai WHERE pegawai_id=$1`, pegawaiID); err != nil {
			return err
		}
		if p.peran != "" {
			if _, err := tx.ExecContext(ctx, `INSERT INTO peran_pegawai(pegawai_id,peran_kode) VALUES($1,$2)`,
				pegawaiID, p.peran); err != nil {
				return err
			}
		}
	}

	layanan := []struct {
		kode, nama, jenis string
		tarifPerKg        int64
		tarifPerItem      int64
		durasiJam         int
	}{
		{"KILOAN-REGULER", "Cuci Kiloan Reguler", "KILOAN", 7000, 0, 48},
		{"KILOAN-EKSPRES", "Cuci Kiloan Ekspres", "KILOAN", 12000, 0, 12},
		{"SETRIKA-SAJA", "Setrika Saja", "KILOAN", 4000, 0, 24},
		{"SATUAN-KEMEJA", "Cuci Satuan Kemeja", "SATUAN", 0, 8000, 24},
		{"SATUAN-SELIMUT", "Cuci Satuan Selimut", "SATUAN", 0, 15000, 48},
	}
	for _, l := range layanan {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO layanan (kode_layanan, nama_layanan, jenis_layanan, tarif_per_kg, tarif_per_item, durasi_jam)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (kode_layanan) DO UPDATE
			SET nama_layanan = EXCLUDED.nama_layanan, jenis_layanan = EXCLUDED.jenis_layanan,
			    tarif_per_kg = EXCLUDED.tarif_per_kg, tarif_per_item = EXCLUDED.tarif_per_item,
			    durasi_jam = EXCLUDED.durasi_jam, status_aktif = true`,
			l.kode, l.nama, l.jenis, l.tarifPerKg, l.tarifPerItem, l.durasiJam)
		if err != nil {
			return fmt.Errorf("seed layanan %s: %w", l.kode, err)
		}
	}

	pelanggan := []struct{ nama, telepon, alamat string }{
		{"Budi Santoso", "081200000001", "Jl. Contoh No. 1"},
		{"Siti Rahayu", "081200000003", "Jl. Contoh No. 3"},
	}
	for _, p := range pelanggan {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO pelanggan (nama, nomor_telepon, alamat)
			VALUES ($1, $2, $3)
			ON CONFLICT (nama, nomor_telepon) DO UPDATE SET alamat = EXCLUDED.alamat`,
			p.nama, p.telepon, p.alamat)
		if err != nil {
			return fmt.Errorf("seed pelanggan: %w", err)
		}
	}

	// Paket langganan demo: satu berbasis saldo rupiah, satu kuota kg.
	paket := []struct {
		nama              string
		harga, nilaiSaldo int64
		kuotaKg           float64
		masaBerlakuHari   int
	}{
		{"Paket Hemat Saldo", 60000, 70000, 0, 30},
		{"Paket Kuota 20 Kg", 120000, 0, 20, 30},
	}
	for _, p := range paket {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO paket_langganan (nama_paket, harga_paket, nilai_saldo, kuota_kg, masa_berlaku_hari)
			SELECT $1, $2, $3, $4, $5
			WHERE NOT EXISTS (SELECT 1 FROM paket_langganan WHERE nama_paket = $1)`,
			p.nama, p.harga, p.nilaiSaldo, p.kuotaKg, p.masaBerlakuHari); err != nil {
			return fmt.Errorf("seed paket langganan: %w", err)
		}
	}

	// Promo dan voucher demo HEMAT10, berlaku setahun sejak seed pertama.
	var promoID int64
	err = tx.QueryRowContext(ctx, `
		INSERT INTO promo (nama_promo, jenis_diskon, nilai_diskon, tanggal_mulai,
			tanggal_berakhir, batas_pemakaian, minimal_transaksi)
		SELECT 'Promo Hemat 10 Persen', 'PERSEN', 10, CURRENT_DATE,
			CURRENT_DATE + INTERVAL '365 days', 100, 20000
		WHERE NOT EXISTS (SELECT 1 FROM promo WHERE nama_promo = 'Promo Hemat 10 Persen')
		RETURNING id`).Scan(&promoID)
	if err == sql.ErrNoRows {
		err = tx.QueryRowContext(ctx,
			`SELECT id FROM promo WHERE nama_promo = 'Promo Hemat 10 Persen'`).Scan(&promoID)
	}
	if err != nil {
		return fmt.Errorf("seed promo: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO voucher (promo_id, kode_voucher) VALUES ($1, 'HEMAT10')
		ON CONFLICT (kode_voucher) DO NOTHING`, promoID); err != nil {
		return fmt.Errorf("seed voucher: %w", err)
	}

	// Stok bahan demo cabang pusat.
	stok := []struct {
		nama, satuan  string
		jumlah, batas float64
	}{
		{"Deterjen Cair", "liter", 20, 5},
		{"Pewangi", "liter", 8, 3},
		{"Plastik Kemasan", "pcs", 200, 50},
	}
	for _, s := range stok {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO stok_bahan (cabang_id, nama_bahan, satuan, jumlah_stok, batas_minimum)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (cabang_id, nama_bahan) DO NOTHING`,
			cabangID, s.nama, s.satuan, s.jumlah, s.batas); err != nil {
			return fmt.Errorf("seed stok: %w", err)
		}
	}

	return tx.Commit()
}

// SeedOwner memastikan akun pemilik (owner) ada. Kredensialnya dibaca
// dari lingkungan lebih dulu: OWNER_USERNAME, OWNER_PASSWORD, dan
// OWNER_NAMA di .env. Bila kosong, fallback ke akun demo pengembangan
// pemilik/demo1234 (kata sandi mengikuti SEED_DEMO_PASSWORD bila diisi).
// Seed ini berjalan sesudah seed demo, jadi nilai .env selalu menang dan
// tidak ditimpa fallback. Kata sandi hanya disimpan sebagai hash argon2
// dan tidak pernah dicetak ke log. Mengembalikan username yang dipakai
// dan apakah ia datang dari .env.
func SeedOwner(ctx context.Context, db *sql.DB) (string, bool, error) {
	username := strings.TrimSpace(os.Getenv("OWNER_USERNAME"))
	kataSandi := os.Getenv("OWNER_PASSWORD")
	nama := strings.TrimSpace(os.Getenv("OWNER_NAMA"))
	dariEnv := username != "" || kataSandi != "" || nama != ""
	if username == "" {
		username = "pemilik"
	}
	if strings.ContainsAny(username, " \t") {
		return "", dariEnv, fmt.Errorf("OWNER_USERNAME tidak boleh mengandung spasi")
	}
	if nama == "" {
		nama = "Pemilik Laundry"
	}
	if kataSandi == "" {
		kataSandi = os.Getenv("SEED_DEMO_PASSWORD")
	}
	if kataSandi == "" {
		kataSandi = "demo1234"
	}
	if os.Getenv("OWNER_PASSWORD") != "" && len(kataSandi) < 8 {
		return "", dariEnv, fmt.Errorf("OWNER_PASSWORD minimal 8 karakter")
	}
	hash, err := HashKataSandi(kataSandi)
	if err != nil {
		return "", dariEnv, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return "", dariEnv, err
	}
	defer tx.Rollback()
	var pegawaiID int64
	err = tx.QueryRowContext(ctx, `
		INSERT INTO pegawai (username, nama, jabatan, kata_sandi_hash)
		VALUES ($1, $2, 'Pemilik', $3)
		ON CONFLICT (username) DO UPDATE
		SET nama = EXCLUDED.nama, jabatan = 'Pemilik',
		    kata_sandi_hash = EXCLUDED.kata_sandi_hash, status_aktif = true
		RETURNING id`, username, nama, hash).Scan(&pegawaiID)
	if err != nil {
		return "", dariEnv, fmt.Errorf("seed owner: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM peran_pegawai WHERE pegawai_id=$1`, pegawaiID); err != nil {
		return "", dariEnv, err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO peran_pegawai(pegawai_id,peran_kode) VALUES($1,'PEMILIK')`, pegawaiID); err != nil {
		return "", dariEnv, err
	}
	// Owner kustom dari .env menggantikan akun demo bawaan: nonaktifkan
	// pemilik demo supaya kredensial bawaan tidak tetap bisa masuk.
	if dariEnv && username != "pemilik" {
		if _, err := tx.ExecContext(ctx, `UPDATE pegawai SET status_aktif=false WHERE username='pemilik'`); err != nil {
			return "", dariEnv, err
		}
	}
	if err := tx.Commit(); err != nil {
		return "", dariEnv, err
	}
	return username, dariEnv, nil
}

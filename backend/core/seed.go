package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"os"
	"strings"
	"time"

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
		var pelangganID int64
		err = tx.QueryRowContext(ctx, `
			INSERT INTO pelanggan (nama, nomor_telepon)
			VALUES ($1, $2)
			ON CONFLICT (nama, nomor_telepon) DO UPDATE SET nama = EXCLUDED.nama
			RETURNING id`, p.nama, p.telepon).Scan(&pelangganID)
		if err != nil {
			return fmt.Errorf("seed pelanggan: %w", err)
		}
		if _, err = tx.ExecContext(ctx, `
			INSERT INTO alamat_pelanggan (pelanggan_id, label, jalan, luar_wilayah, utama, aktif)
			SELECT $1, 'Rumah', $2, true, true, true
			WHERE NOT EXISTS (
				SELECT 1 FROM alamat_pelanggan
				WHERE pelanggan_id = $1 AND utama AND aktif
			)`, pelangganID, p.alamat); err != nil {
			return fmt.Errorf("seed alamat pelanggan: %w", err)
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

	// Data contoh halaman Promo dan Voucher, hanya untuk demo P3.
	if err := seedDemoPromoVoucher(ctx, tx, cfg); err != nil {
		return err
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

	// Data contoh halaman Pengambilan, hanya untuk demo P3. Tidak ada
	// penghapusan atau penimpaan data yang sudah ada.
	if err := seedDemoTransactions(ctx, tx, cfg, cabangID); err != nil {
		return err
	}

	// Data contoh halaman Program Loyalitas, hanya untuk demo P3.
	if err := seedDemoLoyalty(ctx, tx, cfg, cabangID); err != nil {
		return err
	}

	return tx.Commit()
}

// --- Data demo halaman Promo dan Voucher ---

type demoPromoSeed struct {
	nama, jenis, kode     string
	nilai, minimal, batas int64
	mulai, berakhir       string
	terpakai              int
	dasarPemakaian        time.Time
}

// seedDemoPromoVoucher mengisi contoh halaman Promo dan Voucher. Hanya
// berjalan pada konfigurasi yang mengaktifkan fiturnya. Semua penulisan
// dijaga NOT EXISTS atau ON CONFLICT supaya aman diulang dan tidak
// menghapus data yang sudah ada.
func seedDemoPromoVoucher(ctx context.Context, tx *sql.Tx, cfg configloader.Konfigurasi) error {
	if !cfg.Aktif(configloader.FiturPromoVoucher) {
		return nil
	}
	// Promo demo lama sebelum halaman ini diubah menjadi Hemat Akhir Tahun
	// supaya tidak tersisa promo ganda. Hanya baris demo lama yang cocok
	// nilainya yang disentuh.
	if _, err := tx.ExecContext(ctx, `
		UPDATE promo SET nama_promo = 'Hemat Akhir Tahun', jenis_diskon = 'PERSEN',
			nilai_diskon = 10, tanggal_mulai = DATE '2026-12-01',
			tanggal_berakhir = DATE '2026-12-31', batas_pemakaian = 100,
			minimal_transaksi = 30000, aktif = true
		WHERE nama_promo = 'Promo Hemat 10 Persen'
		  AND jenis_diskon = 'PERSEN' AND nilai_diskon = 10
		  AND NOT EXISTS (SELECT 1 FROM promo p2 WHERE p2.nama_promo = 'Hemat Akhir Tahun')`); err != nil {
		return fmt.Errorf("seed demo promo: %w", err)
	}

	promos := []demoPromoSeed{
		{
			nama: "Hemat Akhir Tahun", jenis: "PERSEN", kode: "HEMAT10",
			nilai: 10, minimal: 30000, batas: 100,
			mulai: "2026-12-01", berakhir: "2026-12-31", terpakai: 47,
			dasarPemakaian: time.Date(2026, time.December, 1, 9, 0, 0, 0, WIB),
		},
		{
			nama: "Potongan Pelanggan Baru", jenis: "NOMINAL", kode: "BARU5RB",
			nilai: 5000, minimal: 25000, batas: 50,
			mulai: "2026-12-01", berakhir: "2027-01-31", terpakai: 12,
			dasarPemakaian: time.Date(2026, time.November, 1, 9, 0, 0, 0, WIB),
		},
		{
			nama: "Cuci Bed Cover", jenis: "PERSEN", kode: "BED15",
			nilai: 15, minimal: 50000, batas: 30,
			mulai: "2026-11-01", berakhir: "2026-11-30", terpakai: 30,
			dasarPemakaian: time.Date(2026, time.October, 1, 9, 0, 0, 0, WIB),
		},
	}

	for _, p := range promos {
		var promoID int64
		err := tx.QueryRowContext(ctx, `
			INSERT INTO promo (nama_promo, jenis_diskon, nilai_diskon, tanggal_mulai,
				tanggal_berakhir, batas_pemakaian, minimal_transaksi, aktif)
			SELECT $1, $2, $3, $4::date, $5::date, $6, $7, true
			WHERE NOT EXISTS (SELECT 1 FROM promo WHERE nama_promo = $1)
			RETURNING id`,
			p.nama, p.jenis, p.nilai, p.mulai, p.berakhir, p.batas, p.minimal).
			Scan(&promoID)
		if errors.Is(err, sql.ErrNoRows) {
			err = tx.QueryRowContext(ctx,
				`SELECT id FROM promo WHERE nama_promo = $1`, p.nama).Scan(&promoID)
		}
		if err != nil {
			return fmt.Errorf("seed demo promo %s: %w", p.nama, err)
		}

		mulai, err := time.ParseInLocation("2006-01-02", p.mulai, WIB)
		if err != nil {
			return fmt.Errorf("seed demo promo %s tanggal: %w", p.nama, err)
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO voucher (promo_id, kode_voucher, dibuat_pada)
			VALUES ($1, $2, $3)
			ON CONFLICT (kode_voucher) DO NOTHING`,
			promoID, p.kode, mulai.Add(8*time.Hour)); err != nil {
			return fmt.Errorf("seed demo voucher %s: %w", p.kode, err)
		}

		// Kode terpakai individual menopang angka Terpakai di tingkat promo.
		// Tanggal pembuatannya disebar supaya hitungan pemakaian bulan
		// berjalan konsisten dengan desain.
		for i := 0; i < p.terpakai; i++ {
			kode := fmt.Sprintf("%s-DEMO-%03d", p.kode, i+1)
			pada := p.dasarPemakaian.Add(time.Duration(i) * 6 * time.Hour)
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO voucher (promo_id, kode_voucher, status_pakai, aktif, dibuat_pada)
				VALUES ($1, $2, true, true, $3)
				ON CONFLICT (kode_voucher) DO NOTHING`,
				promoID, kode, pada); err != nil {
				return fmt.Errorf("seed demo voucher terpakai %s: %w", kode, err)
			}
		}
	}
	return nil
}

// --- Data demo halaman Pengambilan ---

type demoProcessStage struct {
	tahap   string
	mulai   time.Time
	selesai *time.Time
}

type demoHistoryEntry struct {
	lama, baru, catatan string
	pada                time.Time
}

type demoTransactionSeed struct {
	nomorNota       string
	namaPelanggan   string
	nomorTelepon    string
	beratKg         float64
	masuk           time.Time
	siapPada        *time.Time
	pengambilanPada *time.Time
	statusTransaksi string
	sisaTarget      int64
	potonganPoin    int64
	tanpaPembayaran bool
	proses          []demoProcessStage
	riwayat         []demoHistoryEntry
}

func waktuDemo(hari, jam, menit int) time.Time {
	return time.Date(2026, time.December, hari, jam, menit, 0, 0, WIB)
}

func waktuPtr(t time.Time) *time.Time {
	return &t
}

func prosesDemoSiap(masuk, siap time.Time) []demoProcessStage {
	return []demoProcessStage{
		{"PENCUCIAN", masuk, waktuPtr(masuk.Add(12 * time.Hour))},
		{"PENGERINGAN", masuk.Add(12 * time.Hour), waktuPtr(masuk.Add(24 * time.Hour))},
		{"PENYETRIKAAN", masuk.Add(24 * time.Hour), waktuPtr(siap)},
		{"SELESAI", siap, nil},
	}
}

// seedDemoTransactions mengisi contoh halaman Pengambilan. Hanya berjalan
// pada P3, konfigurasi yang punya Banyak Cabang dan Hak Akses. Semua
// penulisan dijaga ON CONFLICT atau NOT EXISTS supaya aman diulang dan
// tidak menghapus atau menimpa data pengguna.
func seedDemoTransactions(ctx context.Context, tx *sql.Tx, cfg configloader.Konfigurasi, cabangID int64) error {
	if !cfg.Aktif(configloader.FiturBanyakCabang) || !cfg.Aktif(configloader.FiturHakAkses) {
		return nil
	}
	var layananID, tarifReguler int64
	if err := tx.QueryRowContext(ctx,
		`SELECT id, tarif_per_kg FROM layanan WHERE kode_layanan = 'KILOAN-REGULER'`).
		Scan(&layananID, &tarifReguler); err != nil {
		return fmt.Errorf("seed demo pengambilan layanan: %w", err)
	}
	if tarifReguler <= 0 {
		return fmt.Errorf("seed demo pengambilan: tarif Reguler tidak valid")
	}
	var kasirID int64
	if err := tx.QueryRowContext(ctx,
		`SELECT id FROM pegawai WHERE username = 'kasir'`).Scan(&kasirID); err != nil {
		return fmt.Errorf("seed demo pengambilan kasir: %w", err)
	}

	rows := []demoTransactionSeed{}

	// Enam cucian siap diambil, dua di antaranya masih DP.
	for _, item := range []struct {
		nomorNota, nama, telepon string
		beratKg                  float64
		sisa                     int64
		siap                     time.Time
	}{
		{"PST-20261210-003", "Budi Santoso", "081200000001", 5.0, 0, waktuDemo(10, 9, 0)},
		{"PST-20261212-007", "Sari Wulandari", "081200000004", 10.0, 35000, waktuDemo(12, 9, 0)},
		{"PST-20261214-002", "Andi Pratama", "081200000005", 4.0, 0, waktuDemo(14, 9, 0)},
		{"PST-20261215-009", "Dewi Lestari", "081200000006", 6.3, 22000, waktuDemo(15, 9, 0)},
		{"PST-20261219-001", "Budi Santoso", "081200000001", 3.5, 0, waktuDemo(19, 15, 0)},
		{"PST-20261219-004", "Budi Santoso", "081200000001", 6.0, 0, waktuDemo(19, 17, 5)},
	} {
		masuk := item.siap.Add(-48 * time.Hour)
		rows = append(rows, demoTransactionSeed{
			nomorNota: item.nomorNota, namaPelanggan: item.nama,
			nomorTelepon: item.telepon, beratKg: item.beratKg,
			masuk: masuk, siapPada: waktuPtr(item.siap),
			statusTransaksi: "SIAP_DIAMBIL", sisaTarget: item.sisa,
			proses: prosesDemoSiap(masuk, item.siap),
			riwayat: []demoHistoryEntry{
				{"", "DITERIMA", "transaksi dibuat", masuk},
				{"DITERIMA", "DIPROSES", "tahap PENCUCIAN", masuk.Add(24 * time.Hour)},
				{"DIPROSES", "SIAP_DIAMBIL", "tahap SELESAI", item.siap},
			},
		})
	}

	// Tiga tagihan belum lunas dengan status proses berbeda.
	mayaMasuk := waktuDemo(18, 8, 0)
	rows = append(rows, demoTransactionSeed{
		nomorNota: "PST-20261218-003", namaPelanggan: "Maya Anggraini",
		nomorTelepon: "081200000007", beratKg: 3.0, masuk: mayaMasuk,
		statusTransaksi: "DIPROSES", sisaTarget: 11000,
		proses: []demoProcessStage{
			{"PENCUCIAN", mayaMasuk, waktuPtr(mayaMasuk.Add(12 * time.Hour))},
			{"PENGERINGAN", mayaMasuk.Add(12 * time.Hour), waktuPtr(mayaMasuk.Add(24 * time.Hour))},
			{"PENYETRIKAAN", mayaMasuk.Add(24 * time.Hour), nil},
		},
		riwayat: []demoHistoryEntry{
			{"", "DITERIMA", "transaksi dibuat", mayaMasuk},
			{"DITERIMA", "DIPROSES", "tahap PENYETRIKAAN", mayaMasuk.Add(24 * time.Hour)},
		},
	})

	rinaMasuk := waktuDemo(19, 9, 0)
	rows = append(rows, demoTransactionSeed{
		nomorNota: "PST-20261219-005", namaPelanggan: "Rina Marlina",
		nomorTelepon: "081200000008", beratKg: 4.0, masuk: rinaMasuk,
		statusTransaksi: "DITERIMA", tanpaPembayaran: true,
		proses: []demoProcessStage{{"PENCUCIAN", rinaMasuk, nil}},
		riwayat: []demoHistoryEntry{
			{"", "DITERIMA", "transaksi dibuat", rinaMasuk},
		},
	})

	hendraMasuk := waktuDemo(19, 10, 0)
	rows = append(rows, demoTransactionSeed{
		nomorNota: "PST-20261219-006", namaPelanggan: "Hendra Gunawan",
		nomorTelepon: "081200000009", beratKg: 7.0, masuk: hendraMasuk,
		statusTransaksi: "DIPROSES", sisaTarget: 29000,
		proses: []demoProcessStage{{"PENCUCIAN", hendraMasuk, nil}},
		riwayat: []demoHistoryEntry{
			{"", "DITERIMA", "transaksi dibuat", hendraMasuk},
			{"DITERIMA", "DIPROSES", "tahap PENCUCIAN", hendraMasuk.Add(time.Hour)},
		},
	})

	// Satu transaksi sudah diambil kemarin, jadi tab hari ini tetap 0.
	jokoMasuk := waktuDemo(16, 9, 0)
	jokoSiap := waktuDemo(18, 9, 0)
	jokoAmbil := waktuDemo(18, 11, 0)
	rows = append(rows, demoTransactionSeed{
		nomorNota: "PST-20261218-001", namaPelanggan: "Joko Prasetyo",
		nomorTelepon: "081200000010", beratKg: 2.0, masuk: jokoMasuk,
		siapPada: waktuPtr(jokoSiap), pengambilanPada: waktuPtr(jokoAmbil),
		statusTransaksi: "SUDAH_DIAMBIL", sisaTarget: 0,
		proses: prosesDemoSiap(jokoMasuk, jokoSiap),
		riwayat: []demoHistoryEntry{
			{"", "DITERIMA", "transaksi dibuat", jokoMasuk},
			{"DITERIMA", "DIPROSES", "tahap PENCUCIAN", jokoMasuk.Add(24 * time.Hour)},
			{"DIPROSES", "SIAP_DIAMBIL", "tahap SELESAI", jokoSiap},
			{"SIAP_DIAMBIL", "SUDAH_DIAMBIL", "pengambilan dicatat", jokoAmbil},
		},
	})

	for _, row := range rows {
		if err := seedDemoTransaction(ctx, tx, row, cabangID, kasirID, layananID, tarifReguler); err != nil {
			return err
		}
	}
	return nil
}

func demoPelangganID(ctx context.Context, tx *sql.Tx, nama, telepon string) (int64, error) {
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO pelanggan (nama, nomor_telepon)
		VALUES ($1, $2)
		ON CONFLICT (nama, nomor_telepon) DO NOTHING`, nama, telepon); err != nil {
		return 0, fmt.Errorf("seed demo pelanggan %s: %w", nama, err)
	}
	var id int64
	if err := tx.QueryRowContext(ctx,
		`SELECT id FROM pelanggan WHERE nama = $1 AND nomor_telepon = $2`, nama, telepon).
		Scan(&id); err != nil {
		return 0, fmt.Errorf("seed demo pelanggan %s: %w", nama, err)
	}
	return id, nil
}

func seedDemoTransaction(ctx context.Context, tx *sql.Tx, seed demoTransactionSeed, cabangID, pegawaiID, layananID, tarif int64) error {
	pelangganID, err := demoPelangganID(ctx, tx, seed.namaPelanggan, seed.nomorTelepon)
	if err != nil {
		return err
	}
	total := int64(math.Round(seed.beratKg * float64(tarif)))
	subtotal := total
	total -= seed.potonganPoin
	if total <= 0 {
		return fmt.Errorf("seed demo pengambilan %s: total harga tidak valid", seed.nomorNota)
	}
	var dibayar int64
	statusBayar := "BELUM_LUNAS"
	if !seed.tanpaPembayaran {
		dibayar = total - seed.sisaTarget
		if dibayar < 0 {
			dibayar = 0
		}
		if dibayar >= total {
			dibayar = total
			statusBayar = "LUNAS"
		} else if dibayar > 0 {
			statusBayar = "DP"
		}
	}

	estimasi := seed.masuk.Add(48 * time.Hour)
	diperbarui := seed.masuk
	for _, entry := range seed.riwayat {
		if entry.pada.After(diperbarui) {
			diperbarui = entry.pada
		}
	}
	if seed.pengambilanPada != nil {
		diperbarui = *seed.pengambilanPada
	}
	var siap, ambil any
	if seed.siapPada != nil {
		siap = *seed.siapPada
	}
	if seed.pengambilanPada != nil {
		ambil = *seed.pengambilanPada
	}

	var transaksiID int64
	err = tx.QueryRowContext(ctx, `
		INSERT INTO transaksi (nomor_nota, pelanggan_id, pegawai_id, cabang_id,
			tanggal_masuk, estimasi_selesai, subtotal, potongan_poin, total_harga,
			status_transaksi, status_pembayaran, waktu_siap_diambil,
			waktu_pengambilan, dibuat_pada, diperbarui_pada)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $5, $14)
		ON CONFLICT (nomor_nota) DO NOTHING
		RETURNING id`,
		seed.nomorNota, pelangganID, pegawaiID, cabangID, seed.masuk, estimasi,
		subtotal, seed.potonganPoin, total, seed.statusTransaksi, statusBayar,
		siap, ambil, diperbarui).
		Scan(&transaksiID)
	if errors.Is(err, sql.ErrNoRows) {
		var pemilikID, pencatatID int64
		if err := tx.QueryRowContext(ctx,
			`SELECT id, pelanggan_id, pegawai_id FROM transaksi WHERE nomor_nota = $1`,
			seed.nomorNota).Scan(&transaksiID, &pemilikID, &pencatatID); err != nil {
			return fmt.Errorf("seed demo pengambilan %s: %w", seed.nomorNota, err)
		}
		if pemilikID != pelangganID || pencatatID != pegawaiID {
			// Nomor nota sudah dipakai transaksi lain. Jangan disentuh.
			return nil
		}
	} else if err != nil {
		return fmt.Errorf("seed demo pengambilan %s: %w", seed.nomorNota, err)
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO detail_transaksi (transaksi_id, layanan_id, jumlah_kg,
			tarif_saat_transaksi, subtotal)
		SELECT $1, $2, $3, $4, $5
		WHERE NOT EXISTS (SELECT 1 FROM detail_transaksi WHERE transaksi_id = $1)`,
		transaksiID, layananID, seed.beratKg, tarif, subtotal); err != nil {
		return fmt.Errorf("seed demo pengambilan detail %s: %w", seed.nomorNota, err)
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO nota (transaksi_id) VALUES ($1) ON CONFLICT (transaksi_id) DO NOTHING`,
		transaksiID); err != nil {
		return fmt.Errorf("seed demo pengambilan nota %s: %w", seed.nomorNota, err)
	}
	for _, stage := range seed.proses {
		var selesai any
		if stage.selesai != nil {
			selesai = *stage.selesai
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO proses_pengerjaan (transaksi_id, tahap, waktu_mulai, waktu_selesai)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (transaksi_id, tahap) DO NOTHING`,
			transaksiID, stage.tahap, stage.mulai, selesai); err != nil {
			return fmt.Errorf("seed demo pengambilan proses %s: %w", seed.nomorNota, err)
		}
	}
	for _, entry := range seed.riwayat {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO riwayat_status_transaksi
				(transaksi_id, status_lama, status_baru, pegawai_id, catatan, dibuat_pada)
			SELECT $1, $2, $3, $4, $5, $6
			WHERE NOT EXISTS (
				SELECT 1 FROM riwayat_status_transaksi
				WHERE transaksi_id = $1 AND status_baru = $3 AND dibuat_pada = $6)`,
			transaksiID, entry.lama, entry.baru, pegawaiID, entry.catatan, entry.pada); err != nil {
			return fmt.Errorf("seed demo pengambilan riwayat %s: %w", seed.nomorNota, err)
		}
	}
	if dibayar > 0 {
		bayarPada := seed.masuk.Add(time.Hour)
		if statusBayar == "LUNAS" {
			if seed.pengambilanPada != nil {
				bayarPada = *seed.pengambilanPada
			} else if seed.siapPada != nil {
				bayarPada = *seed.siapPada
			}
		}
		skema := "DP_DAN_PELUNASAN"
		if statusBayar == "LUNAS" {
			skema = "BAYAR_LUNAS"
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO pembayaran (transaksi_id, pegawai_id, tanggal_bayar,
				jumlah_bayar, uang_diterima, kembalian, metode, skema, status_pembayaran)
			SELECT $1, $2, $3, $4, $4, 0, 'TUNAI', $5, $6
			WHERE NOT EXISTS (SELECT 1 FROM pembayaran WHERE transaksi_id = $1)`,
			transaksiID, pegawaiID, bayarPada, dibayar, skema, statusBayar); err != nil {
			return fmt.Errorf("seed demo pengambilan pembayaran %s: %w", seed.nomorNota, err)
		}
	}
	return nil
}

// --- Data demo halaman Program Loyalitas ---

type demoLoyaltyEntry struct {
	namaPelanggan string
	nomorTelepon  string
	jenis         string
	jumlahPoin    int
	tanggal       string
	nomorNota     string
}

// seedDemoLoyalty mengisi poin demo halaman Program Loyalitas. Hanya
// berjalan pada P3 lengkap. Saldo pelanggan adalah jumlah riwayat poin,
// jadi satu-satunya data yang ditulis adalah riwayat yang konsisten.
func seedDemoLoyalty(ctx context.Context, tx *sql.Tx, cfg configloader.Konfigurasi, cabangID int64) error {
	if !cfg.Aktif(configloader.FiturLoyalitas) ||
		!cfg.Aktif(configloader.FiturBanyakCabang) ||
		!cfg.Aktif(configloader.FiturHakAkses) {
		return nil
	}
	var layananID, tarifReguler int64
	if err := tx.QueryRowContext(ctx,
		`SELECT id, tarif_per_kg FROM layanan WHERE kode_layanan = 'KILOAN-REGULER'`).
		Scan(&layananID, &tarifReguler); err != nil {
		return fmt.Errorf("seed demo loyalitas layanan: %w", err)
	}
	if tarifReguler <= 0 {
		return fmt.Errorf("seed demo loyalitas: tarif Reguler tidak valid")
	}
	var kasirID int64
	if err := tx.QueryRowContext(ctx,
		`SELECT id FROM pegawai WHERE username = 'kasir'`).Scan(&kasirID); err != nil {
		return fmt.Errorf("seed demo loyalitas kasir: %w", err)
	}

	// Transaksi pendukung nomor nota di riwayat: lunas dan sudah diambil
	// pada tanggal lampau supaya tab halaman Pengambilan tidak berubah.
	budiMasuk := waktuDemo(16, 9, 0)
	budiSiap := waktuDemo(18, 14, 0)
	budiAmbil := waktuDemo(18, 14, 20)
	sariMasuk := waktuDemo(15, 8, 0)
	sariSiap := waktuDemo(17, 10, 30)
	sariAmbil := waktuDemo(17, 11, 5)
	andiMasuk := waktuDemo(14, 10, 0)
	andiSiap := waktuDemo(16, 9, 30)
	andiAmbil := waktuDemo(16, 9, 45)
	pendukung := []demoTransactionSeed{
		{
			nomorNota: "PST-20261218-011", namaPelanggan: "Budi Santoso",
			nomorTelepon: "081200000001", beratKg: 5.0, masuk: budiMasuk,
			siapPada: waktuPtr(budiSiap), pengambilanPada: waktuPtr(budiAmbil),
			statusTransaksi: "SUDAH_DIAMBIL", sisaTarget: 0,
			proses: prosesDemoSiap(budiMasuk, budiSiap),
			riwayat: []demoHistoryEntry{
				{"", "DITERIMA", "transaksi dibuat", budiMasuk},
				{"DITERIMA", "DIPROSES", "tahap PENCUCIAN", budiMasuk.Add(24 * time.Hour)},
				{"DIPROSES", "SIAP_DIAMBIL", "tahap SELESAI", budiSiap},
				{"SIAP_DIAMBIL", "SUDAH_DIAMBIL", "pengambilan dicatat", budiAmbil},
			},
		},
		{
			nomorNota: "PST-20261217-004", namaPelanggan: "Sari Wulandari",
			nomorTelepon: "081200000004", beratKg: 6.0, masuk: sariMasuk,
			siapPada: waktuPtr(sariSiap), pengambilanPada: waktuPtr(sariAmbil),
			statusTransaksi: "SUDAH_DIAMBIL", sisaTarget: 0, potonganPoin: 5000,
			proses: prosesDemoSiap(sariMasuk, sariSiap),
			riwayat: []demoHistoryEntry{
				{"", "DITERIMA", "transaksi dibuat", sariMasuk},
				{"DITERIMA", "DIPROSES", "tahap PENCUCIAN", sariMasuk.Add(24 * time.Hour)},
				{"DIPROSES", "SIAP_DIAMBIL", "tahap SELESAI", sariSiap},
				{"SIAP_DIAMBIL", "SUDAH_DIAMBIL", "pengambilan dicatat", sariAmbil},
			},
		},
		{
			nomorNota: "PST-20261216-002", namaPelanggan: "Andi Pratama",
			nomorTelepon: "081200000005", beratKg: 3.5, masuk: andiMasuk,
			siapPada: waktuPtr(andiSiap), pengambilanPada: waktuPtr(andiAmbil),
			statusTransaksi: "SUDAH_DIAMBIL", sisaTarget: 0,
			proses: prosesDemoSiap(andiMasuk, andiSiap),
			riwayat: []demoHistoryEntry{
				{"", "DITERIMA", "transaksi dibuat", andiMasuk},
				{"DITERIMA", "DIPROSES", "tahap PENCUCIAN", andiMasuk.Add(24 * time.Hour)},
				{"DIPROSES", "SIAP_DIAMBIL", "tahap SELESAI", andiSiap},
				{"SIAP_DIAMBIL", "SUDAH_DIAMBIL", "pengambilan dicatat", andiAmbil},
			},
		},
	}
	for _, row := range pendukung {
		if err := seedDemoTransaction(ctx, tx, row, cabangID, kasirID, layananID, tarifReguler); err != nil {
			return err
		}
	}

	// Tiga baris teratas mengikuti desain, sisanya perolehan lebih lama
	// sebelum 15 Desember supaya saldo akhir 128, 96, 57, dan 23.
	entri := []demoLoyaltyEntry{
		{"Budi Santoso", "081200000001", "PEROLEHAN", 3, "2026-12-18", "PST-20261218-011"},
		{"Sari Wulandari", "081200000004", "PENUKARAN", 50, "2026-12-17", "PST-20261217-004"},
		{"Andi Pratama", "081200000005", "PEROLEHAN", 2, "2026-12-16", "PST-20261216-002"},
		{"Dewi Lestari", "081200000006", "PEROLEHAN", 4, "2026-12-15", ""},
		{"Budi Santoso", "081200000001", "PEROLEHAN", 25, "2026-12-14", ""},
		{"Sari Wulandari", "081200000004", "PEROLEHAN", 26, "2026-12-14", ""},
		{"Andi Pratama", "081200000005", "PEROLEHAN", 15, "2026-12-13", ""},
		{"Dewi Lestari", "081200000006", "PEROLEHAN", 9, "2026-12-12", ""},
		{"Budi Santoso", "081200000001", "PEROLEHAN", 40, "2026-12-10", ""},
		{"Sari Wulandari", "081200000004", "PEROLEHAN", 50, "2026-12-09", ""},
		{"Andi Pratama", "081200000005", "PEROLEHAN", 20, "2026-12-08", ""},
		{"Dewi Lestari", "081200000006", "PEROLEHAN", 10, "2026-12-06", ""},
		{"Budi Santoso", "081200000001", "PEROLEHAN", 30, "2026-12-05", ""},
		{"Sari Wulandari", "081200000004", "PEROLEHAN", 40, "2026-12-04", ""},
		{"Andi Pratama", "081200000005", "PEROLEHAN", 10, "2026-12-02", ""},
		{"Budi Santoso", "081200000001", "PEROLEHAN", 20, "2026-11-28", ""},
		{"Sari Wulandari", "081200000004", "PEROLEHAN", 20, "2026-11-25", ""},
		{"Andi Pratama", "081200000005", "PEROLEHAN", 10, "2026-11-22", ""},
		{"Budi Santoso", "081200000001", "PEROLEHAN", 10, "2026-11-20", ""},
		{"Sari Wulandari", "081200000004", "PEROLEHAN", 10, "2026-11-18", ""},
	}
	for _, e := range entri {
		pelangganID, err := demoPelangganID(ctx, tx, e.namaPelanggan, e.nomorTelepon)
		if err != nil {
			return err
		}
		// Nomor nota hanya dipakai bila transaksinya memang milik pelanggan
		// ini; selain itu riwayat tetap sah dengan transaksi kosong.
		var transaksiID any
		if e.nomorNota != "" {
			var id, pemilik int64
			err := tx.QueryRowContext(ctx,
				`SELECT id, pelanggan_id FROM transaksi WHERE nomor_nota = $1`,
				e.nomorNota).Scan(&id, &pemilik)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return fmt.Errorf("seed demo loyalitas transaksi %s: %w", e.nomorNota, err)
			}
			if err == nil && pemilik == pelangganID {
				transaksiID = id
			}
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO poin_loyalitas (pelanggan_id, transaksi_id, jenis, jumlah_poin, tanggal_perolehan)
			SELECT $1, $2::bigint, $3, $4, $5::date
			WHERE NOT EXISTS (
				SELECT 1 FROM poin_loyalitas
				WHERE pelanggan_id = $1 AND jenis = $3 AND jumlah_poin = $4
				  AND tanggal_perolehan = $5::date
				  AND transaksi_id IS NOT DISTINCT FROM $2::bigint)`,
			pelangganID, transaksiID, e.jenis, e.jumlahPoin, e.tanggal); err != nil {
			return fmt.Errorf("seed demo loyalitas poin %s: %w", e.namaPelanggan, err)
		}
	}
	return nil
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

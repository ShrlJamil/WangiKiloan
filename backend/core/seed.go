package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"math/rand"
	"os"
	"strings"
	"time"

	configloader "wangikiloan/backend/config-loader"
)

// SeedDemo mengisi data dummy yang terasa seperti operasional laundry
// sungguhan: master, pelanggan beralamat, transaksi beberapa minggu
// terakhir dengan tanggal relatif terhadap hari seed pertama, pembayaran,
// proses, dan data fitur sesuai konfigurasi paket.
//
// Aman dijalankan ulang dari entrypoint:
//   - master hanya ditambah bila belum ada, tidak menimpa data pengguna;
//   - dataset transaksi hanya dibuat sekali (ditandai riwayat
//     "data demo awal"), jadi restart berikutnya tidak menggandakan;
//   - data fitur dijaga NOT EXISTS per kunci alaminya.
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

	d := &demoSeed{
		ctx: ctx, tx: tx, cfg: cfg, hash: hash,
		anchor:    TanggalHariIniWIB(),
		rng:       rand.New(rand.NewSource(20261227)),
		cabang:    map[string]int64{},
		pegawai:   map[string]int64{},
		layanan:   map[string]demoLayanan{},
		paket:     map[string]int64{},
		notaUrut:  map[string]int{},
		saldoDemo: map[int64]*demoSaldo{},
	}
	if err := d.seedMaster(); err != nil {
		return err
	}
	if err := d.seedPengaturan(); err != nil {
		return err
	}
	if err := d.seedFiturMaster(); err != nil {
		return err
	}
	if err := d.seedTransaksi(); err != nil {
		return err
	}
	if err := d.seedOperasional(); err != nil {
		return err
	}
	return tx.Commit()
}

type demoSeed struct {
	ctx    context.Context
	tx     *sql.Tx
	cfg    configloader.Konfigurasi
	hash   string
	anchor time.Time
	rng    *rand.Rand

	cabang    map[string]int64
	pegawai   map[string]int64
	layanan   map[string]demoLayanan
	pelanggan []demoPelanggan
	paket     map[string]int64
	voucher   []int64 // voucher terpakai siap ditautkan ke transaksi
	notaUrut  map[string]int
	saldoDemo map[int64]*demoSaldo // per pelanggan
}

type demoLayanan struct {
	id     int64
	jenis  string
	tarif  int64
	durasi int
}

type demoPelanggan struct {
	id       int64
	nama     string
	telepon  string
	alamatID int64
	alamat   string
	desaKode string
}

type demoSaldo struct {
	id       int64
	sisa     int64
	kuota    float64
	berakhir time.Time
}

func (d *demoSeed) hari(offset, jam, menit int) time.Time {
	return time.Date(d.anchor.Year(), d.anchor.Month(), d.anchor.Day()+offset,
		jam, menit, 0, 0, WIB)
}

func (d *demoSeed) exec(query string, args ...any) error {
	_, err := d.tx.ExecContext(d.ctx, query, args...)
	return err
}

// --- Master: cabang, pegawai, layanan, pelanggan ---

func (d *demoSeed) seedMaster() error {
	type cabangSeed struct {
		kode, nama, alamat, telepon, desa, kampung, rt, rw, kodePos string
		pusat                                                       bool
	}
	cabangs := []cabangSeed{
		{"PUSAT", "WangiKiloan Pusat", "Jl. KHZ Mustofa No. 128", "0265-331245",
			"32.78.01.1001", "Yudanagara", "003", "005", "46121", true},
	}
	if d.cfg.Aktif(configloader.FiturBanyakCabang) {
		cabangs = append(cabangs, cabangSeed{
			"SGP", "WangiKiloan Singaparna", "Jl. Raya Singaparna No. 45", "0265-545210",
			"32.06.39.2002", "Sukamenak", "001", "004", "46415", false})
	}
	for _, c := range cabangs {
		var id int64
		err := d.tx.QueryRowContext(d.ctx, `
			INSERT INTO cabang (kode_cabang, nama_cabang, alamat, nomor_telepon,
				desa_kode, kampung, rt, rw, kode_pos, pusat)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			ON CONFLICT (kode_cabang) DO NOTHING RETURNING id`,
			c.kode, c.nama, c.alamat, c.telepon, c.desa, c.kampung, c.rt, c.rw,
			c.kodePos, c.pusat).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			err = d.tx.QueryRowContext(d.ctx,
				`SELECT id FROM cabang WHERE kode_cabang=$1`, c.kode).Scan(&id)
		}
		if err != nil {
			return fmt.Errorf("seed cabang %s: %w", c.kode, err)
		}
		d.cabang[c.kode] = id
	}

	type pegawaiSeed struct{ username, nama, jabatan, telepon, peran, cabang string }
	pegawais := []pegawaiSeed{
		{"pemilik", "Pemilik Laundry", "Pemilik", "081320110001", "PEMILIK", "PUSAT"},
		{"kasir", "Rizky Pratama", "Kasir", "081320110002", "KASIR", "PUSAT"},
		{"operator", "Yusuf Hidayat", "Operator Cuci", "081320110003", "", "PUSAT"},
	}
	if d.cfg.Aktif(configloader.FiturHakAkses) {
		pegawais = append(pegawais,
			pegawaiSeed{"admin", "Dewi Anggraini", "Admin Cabang", "081320110004", "ADMIN_CABANG", "PUSAT"},
			pegawaiSeed{"kasir2", "Nabila Putri", "Kasir", "081320110005", "KASIR", "SGP"})
	}
	if d.cfg.Aktif(configloader.FiturAntarJemput) {
		pegawais = append(pegawais,
			pegawaiSeed{"kurir", "Dedi Supriadi", "Kurir", "081320110006", "", "PUSAT"})
	}
	for _, p := range pegawais {
		cabangID := d.cabang[p.cabang]
		if cabangID == 0 {
			cabangID = d.cabang["PUSAT"]
		}
		var id int64
		err := d.tx.QueryRowContext(d.ctx, `
			INSERT INTO pegawai (cabang_id, username, nama, nomor_telepon, jabatan, kata_sandi_hash)
			VALUES ($1,$2,$3,$4,$5,$6)
			ON CONFLICT (username) DO NOTHING RETURNING id`,
			cabangID, p.username, p.nama, p.telepon, p.jabatan, d.hash).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			err = d.tx.QueryRowContext(d.ctx,
				`SELECT id FROM pegawai WHERE username=$1`, p.username).Scan(&id)
		}
		if err != nil {
			return fmt.Errorf("seed pegawai %s: %w", p.username, err)
		}
		d.pegawai[p.username] = id
		// Peran hanya diisi bila pegawai belum punya peran sama sekali,
		// supaya checklist dan peran yang diubah pengguna tidak tertimpa.
		if p.peran != "" {
			if err := d.exec(`
				INSERT INTO peran_pegawai (pegawai_id, peran_kode)
				SELECT $1, $2 WHERE NOT EXISTS
					(SELECT 1 FROM peran_pegawai WHERE pegawai_id=$1)`,
				id, p.peran); err != nil {
				return fmt.Errorf("seed peran %s: %w", p.username, err)
			}
		}
	}

	layanans := []struct {
		kode, nama, jenis string
		tarif             int64
		durasi            int
	}{
		{"KILOAN-REGULER", "Cuci Kiloan Reguler", "KILOAN", 7000, 48},
		{"KILOAN-EKSPRES", "Cuci Kiloan Ekspres", "KILOAN", 12000, 12},
		{"KILOAN-KILAT", "Cuci Kiloan Kilat 6 Jam", "KILOAN", 15000, 6},
		{"CUCI-KERING-LIPAT", "Cuci Kering Lipat", "KILOAN", 6000, 24},
		{"SETRIKA-SAJA", "Setrika Saja", "KILOAN", 4000, 24},
		{"SATUAN-KEMEJA", "Cuci Satuan Kemeja", "SATUAN", 8000, 24},
		{"SATUAN-JAS", "Cuci Satuan Jas", "SATUAN", 25000, 72},
		{"SATUAN-SELIMUT", "Cuci Satuan Selimut", "SATUAN", 15000, 48},
		{"SATUAN-BEDCOVER", "Cuci Satuan Bed Cover", "SATUAN", 30000, 72},
		{"SATUAN-SEPATU", "Cuci Satuan Sepatu", "SATUAN", 20000, 72},
	}
	for _, l := range layanans {
		var perKg, perItem int64
		if l.jenis == "KILOAN" {
			perKg = l.tarif
		} else {
			perItem = l.tarif
		}
		var id int64
		err := d.tx.QueryRowContext(d.ctx, `
			INSERT INTO layanan (kode_layanan, nama_layanan, jenis_layanan,
				tarif_per_kg, tarif_per_item, durasi_jam)
			VALUES ($1,$2,$3,$4,$5,$6)
			ON CONFLICT (kode_layanan) DO NOTHING RETURNING id`,
			l.kode, l.nama, l.jenis, perKg, perItem, l.durasi).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			// Layanan sudah ada (mungkin tarifnya diubah pengguna):
			// pakai tarif yang berlaku sekarang untuk snapshot transaksi.
			var tarifKg, tarifItem sql.NullInt64
			var durasi int
			err = d.tx.QueryRowContext(d.ctx, `
				SELECT id, tarif_per_kg, tarif_per_item, durasi_jam
				FROM layanan WHERE kode_layanan=$1`, l.kode).
				Scan(&id, &tarifKg, &tarifItem, &durasi)
			if err == nil {
				tarif := tarifKg.Int64
				if l.jenis == "SATUAN" {
					tarif = tarifItem.Int64
				}
				if tarif > 0 {
					l.tarif = tarif
				}
				if durasi > 0 {
					l.durasi = durasi
				}
			}
		}
		if err != nil {
			return fmt.Errorf("seed layanan %s: %w", l.kode, err)
		}
		d.layanan[l.kode] = demoLayanan{id, l.jenis, l.tarif, l.durasi}
	}

	type pelangganSeed struct {
		nama, telepon, jalan, kampung, rt, rw, kodePos, desa, catatan string
		daftarHari                                                    int
	}
	pelanggans := []pelangganSeed{
		{"Budi Santoso", "081320120001", "Jl. Nagarawangi No. 12", "Nagarawangi", "002", "003", "46121", "32.78.01.1002", "Langganan sejak awal, suka wangi lavender", -210},
		{"Sari Wulandari", "081320120002", "Jl. Cilembang No. 8", "Cilembang", "001", "002", "46123", "32.78.01.1003", "", -180},
		{"Andi Pratama", "081320120003", "Jl. Argasari No. 21", "Argasari", "004", "001", "46122", "32.78.01.1004", "Kemeja kerja tiap Senin", -160},
		{"Dewi Lestari", "081320120004", "Jl. Tugujaya No. 5", "Tugujaya", "003", "002", "46125", "32.78.01.1005", "", -140},
		{"Maya Anggraini", "081320120005", "Jl. Tuguraja No. 17", "Tuguraja", "002", "004", "46124", "32.78.01.1006", "Minta diantar sore hari", -120},
		{"Rina Marlina", "081320120006", "Jl. Panglayungan No. 3", "Panglayungan", "001", "001", "46134", "32.78.02.1001", "", -110},
		{"Hendra Gunawan", "081320120007", "Jl. Cipedes No. 30", "Cipedes", "005", "002", "46133", "32.78.02.1002", "Pakaian anak dipisah", -95},
		{"Joko Prasetyo", "081320120008", "Jl. Nagarasari No. 9", "Nagarasari", "002", "003", "46132", "32.78.02.1003", "", -88},
		{"Fitri Rahmawati", "081320120009", "Jl. Sukamanah No. 14", "Sukamanah", "003", "001", "46131", "32.78.02.1004", "Bed cover sebulan sekali", -76},
		{"Agus Salim", "081320120010", "Jl. Yudanagara No. 40", "Yudanagara", "001", "005", "46121", "32.78.01.1001", "", -64},
		{"Lilis Suryani", "081320120011", "Jl. Nagarawangi No. 55", "Nagarawangi", "006", "003", "46121", "32.78.01.1002", "", -52},
		{"Eko Purnomo", "081320120012", "Jl. Cilembang No. 71", "Cilembang", "007", "002", "46123", "32.78.01.1003", "Sepatu lari dua pasang", -45},
		{"Wati Handayani", "081320120013", "Jl. Argasari No. 2", "Argasari", "001", "004", "46122", "32.78.01.1004", "", -38},
		{"Dian Permata", "081320120014", "Jl. Raya Singaparna No. 90", "Sukamenak", "002", "002", "46415", "32.06.39.2002", "Pelanggan cabang Singaparna", -30},
		{"Rudi Hartono", "081320120015", "Jl. Sukaratu No. 11", "Sukaratu", "003", "001", "46416", "32.06.39.2003", "", -24},
		{"Tini Kartini", "081320120016", "Jl. Banjarsari No. 6", "Banjarsari", "001", "003", "46416", "32.06.39.2004", "", -17},
		{"Fajar Nugroho", "081320120017", "Jl. Tugujaya No. 88", "Tugujaya", "008", "002", "46125", "32.78.01.1005", "Pelanggan baru dari promo", -9},
		{"Intan Puspita", "081320120018", "Jl. Panglayungan No. 19", "Panglayungan", "004", "001", "46134", "32.78.02.1001", "", -4},
	}
	for _, p := range pelanggans {
		var id int64
		err := d.tx.QueryRowContext(d.ctx, `
			INSERT INTO pelanggan (nama, nomor_telepon, catatan, tanggal_daftar)
			VALUES ($1,$2,$3,$4)
			ON CONFLICT (nama, nomor_telepon) DO NOTHING RETURNING id`,
			p.nama, p.telepon, p.catatan,
			d.hari(p.daftarHari, 9, 0).Format("2006-01-02")).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			err = d.tx.QueryRowContext(d.ctx,
				`SELECT id FROM pelanggan WHERE nama=$1 AND nomor_telepon=$2`,
				p.nama, p.telepon).Scan(&id)
		}
		if err != nil {
			return fmt.Errorf("seed pelanggan %s: %w", p.nama, err)
		}
		// Alamat utama hanya dibuat bila pelanggan belum punya.
		var alamatID int64
		err = d.tx.QueryRowContext(d.ctx, `
			INSERT INTO alamat_pelanggan (pelanggan_id, label, jalan, kampung,
				rt, rw, kode_pos, desa_kode, luar_wilayah, utama, aktif)
			SELECT $1,'Rumah',$2,$3,$4,$5,$6,$7,false,true,true
			WHERE NOT EXISTS (SELECT 1 FROM alamat_pelanggan
				WHERE pelanggan_id=$1 AND utama AND aktif)
			RETURNING id`,
			id, p.jalan, p.kampung, p.rt, p.rw, p.kodePos, p.desa).Scan(&alamatID)
		if errors.Is(err, sql.ErrNoRows) {
			err = d.tx.QueryRowContext(d.ctx, `
				SELECT id FROM alamat_pelanggan
				WHERE pelanggan_id=$1 AND utama AND aktif ORDER BY id LIMIT 1`,
				id).Scan(&alamatID)
		}
		if err != nil {
			return fmt.Errorf("seed alamat %s: %w", p.nama, err)
		}
		d.pelanggan = append(d.pelanggan, demoPelanggan{
			id: id, nama: p.nama, telepon: p.telepon, alamatID: alamatID,
			alamat:   fmt.Sprintf("%s, %s RT %s/RW %s", p.jalan, p.kampung, p.rt, p.rw),
			desaKode: p.desa,
		})
	}
	return nil
}

// seedPengaturan mengisi pengaturan gerai yang masih kosong/bawaan saja.
func (d *demoSeed) seedPengaturan() error {
	isi := []struct{ kunci, nilai, kosong string }{}
	if d.cfg.Aktif(configloader.FiturTransfer) {
		isi = append(isi,
			struct{ kunci, nilai, kosong string }{"transfer.namaBank", `"BCA"`, `""`},
			struct{ kunci, nilai, kosong string }{"transfer.nomorRekening", `"1234567890"`, `""`},
			struct{ kunci, nilai, kosong string }{"transfer.atasNamaRekening", `"WangiKiloan Laundry"`, `""`})
	}
	for _, s := range isi {
		if err := d.exec(`
			UPDATE pengaturan SET nilai=$2::jsonb
			WHERE kunci=$1 AND nilai=$3::jsonb`, s.kunci, s.nilai, s.kosong); err != nil {
			return fmt.Errorf("seed pengaturan %s: %w", s.kunci, err)
		}
	}
	return nil
}

// --- Master fitur: promo, paket, saldo, stok ---

func (d *demoSeed) seedFiturMaster() error {
	if d.cfg.Aktif(configloader.FiturPromoVoucher) {
		if err := d.seedPromo(); err != nil {
			return err
		}
	}
	if d.cfg.Aktif(configloader.FiturPaketLangganan) {
		if err := d.seedPaketSaldo(); err != nil {
			return err
		}
	}
	if d.cfg.Aktif(configloader.FiturStokBahan) {
		if err := d.seedStok(); err != nil {
			return err
		}
	}
	return nil
}

func (d *demoSeed) seedPromo() error {
	promos := []struct {
		nama, jenis, kode string
		nilai, minimal    int64
		batas             int
		mulai, berakhir   int // offset hari dari hari ini
		terpakai          int
	}{
		{"Hemat Akhir Bulan", "PERSEN", "HEMAT10", 10, 30000, 100, -20, 20, 8},
		{"Potongan Pelanggan Baru", "NOMINAL", "BARU5RB", 5000, 25000, 50, -10, 40, 4},
		{"Cuci Bed Cover", "PERSEN", "BED15", 15, 50000, 30, -60, -5, 12},
		{"Promo Gajian", "PERSEN", "GAJIAN15", 15, 40000, 60, 3, 17, 0},
	}
	for _, p := range promos {
		var promoID int64
		err := d.tx.QueryRowContext(d.ctx, `
			INSERT INTO promo (nama_promo, jenis_diskon, nilai_diskon,
				tanggal_mulai, tanggal_berakhir, batas_pemakaian,
				minimal_transaksi, aktif)
			SELECT $1,$2,$3,$4::date,$5::date,$6,$7,true
			WHERE NOT EXISTS (SELECT 1 FROM promo WHERE nama_promo=$1)
			RETURNING id`,
			p.nama, p.jenis, p.nilai,
			d.hari(p.mulai, 0, 0).Format("2006-01-02"),
			d.hari(p.berakhir, 0, 0).Format("2006-01-02"),
			p.batas, p.minimal).Scan(&promoID)
		if errors.Is(err, sql.ErrNoRows) {
			err = d.tx.QueryRowContext(d.ctx,
				`SELECT id FROM promo WHERE nama_promo=$1`, p.nama).Scan(&promoID)
		}
		if err != nil {
			return fmt.Errorf("seed promo %s: %w", p.nama, err)
		}
		// Kode utama tetap tersedia untuk dicoba pengguna.
		if err := d.exec(`
			INSERT INTO voucher (promo_id, kode_voucher, dibuat_pada)
			VALUES ($1,$2,$3) ON CONFLICT (kode_voucher) DO NOTHING`,
			promoID, p.kode, d.hari(p.mulai, 8, 0)); err != nil {
			return fmt.Errorf("seed voucher %s: %w", p.kode, err)
		}
		// Voucher terpakai individual menopang angka pemakaian promo;
		// sebagian ditautkan ke transaksi demo.
		for i := 0; i < p.terpakai; i++ {
			kode := fmt.Sprintf("%s-%03d", p.kode, i+1)
			var voucherID int64
			err := d.tx.QueryRowContext(d.ctx, `
				INSERT INTO voucher (promo_id, kode_voucher, status_pakai, dibuat_pada)
				VALUES ($1,$2,true,$3)
				ON CONFLICT (kode_voucher) DO NOTHING RETURNING id`,
				promoID, kode, d.hari(p.mulai+i, 9, 0)).Scan(&voucherID)
			if errors.Is(err, sql.ErrNoRows) {
				continue // sudah ada dari seed sebelumnya
			}
			if err != nil {
				return fmt.Errorf("seed voucher terpakai %s: %w", kode, err)
			}
			if p.kode == "HEMAT10" {
				d.voucher = append(d.voucher, voucherID)
			}
		}
	}
	return nil
}

func (d *demoSeed) seedPaketSaldo() error {
	pakets := []struct {
		nama              string
		harga, nilaiSaldo int64
		kuotaKg           float64
		masa              int
	}{
		{"Paket Hemat Saldo", 60000, 70000, 0, 30},
		{"Paket Keluarga Saldo", 150000, 180000, 0, 45},
		{"Paket Kuota 20 Kg", 120000, 0, 20, 30},
		{"Paket Kuota 50 Kg", 275000, 0, 50, 60},
	}
	for _, p := range pakets {
		var id int64
		err := d.tx.QueryRowContext(d.ctx, `
			INSERT INTO paket_langganan (nama_paket, harga_paket, nilai_saldo,
				kuota_kg, masa_berlaku_hari)
			SELECT $1,$2,$3,$4,$5
			WHERE NOT EXISTS (SELECT 1 FROM paket_langganan WHERE nama_paket=$1)
			RETURNING id`,
			p.nama, p.harga, p.nilaiSaldo, p.kuotaKg, p.masa).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			err = d.tx.QueryRowContext(d.ctx,
				`SELECT id FROM paket_langganan WHERE nama_paket=$1`, p.nama).Scan(&id)
		}
		if err != nil {
			return fmt.Errorf("seed paket %s: %w", p.nama, err)
		}
		d.paket[p.nama] = id
	}

	// Saldo pelanggan: campuran aktif dan satu yang sudah kedaluwarsa.
	// Hanya dibuat bila pelanggan belum punya saldo paket itu, dan hanya
	// saldo demo (mutasi pembelian bertanda) yang boleh dipotong transaksi.
	kasirID := d.pegawai["kasir"]
	saldos := []struct {
		pelangganIdx int
		paket        string
		mulaiHari    int
		metode       string
	}{
		{0, "Paket Keluarga Saldo", -12, "TRANSFER"},
		{1, "Paket Kuota 20 Kg", -8, "TUNAI"},
		{2, "Paket Hemat Saldo", -20, "QRIS"},
		{3, "Paket Kuota 50 Kg", -25, "TRANSFER"},
		{4, "Paket Hemat Saldo", -5, "TUNAI"},
		{7, "Paket Hemat Saldo", -40, "TUNAI"}, // kedaluwarsa
		{8, "Paket Kuota 20 Kg", -3, "QRIS"},
		{10, "Paket Keluarga Saldo", -15, "TRANSFER"},
	}
	detailPaket := map[string]struct {
		harga, nilai int64
		kuota        float64
		masa         int
	}{}
	for _, p := range pakets {
		detailPaket[p.nama] = struct {
			harga, nilai int64
			kuota        float64
			masa         int
		}{p.harga, p.nilaiSaldo, p.kuotaKg, p.masa}
	}
	for _, s := range saldos {
		pel := d.pelanggan[s.pelangganIdx]
		paketID := d.paket[s.paket]
		dp := detailPaket[s.paket]
		mulai := d.hari(s.mulaiHari, 10, 0)
		berakhir := mulai.AddDate(0, 0, dp.masa)

		var saldoID int64
		var sisa int64
		var kuota float64
		err := d.tx.QueryRowContext(d.ctx, `
			SELECT sp.id, sp.sisa_saldo, sp.sisa_kuota_kg
			FROM saldo_pelanggan sp
			WHERE sp.pelanggan_id=$1 AND sp.paket_langganan_id=$2
			  AND EXISTS (SELECT 1 FROM mutasi_saldo ms
				WHERE ms.saldo_pelanggan_id=sp.id AND ms.jenis='PEMBELIAN'
				  AND ms.keterangan LIKE '%(data demo)%')
			ORDER BY sp.id LIMIT 1`, pel.id, paketID).Scan(&saldoID, &sisa, &kuota)
		if errors.Is(err, sql.ErrNoRows) {
			// Jangan membuat saldo demo di atas saldo asli pelanggan.
			var adaAsli bool
			if err := d.tx.QueryRowContext(d.ctx, `
				SELECT EXISTS(SELECT 1 FROM saldo_pelanggan
					WHERE pelanggan_id=$1 AND paket_langganan_id=$2)`,
				pel.id, paketID).Scan(&adaAsli); err != nil {
				return err
			}
			if adaAsli {
				continue
			}
			err = d.tx.QueryRowContext(d.ctx, `
				INSERT INTO saldo_pelanggan (pelanggan_id, paket_langganan_id,
					sisa_kuota_kg, sisa_saldo, tanggal_mulai, tanggal_berakhir, dibuat_pada)
				VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
				pel.id, paketID, dp.kuota, dp.nilai,
				mulai.Format("2006-01-02"), berakhir.Format("2006-01-02"),
				mulai).Scan(&saldoID)
			if err != nil {
				return fmt.Errorf("seed saldo %s: %w", pel.nama, err)
			}
			sisa, kuota = dp.nilai, dp.kuota
			if err := d.exec(`
				INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis,
					perubahan_saldo, perubahan_kuota_kg, keterangan,
					metode_pembayaran, jumlah_bayar, pegawai_id, dibuat_pada)
				VALUES ($1,'PEMBELIAN',$2,$3,$4,$5,$6,$7,$8)`,
				saldoID, dp.nilai, dp.kuota,
				"Pembelian "+s.paket+" (data demo)", s.metode, dp.harga,
				kasirID, mulai); err != nil {
				return fmt.Errorf("seed mutasi saldo %s: %w", pel.nama, err)
			}
		} else if err != nil {
			return fmt.Errorf("seed saldo %s: %w", pel.nama, err)
		}
		if berakhir.After(d.anchor) {
			d.saldoDemo[pel.id] = &demoSaldo{
				id: saldoID, sisa: sisa, kuota: kuota, berakhir: berakhir}
		}
	}
	return nil
}

func (d *demoSeed) seedStok() error {
	type stokSeed struct {
		nama, satuan  string
		jumlah, batas float64
	}
	daftar := []stokSeed{
		{"Deterjen Cair", "liter", 18.5, 5},
		{"Pewangi Lavender", "liter", 7.2, 3},
		{"Pewangi Sakura", "liter", 2.4, 3}, // di bawah batas, penanda isi ulang
		{"Pemutih Pakaian", "liter", 4.0, 2},
		{"Plastik Kemasan 40x60", "pcs", 340, 100},
		{"Plastik Kemasan 50x75", "pcs", 180, 50},
		{"Hanger Kawat", "pcs", 120, 40},
		{"Label Nota", "roll", 6, 2},
	}
	for kodeCabang, cabangID := range d.cabang {
		faktor := 1.0
		if kodeCabang == "SGP" {
			faktor = 0.55
		}
		for _, s := range daftar {
			jumlah := math.Round(s.jumlah*faktor*10) / 10
			var stokID int64
			err := d.tx.QueryRowContext(d.ctx, `
				INSERT INTO stok_bahan (cabang_id, nama_bahan, satuan,
					jumlah_stok, batas_minimum)
				VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (cabang_id, nama_bahan) DO NOTHING RETURNING id`,
				cabangID, s.nama, s.satuan, jumlah, s.batas).Scan(&stokID)
			if errors.Is(err, sql.ErrNoRows) {
				continue // stok asli pengguna, jangan disentuh
			}
			if err != nil {
				return fmt.Errorf("seed stok %s: %w", s.nama, err)
			}
			// Riwayat mutasi masuk dan pemakaian beberapa hari terakhir.
			mutasi := []struct {
				jenis, keterangan string
				jumlah            float64
				hari              int
			}{
				{"MASUK", "Pembelian dari distributor", jumlah, -14},
				{"KELUAR", "Pemakaian operasional", math.Round(jumlah*0.18*10) / 10, -7},
				{"KELUAR", "Pemakaian operasional", math.Round(jumlah*0.12*10) / 10, -2},
			}
			for _, m := range mutasi {
				if m.jumlah <= 0 {
					continue
				}
				if err := d.exec(`
					INSERT INTO mutasi_stok (stok_bahan_id, pegawai_id, jenis,
						jumlah, keterangan, dibuat_pada)
					VALUES ($1,$2,$3,$4,$5,$6)`,
					stokID, d.pegawai["operator"], m.jenis, m.jumlah,
					m.keterangan, d.hari(m.hari, 9, 30)); err != nil {
					return fmt.Errorf("seed mutasi stok %s: %w", s.nama, err)
				}
			}
		}
	}
	return nil
}

// --- Transaksi ---

func (d *demoSeed) nomorNota(prefix string, masuk time.Time) (string, error) {
	for {
		kunci := prefix + masuk.Format("20060102")
		d.notaUrut[kunci]++
		nota := fmt.Sprintf("%s-%s-%03d", prefix,
			masuk.Format("20060102"), d.notaUrut[kunci])
		var ada bool
		if err := d.tx.QueryRowContext(d.ctx,
			`SELECT EXISTS(SELECT 1 FROM transaksi WHERE nomor_nota=$1)`,
			nota).Scan(&ada); err != nil {
			return "", err
		}
		if !ada {
			return nota, nil
		}
	}
}

func bulat500(n int64) int64 {
	return int64(math.Round(float64(n)/500.0)) * 500
}

func (d *demoSeed) seedTransaksi() error {
	var sudah bool
	if err := d.tx.QueryRowContext(d.ctx, `
		SELECT EXISTS(SELECT 1 FROM riwayat_status_transaksi
			WHERE catatan='data demo awal')`).Scan(&sudah); err != nil {
		return err
	}
	if sudah {
		return nil
	}

	p3 := d.cfg.Aktif(configloader.FiturBanyakCabang)
	layananUtama := []string{
		"KILOAN-REGULER", "KILOAN-REGULER", "KILOAN-REGULER",
		"KILOAN-EKSPRES", "CUCI-KERING-LIPAT", "SETRIKA-SAJA",
		"KILOAN-KILAT", "SATUAN-KEMEJA", "SATUAN-SELIMUT",
		"SATUAN-BEDCOVER", "SATUAN-JAS", "SATUAN-SEPATU",
	}
	bank := []string{"BCA", "BRI", "Mandiri", "BNI"}
	itemSatuan := map[string][]string{
		"SATUAN-KEMEJA":   {"Kemeja putih", "Kemeja batik", "Kemeja flanel"},
		"SATUAN-JAS":      {"Jas hitam", "Jas navy"},
		"SATUAN-SELIMUT":  {"Selimut tebal", "Selimut tipis"},
		"SATUAN-BEDCOVER": {"Bed cover king", "Bed cover queen"},
		"SATUAN-SEPATU":   {"Sepatu lari", "Sepatu kulit"},
	}

	const totalTransaksi = 72
	for i := 0; i < totalTransaksi; i++ {
		// Sebaran umur: hari ini dan kemarin ramai, sisanya 2-35 hari lalu.
		var umur int
		switch {
		case i < 6:
			umur = 0
		case i < 12:
			umur = 1
		default:
			umur = 2 + (i*37)%34
		}
		masuk := d.hari(-umur, 8+(i*3)%10, (i*17)%60)
		pel := d.pelanggan[(i*7+i/5)%len(d.pelanggan)]

		cabangKode, prefix := "PUSAT", "PST"
		kasirUsername := "kasir"
		if p3 && i%4 == 3 {
			cabangKode, prefix = "SGP", "SGP"
			kasirUsername = "kasir2"
		}
		cabangID := d.cabang[cabangKode]
		pegawaiID := d.pegawai[kasirUsername]
		if pegawaiID == 0 {
			pegawaiID = d.pegawai["kasir"]
		}

		// Baris layanan: satu utama, kadang ditambah satuan.
		type baris struct {
			kode   string
			kg     float64
			item   int
			sub    int64
			durasi int
		}
		var bariss []baris
		kodeUtama := layananUtama[i%len(layananUtama)]
		utama := d.layanan[kodeUtama]
		b := baris{kode: kodeUtama, durasi: utama.durasi}
		if utama.jenis == "KILOAN" {
			b.kg = 2.0 + float64(d.rng.Intn(14))*0.5
			b.sub = int64(math.Round(b.kg * float64(utama.tarif)))
		} else {
			b.item = 1 + d.rng.Intn(3)
			b.sub = int64(b.item) * utama.tarif
		}
		bariss = append(bariss, b)
		if i%4 == 1 && utama.jenis == "KILOAN" {
			tambahan := d.layanan["SATUAN-KEMEJA"]
			item := 1 + d.rng.Intn(2)
			bariss = append(bariss, baris{
				kode: "SATUAN-KEMEJA", item: item,
				sub: int64(item) * tambahan.tarif, durasi: tambahan.durasi})
		}
		var subtotal int64
		durasiMaks := 0
		totalKg := 0.0
		for _, x := range bariss {
			subtotal += x.sub
			totalKg += x.kg
			if x.durasi > durasiMaks {
				durasiMaks = x.durasi
			}
		}
		siap := masuk.Add(time.Duration(durasiMaks) * time.Hour)
		estimasi := siap

		// Status mengikuti umur transaksi.
		status := "SUDAH_DIAMBIL"
		switch {
		case umur == 0 && i%2 == 0:
			status = "DITERIMA"
		case umur == 0:
			status = "DIPROSES"
		case umur == 1 && siap.After(d.anchor):
			status = "DIPROSES"
		case umur <= 3:
			status = "SIAP_DIAMBIL"
		case umur <= 8 && i%3 != 0:
			status = "SIAP_DIAMBIL" // sebagian terlambat diambil: pengingat
		case i%17 == 8:
			status = "DIBATALKAN"
		}
		if status == "SIAP_DIAMBIL" && siap.After(d.hari(0, 23, 59)) {
			status = "DIPROSES"
		}
		var waktuSiap, waktuAmbil any
		diperbarui := masuk
		if status == "SIAP_DIAMBIL" || status == "SUDAH_DIAMBIL" {
			waktuSiap = siap
			diperbarui = siap
		}
		if status == "SUDAH_DIAMBIL" {
			ambil := siap.Add(time.Duration(3+d.rng.Intn(28)) * time.Hour)
			if ambil.After(d.hari(0, 20, 0)) {
				ambil = d.hari(0, 16, 30)
			}
			waktuAmbil = ambil
			diperbarui = ambil
		}

		// Diskon voucher, potongan poin, ongkos antar jemput.
		var voucherID any
		var nilaiDiskon, potonganPoin, ongkos int64
		if len(d.voucher) > 0 && i%7 == 3 && subtotal >= 30000 &&
			status != "DIBATALKAN" {
			voucherID = d.voucher[0]
			d.voucher = d.voucher[1:]
			nilaiDiskon = subtotal * 10 / 100
		}
		if d.cfg.Aktif(configloader.FiturLoyalitas) && i%11 == 5 &&
			status != "DIBATALKAN" {
			potonganPoin = 2000
			if subtotal > 60000 {
				potonganPoin = 3000
			}
		}
		if d.cfg.Aktif(configloader.FiturAntarJemput) && i%5 == 2 &&
			status != "DIBATALKAN" {
			ongkos = 5000
			if cabangKode == "SGP" {
				ongkos = 8000
			}
		}
		total := subtotal - nilaiDiskon - potonganPoin + ongkos
		if total < 1000 {
			total = 1000
		}

		// Rencana pembayaran.
		type bayar struct {
			pada   time.Time
			jumlah int64
			metode string
			skema  string
			status string
		}
		var bayars []bayar
		statusBayar := "BELUM_LUNAS"
		if status != "DIBATALKAN" {
			metode := "TUNAI"
			if d.cfg.Aktif(configloader.FiturQris) {
				switch i % 5 {
				case 1:
					metode = "QRIS"
				case 2:
					if d.cfg.Aktif(configloader.FiturTransfer) {
						metode = "TRANSFER"
					}
				case 4:
					if _, ok := d.saldoDemo[pel.id]; ok {
						metode = "SALDO"
					} else {
						metode = "QRIS"
					}
				}
			}
			dp := d.cfg.SkemaPembayaran() == configloader.SkemaDPDanPelunasan
			switch {
			case i%10 == 0:
				// belum bayar sama sekali
			case dp && i%10 <= 3:
				jumlah := bulat500(total * 40 / 100)
				if jumlah <= 0 || jumlah >= total {
					jumlah = total / 2
				}
				bayars = append(bayars, bayar{masuk.Add(20 * time.Minute),
					jumlah, metode, "DP_DAN_PELUNASAN", "DP"})
				statusBayar = "DP"
			case dp && i%6 == 0 && umur > 2:
				awal := bulat500(total * 40 / 100)
				bayars = append(bayars,
					bayar{masuk.Add(20 * time.Minute), awal, metode,
						"DP_DAN_PELUNASAN", "DP"},
					bayar{siap, total - awal, "TUNAI",
						"DP_DAN_PELUNASAN", "LUNAS"})
				statusBayar = "LUNAS"
			default:
				skema := "BAYAR_LUNAS"
				if metode == "SALDO" {
					skema = "POTONG_SALDO"
				}
				pada := masuk.Add(20 * time.Minute)
				bayars = append(bayars, bayar{pada, total, metode, skema, "LUNAS"})
				statusBayar = "LUNAS"
			}
		}
		// Saldo demo tidak boleh minus: turunkan metode bila tidak cukup.
		for j := range bayars {
			if bayars[j].metode != "SALDO" {
				continue
			}
			saldo := d.saldoDemo[pel.id]
			if saldo == nil || (saldo.sisa < bayars[j].jumlah &&
				!(saldo.kuota >= totalKg && totalKg > 0 &&
					bayars[j].jumlah == total)) {
				bayars[j].metode = "QRIS"
				if bayars[j].skema == "POTONG_SALDO" {
					bayars[j].skema = "BAYAR_LUNAS"
				}
			}
		}

		nota, err := d.nomorNota(prefix, masuk)
		if err != nil {
			return err
		}
		var token any
		if d.cfg.Aktif(configloader.FiturPelacakan) {
			token = fmt.Sprintf("demo-%s-%03d",
				d.anchor.Format("20060102"), i+1)
		}
		alasan := ""
		if status == "DIBATALKAN" {
			alasan = "Pelanggan membatalkan pesanan"
		}
		var transaksiID int64
		err = d.tx.QueryRowContext(d.ctx, `
			INSERT INTO transaksi (nomor_nota, pelanggan_id, pegawai_id,
				cabang_id, voucher_id, tanggal_masuk, estimasi_selesai,
				subtotal, nilai_diskon, potongan_poin, ongkos_antar_jemput,
				total_harga, status_transaksi, status_pembayaran,
				alasan_pembatalan, waktu_pengambilan, token_pelacakan,
				dibuat_pada, diperbarui_pada, waktu_siap_diambil)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
				$17,$6,$18,$19)
			RETURNING id`,
			nota, pel.id, pegawaiID, cabangID, voucherID, masuk, estimasi,
			subtotal, nilaiDiskon, potonganPoin, ongkos, total, status,
			statusBayar, alasan, waktuAmbil, token, diperbarui,
			waktuSiap).Scan(&transaksiID)
		if err != nil {
			return fmt.Errorf("seed transaksi %s: %w", nota, err)
		}

		for _, x := range bariss {
			l := d.layanan[x.kode]
			var kg, item any
			if l.jenis == "KILOAN" {
				kg = x.kg
			} else {
				item = x.item
			}
			if err := d.exec(`
				INSERT INTO detail_transaksi (transaksi_id, layanan_id,
					jumlah_kg, jumlah_item, tarif_saat_transaksi, subtotal)
				VALUES ($1,$2,$3,$4,$5,$6)`,
				transaksiID, l.id, kg, item, l.tarif, x.sub); err != nil {
				return fmt.Errorf("seed detail %s: %w", nota, err)
			}
			if d.cfg.Aktif(configloader.FiturItemPakaian) && l.jenis == "SATUAN" {
				namaItem := itemSatuan[x.kode][i%len(itemSatuan[x.kode])]
				if err := d.exec(`
					INSERT INTO item_pakaian (transaksi_id, nama_item, jumlah,
						keterangan) VALUES ($1,$2,$3,'')`,
					transaksiID, namaItem, x.item); err != nil {
					return fmt.Errorf("seed item %s: %w", nota, err)
				}
			}
		}
		if d.cfg.Aktif(configloader.FiturItemPakaian) && utama.jenis == "KILOAN" && i%3 == 0 {
			for _, namaItem := range []string{"Kemeja", "Celana panjang", "Kaos"} {
				if err := d.exec(`
					INSERT INTO item_pakaian (transaksi_id, nama_item, jumlah,
						keterangan) VALUES ($1,$2,$3,'')`,
					transaksiID, namaItem, 2+d.rng.Intn(5)); err != nil {
					return fmt.Errorf("seed item %s: %w", nota, err)
				}
			}
		}

		jumlahCetak := 1
		if status == "SUDAH_DIAMBIL" {
			jumlahCetak = 2
		}
		if err := d.exec(`
			INSERT INTO nota (transaksi_id, tanggal_cetak, jumlah_rangkap,
				jumlah_cetak) VALUES ($1,$2,2,$3)`,
			transaksiID, masuk, jumlahCetak); err != nil {
			return fmt.Errorf("seed nota %s: %w", nota, err)
		}

		// Tahap proses dan riwayat status yang konsisten.
		tahap := []string{"PENCUCIAN", "PENGERINGAN", "PENYETRIKAAN", "SELESAI"}
		selesaiTahap := 0 // jumlah tahap yang sudah selesai
		switch status {
		case "DIPROSES":
			selesaiTahap = i % 3
		case "SIAP_DIAMBIL", "SUDAH_DIAMBIL":
			selesaiTahap = 4
		}
		langkah := time.Duration(durasiMaks) * time.Hour / 3
		if kodeUtama == "SETRIKA-SAJA" {
			tahap = []string{"PENYETRIKAAN", "SELESAI"}
			if status == "DIPROSES" {
				selesaiTahap = 0
			}
		}
		for ti, namaTahap := range tahap {
			if status == "DITERIMA" && ti > 0 {
				break
			}
			if status == "DIBATALKAN" && ti > 0 {
				break
			}
			mulai := masuk.Add(time.Duration(ti) * langkah)
			if namaTahap == "SELESAI" {
				mulai = siap
			}
			var selesai any
			if ti < selesaiTahap && namaTahap != "SELESAI" {
				selesai = masuk.Add(time.Duration(ti+1) * langkah)
			}
			if status == "DIPROSES" && ti > selesaiTahap {
				break
			}
			if err := d.exec(`
				INSERT INTO proses_pengerjaan (transaksi_id, tahap,
					waktu_mulai, waktu_selesai) VALUES ($1,$2,$3,$4)
				ON CONFLICT (transaksi_id, tahap) DO NOTHING`,
				transaksiID, namaTahap, mulai, selesai); err != nil {
				return fmt.Errorf("seed proses %s: %w", nota, err)
			}
		}

		riwayat := []struct {
			lama, baru, catatan string
			pada                time.Time
		}{{"", "DITERIMA", "transaksi dibuat", masuk}}
		if i == 0 {
			riwayat[0].catatan = "data demo awal"
		}
		if status != "DITERIMA" && status != "DIBATALKAN" {
			riwayat = append(riwayat, struct {
				lama, baru, catatan string
				pada                time.Time
			}{"DITERIMA", "DIPROSES", "cucian mulai diproses",
				masuk.Add(2 * time.Hour)})
		}
		if status == "SIAP_DIAMBIL" || status == "SUDAH_DIAMBIL" {
			riwayat = append(riwayat, struct {
				lama, baru, catatan string
				pada                time.Time
			}{"DIPROSES", "SIAP_DIAMBIL", "cucian siap diambil", siap})
		}
		if status == "SUDAH_DIAMBIL" {
			riwayat = append(riwayat, struct {
				lama, baru, catatan string
				pada                time.Time
			}{"SIAP_DIAMBIL", "SUDAH_DIAMBIL", "pengambilan dicatat",
				waktuAmbil.(time.Time)})
		}
		if status == "DIBATALKAN" {
			riwayat = append(riwayat, struct {
				lama, baru, catatan string
				pada                time.Time
			}{"DITERIMA", "DIBATALKAN", "pelanggan membatalkan pesanan",
				masuk.Add(3 * time.Hour)})
		}
		for _, r := range riwayat {
			if err := d.exec(`
				INSERT INTO riwayat_status_transaksi (transaksi_id,
					status_lama, status_baru, pegawai_id, catatan, dibuat_pada)
				VALUES ($1,$2,$3,$4,$5,$6)`,
				transaksiID, r.lama, r.baru, pegawaiID, r.catatan,
				r.pada); err != nil {
				return fmt.Errorf("seed riwayat %s: %w", nota, err)
			}
		}

		for _, bayar := range bayars {
			var uangDiterima, kembalian, saldoID any
			namaPengirim, bankPengirim := "", ""
			if bayar.metode == "TUNAI" {
				uang := int64(math.Ceil(float64(bayar.jumlah)/10000.0)) * 10000
				uangDiterima, kembalian = uang, uang-bayar.jumlah
			}
			if bayar.metode == "TRANSFER" {
				namaPengirim, bankPengirim = pel.nama, bank[i%len(bank)]
			}
			if bayar.metode == "SALDO" {
				saldo := d.saldoDemo[pel.id]
				saldoID = saldo.id
				if saldo.sisa >= bayar.jumlah {
					saldo.sisa -= bayar.jumlah
					if err := d.exec(`
						UPDATE saldo_pelanggan SET sisa_saldo=$2 WHERE id=$1`,
						saldo.id, saldo.sisa); err != nil {
						return err
					}
					if err := d.exec(`
						INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis,
							perubahan_saldo, keterangan, dibuat_pada)
						VALUES ($1,'PEMOTONGAN',$2,$3,$4)`,
						saldo.id, -bayar.jumlah,
						"Pembayaran transaksi "+nota, bayar.pada); err != nil {
						return err
					}
				} else {
					saldo.kuota -= totalKg
					if err := d.exec(`
						UPDATE saldo_pelanggan SET sisa_kuota_kg=$2 WHERE id=$1`,
						saldo.id, saldo.kuota); err != nil {
						return err
					}
					if err := d.exec(`
						INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis,
							perubahan_kuota_kg, keterangan, dibuat_pada)
						VALUES ($1,'PEMOTONGAN',$2,$3,$4)`,
						saldo.id, -totalKg,
						"Pembayaran kuota transaksi "+nota, bayar.pada); err != nil {
						return err
					}
				}
			}
			if err := d.exec(`
				INSERT INTO pembayaran (transaksi_id, pegawai_id,
					saldo_pelanggan_id, tanggal_bayar, jumlah_bayar,
					uang_diterima, kembalian, nama_pengirim, bank_pengirim,
					metode, skema, status_pembayaran)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
				transaksiID, pegawaiID, saldoID, bayar.pada, bayar.jumlah,
				uangDiterima, kembalian, namaPengirim, bankPengirim,
				bayar.metode, bayar.skema, bayar.status); err != nil {
				return fmt.Errorf("seed pembayaran %s: %w", nota, err)
			}
		}

		// Poin loyalitas mengikuti pembayaran lunas dan penukaran.
		if d.cfg.Aktif(configloader.FiturLoyalitas) && status != "DIBATALKAN" {
			if potonganPoin > 0 {
				if err := d.exec(`
					INSERT INTO poin_loyalitas (pelanggan_id, transaksi_id,
						jenis, jumlah_poin, tanggal_perolehan)
					VALUES ($1,$2,'PENUKARAN',$3,$4)`,
					pel.id, transaksiID, potonganPoin/100,
					masuk.Format("2006-01-02")); err != nil {
					return err
				}
			}
			if statusBayar == "LUNAS" {
				poin := int(total / 10000)
				if poin > 0 {
					if err := d.exec(`
						INSERT INTO poin_loyalitas (pelanggan_id, transaksi_id,
							jenis, jumlah_poin, tanggal_perolehan)
						VALUES ($1,$2,'PEROLEHAN',$3,$4)`,
						pel.id, transaksiID, poin,
						siap.Format("2006-01-02")); err != nil {
						return err
					}
				}
			}
		}

		// Jadwal antar jemput untuk transaksi berongkos.
		if ongkos > 0 {
			jenis, waktuJadwal, statusJadwal := "PENJEMPUTAN",
				masuk.Add(-time.Hour), "SELESAI"
			if status == "SIAP_DIAMBIL" {
				jenis = "PENGANTARAN"
				waktuJadwal = d.hari(1, 10, 0)
				statusJadwal = "TERJADWAL"
				if umur > 4 {
					waktuJadwal = d.hari(0, 15, 0)
					statusJadwal = "DALAM_PERJALANAN"
				}
			} else if status == "SUDAH_DIAMBIL" {
				jenis = "PENGANTARAN"
				waktuJadwal = waktuAmbil.(time.Time)
			}
			alamatCabang := "Jl. KHZ Mustofa No. 128, Yudanagara"
			desaCabang := "32.78.01.1001"
			if cabangKode == "SGP" {
				alamatCabang = "Jl. Raya Singaparna No. 45, Sukamenak"
				desaCabang = "32.06.39.2002"
			}
			asal, desaAsal, tujuan, desaTujuan := pel.alamat, pel.desaKode,
				alamatCabang, desaCabang
			if jenis == "PENGANTARAN" {
				asal, desaAsal, tujuan, desaTujuan = alamatCabang, desaCabang,
					pel.alamat, pel.desaKode
			}
			var kurirID any
			if id := d.pegawai["kurir"]; id != 0 {
				kurirID = id
			}
			if err := d.exec(`
				INSERT INTO jadwal_antar_jemput (transaksi_id, kurir_id,
					jenis, alamat, waktu_jadwal, ongkos, status_jadwal,
					alamat_pelanggan_id, alamat_asal, desa_asal_kode,
					alamat_tujuan, desa_tujuan_kode)
				VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
				transaksiID, kurirID, jenis, pel.alamat, waktuJadwal, ongkos,
				statusJadwal, pel.alamatID, asal, desaAsal, tujuan,
				desaTujuan); err != nil {
				return fmt.Errorf("seed jadwal %s: %w", nota, err)
			}
		}

		// Pesan WhatsApp siap diambil dan pengingat yang terlambat.
		if d.cfg.Aktif(configloader.FiturWhatsapp) &&
			(status == "SIAP_DIAMBIL" || status == "SUDAH_DIAMBIL") {
			sisa := total
			for _, bayar := range bayars {
				sisa -= bayar.jumlah
			}
			isi := fmt.Sprintf(
				"Halo %s, cucian Anda dengan nomor nota %s sudah siap diambil. Sisa tagihan Rp%d.",
				pel.nama, nota, sisa)
			terkirim := siap.Add(15 * time.Minute)
			if err := d.exec(`
				INSERT INTO pesan_whatsapp (transaksi_id, pelanggan_id, jenis,
					nomor_tujuan, isi, status, pegawai_id, dibuat_pada,
					terkirim_pada)
				VALUES ($1,$2,'SIAP_DIAMBIL',$3,$4,'TERKIRIM',$5,$6,$6)`,
				transaksiID, pel.id, pel.telepon, isi, pegawaiID,
				terkirim); err != nil {
				return fmt.Errorf("seed pesan %s: %w", nota, err)
			}
			if d.cfg.Aktif(configloader.FiturPengingat) &&
				status == "SIAP_DIAMBIL" && umur >= 5 {
				if err := d.exec(`
					INSERT INTO pengingat_pelanggan (pelanggan_id, batas_hari,
						tanggal_kirim, isi_pesan, status_kirim, transaksi_id)
					VALUES ($1,3,$2,$3,true,$4)`,
					pel.id, d.hari(-1, 9, 0), isi, transaksiID); err != nil {
					return fmt.Errorf("seed pengingat %s: %w", nota, err)
				}
				if err := d.exec(`
					INSERT INTO pesan_whatsapp (transaksi_id, pelanggan_id,
						jenis, nomor_tujuan, isi, status, pegawai_id,
						dibuat_pada, terkirim_pada)
					VALUES ($1,$2,'PENGINGAT',$3,$4,'TERKIRIM',$5,$6,$6)`,
					transaksiID, pel.id, pel.telepon, isi, pegawaiID,
					d.hari(-1, 9, 0)); err != nil {
					return fmt.Errorf("seed pesan pengingat %s: %w", nota, err)
				}
			}
		}
	}

	// Poin historis pelanggan setia supaya saldo poin terasa nyata.
	if d.cfg.Aktif(configloader.FiturLoyalitas) {
		for idx, poin := range []int{85, 64, 47, 38, 29} {
			pel := d.pelanggan[idx]
			if err := d.exec(`
				INSERT INTO poin_loyalitas (pelanggan_id, jenis, jumlah_poin,
					tanggal_perolehan)
				SELECT $1,'PEROLEHAN',$2,$3::date
				WHERE NOT EXISTS (SELECT 1 FROM poin_loyalitas
					WHERE pelanggan_id=$1 AND transaksi_id IS NULL)`,
				pel.id, poin,
				d.hari(-40-idx*3, 0, 0).Format("2006-01-02")); err != nil {
				return err
			}
		}
	}
	return nil
}

// --- Absensi dan komisi ---

func (d *demoSeed) seedOperasional() error {
	if !d.cfg.Aktif(configloader.FiturAbsensiKomisi) {
		return nil
	}
	var sudah bool
	if err := d.tx.QueryRowContext(d.ctx, `
		SELECT EXISTS(SELECT 1 FROM absensi WHERE catatan='Jadwal reguler')`).
		Scan(&sudah); err != nil {
		return err
	}
	if sudah {
		return nil
	}
	pegawaiAbsen := []string{"admin", "kasir", "kasir2", "kurir", "operator"}
	for hari := -13; hari <= 0; hari++ {
		tanggal := d.hari(hari, 0, 0)
		if tanggal.Weekday() == time.Sunday {
			continue // gerai tutup Minggu
		}
		for pi, username := range pegawaiAbsen {
			id := d.pegawai[username]
			if id == 0 {
				continue
			}
			if (hari+pi)%11 == 0 {
				continue // sesekali libur atau izin
			}
			masuk := d.hari(hari, 7, 45+(pi*7+hari+13)%30)
			var keluar any
			if hari < 0 {
				keluar = d.hari(hari, 16, 5+(pi*11)%50)
			}
			if err := d.exec(`
				INSERT INTO absensi (pegawai_id, tanggal, jam_masuk,
					jam_keluar, catatan) VALUES ($1,$2,$3,$4,'Jadwal reguler')
				ON CONFLICT (pegawai_id, tanggal) DO NOTHING`,
				id, tanggal.Format("2006-01-02"), masuk, keluar); err != nil {
				return fmt.Errorf("seed absensi %s: %w", username, err)
			}
		}
	}
	// Komisi dua periode terakhir, lima persen dari transaksi yang ditangani.
	for _, username := range []string{"kasir", "kasir2", "admin", "kurir"} {
		id := d.pegawai[username]
		if id == 0 {
			continue
		}
		for _, offsetBulan := range []int{-1, 0} {
			periode := d.anchor.AddDate(0, offsetBulan, 0).Format("2006-01")
			total := int64(180000 + d.rng.Intn(220000))
			if offsetBulan == 0 {
				total = total * int64(d.anchor.Day()) / 30
			}
			if err := d.exec(`
				INSERT INTO komisi_pegawai (pegawai_id, jenis_aturan,
					nilai_aturan, periode, total_komisi)
				VALUES ($1,'PERSEN',5,$2,$3)
				ON CONFLICT (pegawai_id, periode, jenis_aturan) DO NOTHING`,
				id, periode, total); err != nil {
				return fmt.Errorf("seed komisi %s: %w", username, err)
			}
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

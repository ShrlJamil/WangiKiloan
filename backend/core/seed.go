package core

import (
	"context"
	"database/sql"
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
	// Jalur cepat restart: satu query memeriksa kelengkapan dataset
	// demo untuk konfigurasi ini. Bila sudah lengkap, selesai di sini
	// tanpa hash argon2 dan tanpa ratusan query pemeriksaan satu-satu
	// yang di Railway membuat server lama belum listen.
	lengkap, err := seedDemoLengkap(ctx, db, cfg)
	if err != nil {
		return err
	}
	if lengkap {
		return nil
	}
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

	sekarang := time.Now().In(WIB)
	d := &demoSeed{
		ctx: ctx, tx: tx, cfg: cfg, hash: hash,
		anchor:    TanggalSaja(sekarang),
		sekarang:  sekarang,
		rng:       rand.New(rand.NewSource(20261227)),
		cabang:    map[string]int64{},
		pegawai:   map[string]int64{},
		layanan:   map[string]demoLayanan{},
		paket:     map[string]int64{},
		notaUrut:  map[string]int{},
		notaAda:   map[string]bool{},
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
	ctx      context.Context
	tx       *sql.Tx
	cfg      configloader.Konfigurasi
	hash     string
	anchor   time.Time
	sekarang time.Time
	rng      *rand.Rand

	cabang    map[string]int64
	pegawai   map[string]int64
	layanan   map[string]demoLayanan
	pelanggan []demoPelanggan
	paket     map[string]int64
	voucher   []int64 // voucher terpakai siap ditautkan ke transaksi
	notaUrut  map[string]int
	notaAda   map[string]bool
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

// lampau menahan waktu kejadian demo supaya tidak melewati saat seed
// berjalan. Jadwal dan masa berlaku yang memang di masa depan tidak
// melewati fungsi ini.
func (d *demoSeed) lampau(t time.Time) time.Time {
	if t.After(d.sekarang) {
		return d.sekarang
	}
	return t
}

func (d *demoSeed) exec(query string, args ...any) error {
	_, err := d.tx.ExecContext(d.ctx, query, args...)
	return err
}

// seedDemoLengkap memeriksa penanda dataset demo dalam satu query.
// Syaratnya mengikuti fitur aktif, jadi database P1 yang dinaikkan ke
// P3 tetap menjalankan seed penuh untuk melengkapi data fiturnya.
func seedDemoLengkap(ctx context.Context, db *sql.DB, cfg configloader.Konfigurasi) (bool, error) {
	syarat := []string{
		`EXISTS(SELECT 1 FROM cabang WHERE kode_cabang='PUSAT')`,
		`(SELECT count(*) FROM pegawai WHERE username IN ('pemilik','kasir','operator')) = 3`,
		`(SELECT count(*) FROM layanan WHERE kode_layanan IN
			('KILOAN-REGULER','KILOAN-EKSPRES','KILOAN-KILAT','CUCI-KERING-LIPAT',
			 'SETRIKA-SAJA','SATUAN-KEMEJA','SATUAN-JAS','SATUAN-SELIMUT',
			 'SATUAN-BEDCOVER','SATUAN-SEPATU')) = 10`,
		`(SELECT count(*) FROM pelanggan WHERE nomor_telepon LIKE '0813201200%') >= 18`,
		`(SELECT count(DISTINCT ap.pelanggan_id) FROM alamat_pelanggan ap
			JOIN pelanggan p ON p.id=ap.pelanggan_id
			WHERE p.nomor_telepon LIKE '0813201200%' AND ap.utama AND ap.aktif) >= 18`,
		`EXISTS(SELECT 1 FROM riwayat_status_transaksi WHERE catatan='data demo awal')`,
	}
	if cfg.Aktif(configloader.FiturBanyakCabang) {
		syarat = append(syarat, `EXISTS(SELECT 1 FROM cabang WHERE kode_cabang='SGP')`)
	}
	if cfg.Aktif(configloader.FiturHakAkses) {
		syarat = append(syarat,
			`(SELECT count(*) FROM pegawai WHERE username IN ('admin','kasir2')) = 2`)
	}
	if cfg.Aktif(configloader.FiturAntarJemput) {
		syarat = append(syarat, `EXISTS(SELECT 1 FROM pegawai WHERE username='kurir')`)
	}
	if cfg.Aktif(configloader.FiturPromoVoucher) {
		syarat = append(syarat,
			`(SELECT count(*) FROM promo WHERE nama_promo IN
				('Hemat Akhir Bulan','Potongan Pelanggan Baru','Cuci Bed Cover','Promo Gajian')) = 4`,
			`(SELECT count(*) FROM voucher WHERE kode_voucher IN
				('HEMAT10','BARU5RB','BED15','GAJIAN15')) = 4`)
	}
	if cfg.Aktif(configloader.FiturPaketLangganan) {
		syarat = append(syarat,
			`(SELECT count(*) FROM paket_langganan WHERE nama_paket IN
				('Paket Hemat Saldo','Paket Keluarga Saldo','Paket Kuota 20 Kg','Paket Kuota 50 Kg')) = 4`,
			`(SELECT count(*) FROM mutasi_saldo WHERE jenis='PEMBELIAN'
				AND keterangan LIKE '%(data demo)%') >= 8`)
	}
	if cfg.Aktif(configloader.FiturStokBahan) {
		jumlah := 8
		if cfg.Aktif(configloader.FiturBanyakCabang) {
			jumlah = 16
		}
		syarat = append(syarat, fmt.Sprintf(
			`(SELECT count(*) FROM stok_bahan WHERE nama_bahan IN
				('Deterjen Cair','Pewangi Lavender','Pewangi Sakura','Pemutih Pakaian',
				 'Plastik Kemasan 40x60','Plastik Kemasan 50x75','Hanger Kawat','Label Nota')) >= %d`,
			jumlah))
	}
	if cfg.Aktif(configloader.FiturAbsensiKomisi) {
		syarat = append(syarat,
			`EXISTS(SELECT 1 FROM absensi WHERE catatan='Jadwal reguler')`)
	}
	var lengkap bool
	err := db.QueryRowContext(ctx,
		`SELECT `+strings.Join(syarat, ` AND `)).Scan(&lengkap)
	return lengkap, err
}

// insertBatch menulis banyak baris dalam satu query VALUES.
// awalan berakhir dengan daftar kolom, akhiran misalnya
// "ON CONFLICT DO NOTHING".
func (d *demoSeed) insertBatch(awalan string, rows [][]any, akhiran string) error {
	if len(rows) == 0 {
		return nil
	}
	var q strings.Builder
	q.WriteString(awalan)
	q.WriteString(" VALUES ")
	var args []any
	kolom := len(rows[0])
	for i, row := range rows {
		if i > 0 {
			q.WriteString(",")
		}
		q.WriteString("(")
		for j := range row {
			if j > 0 {
				q.WriteString(",")
			}
			fmt.Fprintf(&q, "$%d", i*kolom+j+1)
		}
		q.WriteString(")")
		args = append(args, row...)
	}
	if akhiran != "" {
		q.WriteString(" ")
		q.WriteString(akhiran)
	}
	_, err := d.tx.ExecContext(d.ctx, q.String(), args...)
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
	{
		rows := make([][]any, 0, len(cabangs))
		kodes := make([]string, 0, len(cabangs))
		for _, c := range cabangs {
			rows = append(rows, []any{c.kode, c.nama, c.alamat, c.telepon,
				c.desa, c.kampung, c.rt, c.rw, c.kodePos, c.pusat})
			kodes = append(kodes, c.kode)
		}
		if err := d.insertBatch(`INSERT INTO cabang (kode_cabang, nama_cabang, alamat,
			nomor_telepon, desa_kode, kampung, rt, rw, kode_pos, pusat)`,
			rows, `ON CONFLICT (kode_cabang) DO NOTHING`); err != nil {
			return fmt.Errorf("seed cabang: %w", err)
		}
		hasil, err := d.tx.QueryContext(d.ctx,
			`SELECT kode_cabang, id FROM cabang WHERE kode_cabang = ANY($1)`, kodes)
		if err != nil {
			return err
		}
		defer hasil.Close()
		for hasil.Next() {
			var kode string
			var id int64
			if err := hasil.Scan(&kode, &id); err != nil {
				return err
			}
			d.cabang[kode] = id
		}
		if err := hasil.Err(); err != nil {
			return err
		}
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
	{
		rows := make([][]any, 0, len(pegawais))
		usernames := make([]string, 0, len(pegawais))
		for _, p := range pegawais {
			cabangID := d.cabang[p.cabang]
			if cabangID == 0 {
				cabangID = d.cabang["PUSAT"]
			}
			rows = append(rows, []any{cabangID, p.username, p.nama, p.telepon, p.jabatan, d.hash})
			usernames = append(usernames, p.username)
		}
		if err := d.insertBatch(`INSERT INTO pegawai (cabang_id, username, nama,
			nomor_telepon, jabatan, kata_sandi_hash)`,
			rows, `ON CONFLICT (username) DO NOTHING`); err != nil {
			return fmt.Errorf("seed pegawai: %w", err)
		}
		hasil, err := d.tx.QueryContext(d.ctx,
			`SELECT username, id FROM pegawai WHERE username = ANY($1)`, usernames)
		if err != nil {
			return err
		}
		for hasil.Next() {
			var username string
			var id int64
			if err := hasil.Scan(&username, &id); err != nil {
				hasil.Close()
				return err
			}
			d.pegawai[username] = id
		}
		hasil.Close()
		if err := hasil.Err(); err != nil {
			return err
		}
		// Peran hanya diisi bila pegawai belum punya peran sama sekali,
		// supaya checklist dan peran yang diubah pengguna tidak tertimpa.
		var peranRows [][]any
		for _, p := range pegawais {
			if p.peran != "" {
				peranRows = append(peranRows, []any{d.pegawai[p.username], p.peran})
			}
		}
		if len(peranRows) > 0 {
			var q strings.Builder
			q.WriteString(`INSERT INTO peran_pegawai (pegawai_id, peran_kode)
				SELECT v.pegawai_id, v.peran_kode FROM (VALUES `)
			var args []any
			for i, row := range peranRows {
				if i > 0 {
					q.WriteString(",")
				}
				fmt.Fprintf(&q, "($%d::bigint,$%d::text)", i*2+1, i*2+2)
				args = append(args, row...)
			}
			q.WriteString(`) AS v(pegawai_id, peran_kode)
				WHERE NOT EXISTS (SELECT 1 FROM peran_pegawai pp
					WHERE pp.pegawai_id = v.pegawai_id)`)
			if err := d.exec(q.String(), args...); err != nil {
				return fmt.Errorf("seed peran pegawai: %w", err)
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
	{
		rows := make([][]any, 0, len(layanans))
		kodes := make([]string, 0, len(layanans))
		jenis := map[string]string{}
		for _, l := range layanans {
			var perKg, perItem int64
			if l.jenis == "KILOAN" {
				perKg = l.tarif
			} else {
				perItem = l.tarif
			}
			rows = append(rows, []any{l.kode, l.nama, l.jenis, perKg, perItem, l.durasi})
			kodes = append(kodes, l.kode)
			jenis[l.kode] = l.jenis
		}
		if err := d.insertBatch(`INSERT INTO layanan (kode_layanan, nama_layanan,
			jenis_layanan, tarif_per_kg, tarif_per_item, durasi_jam)`,
			rows, `ON CONFLICT (kode_layanan) DO NOTHING`); err != nil {
			return fmt.Errorf("seed layanan: %w", err)
		}
		// Tarif yang berlaku sekarang dipakai untuk snapshot transaksi,
		// jadi perubahan tarif pengguna tetap dihormati.
		hasil, err := d.tx.QueryContext(d.ctx, `
			SELECT kode_layanan, id, tarif_per_kg, tarif_per_item, durasi_jam
			FROM layanan WHERE kode_layanan = ANY($1)`, kodes)
		if err != nil {
			return err
		}
		defer hasil.Close()
		for hasil.Next() {
			var kode string
			var id int64
			var tarifKg, tarifItem sql.NullInt64
			var durasi int
			if err := hasil.Scan(&kode, &id, &tarifKg, &tarifItem, &durasi); err != nil {
				return err
			}
			tarif := tarifKg.Int64
			if jenis[kode] == "SATUAN" {
				tarif = tarifItem.Int64
			}
			d.layanan[kode] = demoLayanan{id, jenis[kode], tarif, durasi}
		}
		if err := hasil.Err(); err != nil {
			return err
		}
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
	{
		rows := make([][]any, 0, len(pelanggans))
		telepons := make([]string, 0, len(pelanggans))
		for _, p := range pelanggans {
			rows = append(rows, []any{p.nama, p.telepon, p.catatan,
				d.hari(p.daftarHari, 9, 0).Format("2006-01-02")})
			telepons = append(telepons, p.telepon)
		}
		if err := d.insertBatch(`INSERT INTO pelanggan (nama, nomor_telepon, catatan, tanggal_daftar)`,
			rows, `ON CONFLICT (nama, nomor_telepon) DO NOTHING`); err != nil {
			return fmt.Errorf("seed pelanggan: %w", err)
		}
		idPelanggan := map[string]int64{}
		hasil, err := d.tx.QueryContext(d.ctx,
			`SELECT nomor_telepon, id FROM pelanggan WHERE nomor_telepon = ANY($1)`, telepons)
		if err != nil {
			return err
		}
		for hasil.Next() {
			var telepon string
			var id int64
			if err := hasil.Scan(&telepon, &id); err != nil {
				hasil.Close()
				return err
			}
			idPelanggan[telepon] = id
		}
		hasil.Close()
		if err := hasil.Err(); err != nil {
			return err
		}

		// Alamat utama hanya dibuat bila pelanggan belum punya.
		var q strings.Builder
		q.WriteString(`INSERT INTO alamat_pelanggan (pelanggan_id, label, jalan, kampung,
			rt, rw, kode_pos, desa_kode, luar_wilayah, utama, aktif)
			SELECT v.pelanggan_id,'Rumah',v.jalan,v.kampung,v.rt,v.rw,v.kode_pos,
				v.desa_kode,false,true,true
			FROM (VALUES `)
		var args []any
		for i, p := range pelanggans {
			if i > 0 {
				q.WriteString(",")
			}
			awal := i * 7
			fmt.Fprintf(&q, "($%d::bigint,$%d::text,$%d::text,$%d::text,$%d::text,$%d::text,$%d::text)",
				awal+1, awal+2, awal+3, awal+4, awal+5, awal+6, awal+7)
			args = append(args, idPelanggan[p.telepon], p.jalan, p.kampung,
				p.rt, p.rw, p.kodePos, p.desa)
		}
		q.WriteString(`) AS v(pelanggan_id,jalan,kampung,rt,rw,kode_pos,desa_kode)
			WHERE NOT EXISTS (SELECT 1 FROM alamat_pelanggan ap
				WHERE ap.pelanggan_id = v.pelanggan_id AND ap.utama AND ap.aktif)`)
		if err := d.exec(q.String(), args...); err != nil {
			return fmt.Errorf("seed alamat pelanggan: %w", err)
		}
		idAlamat := map[int64]int64{}
		hasilAlamat, err := d.tx.QueryContext(d.ctx, `
			SELECT pelanggan_id, min(id) FROM alamat_pelanggan
			WHERE utama AND aktif AND pelanggan_id = ANY($1)
			GROUP BY pelanggan_id`, func() []int64 {
			ids := make([]int64, 0, len(pelanggans))
			for _, p := range pelanggans {
				ids = append(ids, idPelanggan[p.telepon])
			}
			return ids
		}())
		if err != nil {
			return err
		}
		for hasilAlamat.Next() {
			var pelangganID, alamatID int64
			if err := hasilAlamat.Scan(&pelangganID, &alamatID); err != nil {
				hasilAlamat.Close()
				return err
			}
			idAlamat[pelangganID] = alamatID
		}
		hasilAlamat.Close()
		if err := hasilAlamat.Err(); err != nil {
			return err
		}
		for _, p := range pelanggans {
			id := idPelanggan[p.telepon]
			d.pelanggan = append(d.pelanggan, demoPelanggan{
				id: id, nama: p.nama, telepon: p.telepon, alamatID: idAlamat[id],
				alamat:   fmt.Sprintf("%s, %s RT %s/RW %s", p.jalan, p.kampung, p.rt, p.rw),
				desaKode: p.desa,
			})
		}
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
	if len(isi) > 0 {
		var q strings.Builder
		q.WriteString(`UPDATE pengaturan p SET nilai = v.nilai::jsonb
			FROM (VALUES `)
		var args []any
		for i, s := range isi {
			if i > 0 {
				q.WriteString(",")
			}
			fmt.Fprintf(&q, "($%d::text,$%d::text,$%d::text)", i*3+1, i*3+2, i*3+3)
			args = append(args, s.kunci, s.nilai, s.kosong)
		}
		q.WriteString(`) AS v(kunci,nilai,kosong)
			WHERE p.kunci = v.kunci AND p.nilai = v.kosong::jsonb`)
		if err := d.exec(q.String(), args...); err != nil {
			return fmt.Errorf("seed pengaturan: %w", err)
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
	{
		// Promo hanya ditambah bila namanya belum ada.
		var q strings.Builder
		q.WriteString(`INSERT INTO promo (nama_promo, jenis_diskon, nilai_diskon,
			tanggal_mulai, tanggal_berakhir, batas_pemakaian, minimal_transaksi, aktif)
			SELECT v.nama,v.jenis,v.nilai,v.mulai::date,v.berakhir::date,v.batas,v.minimal,true
			FROM (VALUES `)
		var args []any
		namas := make([]string, 0, len(promos))
		for i, p := range promos {
			if i > 0 {
				q.WriteString(",")
			}
			awal := i * 7
			fmt.Fprintf(&q, "($%d::text,$%d::text,$%d::bigint,$%d::text,$%d::text,$%d::int,$%d::bigint)",
				awal+1, awal+2, awal+3, awal+4, awal+5, awal+6, awal+7)
			args = append(args, p.nama, p.jenis, p.nilai,
				d.hari(p.mulai, 0, 0).Format("2006-01-02"),
				d.hari(p.berakhir, 0, 0).Format("2006-01-02"), p.batas, p.minimal)
			namas = append(namas, p.nama)
		}
		q.WriteString(`) AS v(nama,jenis,nilai,mulai,berakhir,batas,minimal)
			WHERE NOT EXISTS (SELECT 1 FROM promo pr WHERE pr.nama_promo = v.nama)`)
		if err := d.exec(q.String(), args...); err != nil {
			return fmt.Errorf("seed promo: %w", err)
		}
		idPromo := map[string]int64{}
		hasil, err := d.tx.QueryContext(d.ctx,
			`SELECT nama_promo, id FROM promo WHERE nama_promo = ANY($1)`, namas)
		if err != nil {
			return err
		}
		for hasil.Next() {
			var nama string
			var id int64
			if err := hasil.Scan(&nama, &id); err != nil {
				hasil.Close()
				return err
			}
			idPromo[nama] = id
		}
		hasil.Close()
		if err := hasil.Err(); err != nil {
			return err
		}

		// Kode utama tetap tersedia untuk dicoba pengguna, voucher
		// terpakai individual menopang angka pemakaian promo.
		var voucherRows [][]any
		for _, p := range promos {
			voucherRows = append(voucherRows,
				[]any{idPromo[p.nama], p.kode, false, d.lampau(d.hari(p.mulai, 8, 0))})
			for i := 0; i < p.terpakai; i++ {
				voucherRows = append(voucherRows, []any{idPromo[p.nama],
					fmt.Sprintf("%s-%03d", p.kode, i+1), true, d.lampau(d.hari(p.mulai+i, 9, 0))})
			}
		}
		if err := d.insertBatch(`INSERT INTO voucher (promo_id, kode_voucher, status_pakai, dibuat_pada)`,
			voucherRows, `ON CONFLICT (kode_voucher) DO NOTHING`); err != nil {
			return fmt.Errorf("seed voucher: %w", err)
		}
		// Voucher HEMAT10 terpakai yang belum tertaut transaksi siap
		// ditautkan ke transaksi demo.
		hasilVoucher, err := d.tx.QueryContext(d.ctx, `
			SELECT id FROM voucher
			WHERE kode_voucher LIKE 'HEMAT10-%' AND status_pakai
			  AND id NOT IN (SELECT voucher_id FROM transaksi WHERE voucher_id IS NOT NULL)
			ORDER BY kode_voucher`)
		if err != nil {
			return err
		}
		defer hasilVoucher.Close()
		for hasilVoucher.Next() {
			var id int64
			if err := hasilVoucher.Scan(&id); err != nil {
				return err
			}
			d.voucher = append(d.voucher, id)
		}
		if err := hasilVoucher.Err(); err != nil {
			return err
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
	{
		var q strings.Builder
		q.WriteString(`INSERT INTO paket_langganan (nama_paket, harga_paket, nilai_saldo,
			kuota_kg, masa_berlaku_hari)
			SELECT v.nama,v.harga,v.nilai,v.kuota,v.masa FROM (VALUES `)
		var args []any
		namas := make([]string, 0, len(pakets))
		for i, p := range pakets {
			if i > 0 {
				q.WriteString(",")
			}
			awal := i * 5
			fmt.Fprintf(&q, "($%d::text,$%d::bigint,$%d::bigint,$%d::numeric,$%d::int)",
				awal+1, awal+2, awal+3, awal+4, awal+5)
			args = append(args, p.nama, p.harga, p.nilaiSaldo, p.kuotaKg, p.masa)
			namas = append(namas, p.nama)
		}
		q.WriteString(`) AS v(nama,harga,nilai,kuota,masa)
			WHERE NOT EXISTS (SELECT 1 FROM paket_langganan pl WHERE pl.nama_paket = v.nama)`)
		if err := d.exec(q.String(), args...); err != nil {
			return fmt.Errorf("seed paket: %w", err)
		}
		hasil, err := d.tx.QueryContext(d.ctx,
			`SELECT nama_paket, id FROM paket_langganan WHERE nama_paket = ANY($1)`, namas)
		if err != nil {
			return err
		}
		defer hasil.Close()
		for hasil.Next() {
			var nama string
			var id int64
			if err := hasil.Scan(&nama, &id); err != nil {
				return err
			}
			d.paket[nama] = id
		}
		if err := hasil.Err(); err != nil {
			return err
		}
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
	{
		// Satu query membaca saldo demo yang sudah ada dan saldo asli
		// pelanggan untuk pasangan pelanggan-paket yang akan di-seed.
		type kunciSaldo struct{ pelangganID, paketID int64 }
		saldoAda := map[kunciSaldo]*demoSaldo{}
		adaAsli := map[kunciSaldo]bool{}
		pelangganIDs := make([]int64, 0, len(saldos))
		paketIDs := make([]int64, 0, len(saldos))
		for _, s := range saldos {
			pelangganIDs = append(pelangganIDs, d.pelanggan[s.pelangganIdx].id)
			paketIDs = append(paketIDs, d.paket[s.paket])
		}
		hasil, err := d.tx.QueryContext(d.ctx, `
			SELECT sp.pelanggan_id, sp.paket_langganan_id, sp.id,
				sp.sisa_saldo, sp.sisa_kuota_kg,
				EXISTS (SELECT 1 FROM mutasi_saldo ms
					WHERE ms.saldo_pelanggan_id=sp.id AND ms.jenis='PEMBELIAN'
					  AND ms.keterangan LIKE '%(data demo)%')
			FROM saldo_pelanggan sp
			WHERE sp.pelanggan_id = ANY($1) AND sp.paket_langganan_id = ANY($2)
			ORDER BY sp.id`, pelangganIDs, paketIDs)
		if err != nil {
			return err
		}
		for hasil.Next() {
			var pelangganID, paketID, id, sisa int64
			var kuota float64
			var demo bool
			if err := hasil.Scan(&pelangganID, &paketID, &id, &sisa, &kuota, &demo); err != nil {
				hasil.Close()
				return err
			}
			kunci := kunciSaldo{pelangganID, paketID}
			adaAsli[kunci] = true
			if demo {
				if _, ok := saldoAda[kunci]; !ok {
					saldoAda[kunci] = &demoSaldo{id: id, sisa: sisa, kuota: kuota}
				}
			}
		}
		hasil.Close()
		if err := hasil.Err(); err != nil {
			return err
		}

		// Saldo yang belum ada dibuat sekaligus, mutasi pembeliannya
		// menyusul dalam satu batch. Saldo asli pelanggan tidak disentuh.
		type saldoBaru struct {
			s   int // indeks saldos
			pel demoPelanggan
			dp  struct {
				harga, nilai int64
				kuota        float64
				masa         int
			}
			mulai    time.Time
			berakhir time.Time
		}
		var barus []saldoBaru
		var saldoRows [][]any
		for i, s := range saldos {
			pel := d.pelanggan[s.pelangganIdx]
			paketID := d.paket[s.paket]
			dp := detailPaket[s.paket]
			mulai := d.hari(s.mulaiHari, 10, 0)
			berakhir := mulai.AddDate(0, 0, dp.masa)
			kunci := kunciSaldo{pel.id, paketID}
			if ada := saldoAda[kunci]; ada != nil {
				if berakhir.After(d.anchor) {
					ada.berakhir = berakhir
					d.saldoDemo[pel.id] = ada
				}
				continue
			}
			if adaAsli[kunci] {
				continue
			}
			barus = append(barus, saldoBaru{i, pel, dp, mulai, berakhir})
			saldoRows = append(saldoRows, []any{pel.id, paketID, dp.kuota, dp.nilai,
				mulai.Format("2006-01-02"), berakhir.Format("2006-01-02"), mulai})
		}
		if len(saldoRows) > 0 {
			var q strings.Builder
			q.WriteString(`INSERT INTO saldo_pelanggan (pelanggan_id, paket_langganan_id,
				sisa_kuota_kg, sisa_saldo, tanggal_mulai, tanggal_berakhir, dibuat_pada) VALUES `)
			var args []any
			for i, row := range saldoRows {
				if i > 0 {
					q.WriteString(",")
				}
				awal := i * 7
				fmt.Fprintf(&q, "($%d,$%d,$%d,$%d,$%d,$%d,$%d)",
					awal+1, awal+2, awal+3, awal+4, awal+5, awal+6, awal+7)
				args = append(args, row...)
			}
			q.WriteString(` RETURNING pelanggan_id, id`)
			hasilBaru, err := d.tx.QueryContext(d.ctx, q.String(), args...)
			if err != nil {
				return fmt.Errorf("seed saldo: %w", err)
			}
			idBaru := map[int64]int64{}
			for hasilBaru.Next() {
				var pelangganID, id int64
				if err := hasilBaru.Scan(&pelangganID, &id); err != nil {
					hasilBaru.Close()
					return err
				}
				idBaru[pelangganID] = id
			}
			hasilBaru.Close()
			if err := hasilBaru.Err(); err != nil {
				return err
			}
			var mutasiRows [][]any
			for _, b := range barus {
				s := saldos[b.s]
				saldoID := idBaru[b.pel.id]
				mutasiRows = append(mutasiRows, []any{saldoID, b.dp.nilai, b.dp.kuota,
					"Pembelian " + s.paket + " (data demo)", s.metode, b.dp.harga,
					kasirID, b.mulai})
				if b.berakhir.After(d.anchor) {
					d.saldoDemo[b.pel.id] = &demoSaldo{
						id: saldoID, sisa: b.dp.nilai, kuota: b.dp.kuota, berakhir: b.berakhir}
				}
			}
			if err := d.insertBatch(`INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis,
				perubahan_saldo, perubahan_kuota_kg, keterangan,
				metode_pembayaran, jumlah_bayar, pegawai_id, dibuat_pada)`,
				func() [][]any {
					rows := make([][]any, 0, len(mutasiRows))
					for _, r := range mutasiRows {
						rows = append(rows, []any{r[0], "PEMBELIAN", r[1], r[2], r[3], r[4], r[5], r[6], r[7]})
					}
					return rows
				}(), ""); err != nil {
				return fmt.Errorf("seed mutasi saldo: %w", err)
			}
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
	{
		var rows [][]any
		for kodeCabang, cabangID := range d.cabang {
			faktor := 1.0
			if kodeCabang == "SGP" {
				faktor = 0.55
			}
			for _, s := range daftar {
				jumlah := math.Round(s.jumlah*faktor*10) / 10
				rows = append(rows, []any{cabangID, s.nama, s.satuan, jumlah, s.batas})
			}
		}
		// Hanya stok yang baru dibuat yang diberi riwayat mutasi;
		// stok asli pengguna tidak disentuh.
		var q strings.Builder
		q.WriteString(`INSERT INTO stok_bahan (cabang_id, nama_bahan, satuan,
			jumlah_stok, batas_minimum) VALUES `)
		var args []any
		for i, row := range rows {
			if i > 0 {
				q.WriteString(",")
			}
			awal := i * 5
			fmt.Fprintf(&q, "($%d,$%d,$%d,$%d,$%d)", awal+1, awal+2, awal+3, awal+4, awal+5)
			args = append(args, row...)
		}
		q.WriteString(` ON CONFLICT (cabang_id, nama_bahan) DO NOTHING
			RETURNING id, cabang_id, nama_bahan, jumlah_stok`)
		hasil, err := d.tx.QueryContext(d.ctx, q.String(), args...)
		if err != nil {
			return fmt.Errorf("seed stok: %w", err)
		}
		var mutasiRows [][]any
		for hasil.Next() {
			var stokID, cabangID int64
			var nama string
			var jumlah float64
			if err := hasil.Scan(&stokID, &cabangID, &nama, &jumlah); err != nil {
				hasil.Close()
				return err
			}
			for _, m := range []struct {
				jenis, keterangan string
				jumlah            float64
				hari              int
			}{
				{"MASUK", "Pembelian dari distributor", jumlah, -14},
				{"KELUAR", "Pemakaian operasional", math.Round(jumlah*0.18*10) / 10, -7},
				{"KELUAR", "Pemakaian operasional", math.Round(jumlah*0.12*10) / 10, -2},
			} {
				if m.jumlah <= 0 {
					continue
				}
				mutasiRows = append(mutasiRows, []any{stokID, d.pegawai["operator"],
					m.jenis, m.jumlah, m.keterangan, d.hari(m.hari, 9, 30)})
			}
		}
		hasil.Close()
		if err := hasil.Err(); err != nil {
			return err
		}
		if err := d.insertBatch(`INSERT INTO mutasi_stok (stok_bahan_id, pegawai_id, jenis,
			jumlah, keterangan, dibuat_pada)`, mutasiRows, ""); err != nil {
			return fmt.Errorf("seed mutasi stok: %w", err)
		}
	}

	return nil
}

// --- Transaksi ---

// nomorNota memilih nomor nota bebas dari himpunan yang sudah dimuat
// sekali di awal seedTransaksi, tanpa query per transaksi.
func (d *demoSeed) nomorNota(prefix string, masuk time.Time) string {
	for {
		kunci := prefix + masuk.Format("20060102")
		d.notaUrut[kunci]++
		nota := fmt.Sprintf("%s-%s-%03d", prefix,
			masuk.Format("20060102"), d.notaUrut[kunci])
		if !d.notaAda[nota] {
			d.notaAda[nota] = true
			return nota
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
	// Nomor nota yang sudah ada dimuat sekali supaya pemilihan nomor
	// demo tidak query per transaksi dan tidak menabrak data pengguna.
	hasilNota, err := d.tx.QueryContext(d.ctx, `SELECT nomor_nota FROM transaksi`)
	if err != nil {
		return err
	}
	for hasilNota.Next() {
		var nota string
		if err := hasilNota.Scan(&nota); err != nil {
			hasilNota.Close()
			return err
		}
		d.notaAda[nota] = true
	}
	hasilNota.Close()
	if err := hasilNota.Err(); err != nil {
		return err
	}

	// Seluruh dataset dikumpulkan dulu di memori, lalu ditulis per
	// tabel dalam satu batch. Baris anak menyimpan nomor nota di
	// kolom pertama, diganti id transaksi sesudah batch transaksi.
	var transaksiRows, detailRows, itemRows, notaRows, prosesRows,
		riwayatRows, pembayaranRows, mutasiSaldoRows, poinRows,
		jadwalRows, pesanRows, pengingatRows [][]any
	saldoBerubah := map[int64]*demoSaldo{}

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
		if umur == 0 {
			// Transaksi hari ini tidak boleh diterima di masa depan.
			// Tahan paling lambat tiga jam lalu supaya pembayaran dan
			// riwayat turunannya juga sudah lewat saat seed berjalan.
			batasMasuk := d.sekarang.Add(-3 * time.Hour)
			if masuk.After(batasMasuk) {
				masuk = batasMasuk.Add(-time.Duration(i*7) * time.Minute)
				if masuk.Before(d.anchor) {
					masuk = d.anchor.Add(time.Duration(i) * time.Minute)
					if masuk.After(d.sekarang) {
						masuk = d.sekarang.Add(-time.Duration(6-i) * time.Second)
					}
				}
			}
		}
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
		if (status == "SIAP_DIAMBIL" || status == "SUDAH_DIAMBIL") &&
			siap.After(d.sekarang) {
			// Cucian yang baru siap nanti belum siap, apalagi diambil.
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
			ambil = d.lampau(ambil)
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
				bayars = append(bayars, bayar{d.lampau(masuk.Add(20 * time.Minute)),
					jumlah, metode, "DP_DAN_PELUNASAN", "DP"})
				statusBayar = "DP"
			case dp && i%6 == 0 && umur > 2:
				awal := bulat500(total * 40 / 100)
				bayars = append(bayars,
					bayar{d.lampau(masuk.Add(20 * time.Minute)), awal, metode,
						"DP_DAN_PELUNASAN", "DP"},
					bayar{d.lampau(siap), total - awal, "TUNAI",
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

		nota := d.nomorNota(prefix, masuk)
		var token any
		if d.cfg.Aktif(configloader.FiturPelacakan) {
			token = fmt.Sprintf("demo-%s-%03d",
				d.anchor.Format("20060102"), i+1)
		}
		alasan := ""
		if status == "DIBATALKAN" {
			alasan = "Pelanggan membatalkan pesanan"
		}
		transaksiRows = append(transaksiRows, []any{nota, pel.id, pegawaiID,
			cabangID, voucherID, masuk, estimasi, subtotal, nilaiDiskon,
			potonganPoin, ongkos, total, status, statusBayar, alasan,
			waktuAmbil, token, masuk, diperbarui, waktuSiap})

		for _, x := range bariss {
			l := d.layanan[x.kode]
			var kg, item any
			if l.jenis == "KILOAN" {
				kg = x.kg
			} else {
				item = x.item
			}
			detailRows = append(detailRows, []any{nota, l.id, kg, item, l.tarif, x.sub})
			if d.cfg.Aktif(configloader.FiturItemPakaian) && l.jenis == "SATUAN" {
				namaItem := itemSatuan[x.kode][i%len(itemSatuan[x.kode])]
				itemRows = append(itemRows, []any{nota, namaItem, x.item, ""})
			}
		}
		if d.cfg.Aktif(configloader.FiturItemPakaian) && utama.jenis == "KILOAN" && i%3 == 0 {
			for _, namaItem := range []string{"Kemeja", "Celana panjang", "Kaos"} {
				itemRows = append(itemRows, []any{nota, namaItem, 2 + d.rng.Intn(5), ""})
			}
		}

		jumlahCetak := 1
		if status == "SUDAH_DIAMBIL" {
			jumlahCetak = 2
		}
		notaRows = append(notaRows, []any{nota, masuk, 2, jumlahCetak})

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
		// Tahap yang sedang berjalan harus sudah mulai. Bila pola
		// selesaiTahap menaruh mulainya di masa depan, mundur sampai
		// tahap berjalan benar-benar sudah dimulai saat seed berjalan.
		for selesaiTahap > 0 &&
			masuk.Add(time.Duration(selesaiTahap)*langkah).After(d.sekarang) {
			selesaiTahap--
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
			prosesRows = append(prosesRows, []any{nota, namaTahap, mulai, selesai})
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
			riwayatRows = append(riwayatRows, []any{nota, r.lama, r.baru, pegawaiID, r.catatan, r.pada})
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
					saldoBerubah[saldo.id] = saldo
					mutasiSaldoRows = append(mutasiSaldoRows, []any{saldo.id,
						"PEMOTONGAN", -bayar.jumlah, 0,
						"Pembayaran transaksi " + nota, bayar.pada})
				} else {
					saldo.kuota -= totalKg
					saldoBerubah[saldo.id] = saldo
					mutasiSaldoRows = append(mutasiSaldoRows, []any{saldo.id,
						"PEMOTONGAN", 0, -totalKg,
						"Pembayaran kuota transaksi " + nota, bayar.pada})
				}
			}
			pembayaranRows = append(pembayaranRows, []any{nota, pegawaiID,
				saldoID, bayar.pada, bayar.jumlah, uangDiterima, kembalian,
				namaPengirim, bankPengirim, bayar.metode, bayar.skema, bayar.status})
		}

		// Poin loyalitas mengikuti pembayaran lunas dan penukaran.
		if d.cfg.Aktif(configloader.FiturLoyalitas) && status != "DIBATALKAN" {
			if potonganPoin > 0 {
				poinRows = append(poinRows, []any{pel.id, nota, "PENUKARAN",
					potonganPoin / 100, masuk.Format("2006-01-02")})
			}
			if statusBayar == "LUNAS" {
				poin := int(total / 10000)
				if poin > 0 {
					poinRows = append(poinRows, []any{pel.id, nota, "PEROLEHAN",
						poin, d.lampau(siap).Format("2006-01-02")})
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
					waktuJadwal = d.lampau(d.hari(0, 15, 0))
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
			jadwalRows = append(jadwalRows, []any{nota, kurirID, jenis,
				pel.alamat, waktuJadwal, ongkos, statusJadwal, pel.alamatID,
				asal, desaAsal, tujuan, desaTujuan})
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
			terkirim := d.lampau(siap.Add(15 * time.Minute))
			pesanRows = append(pesanRows, []any{nota, pel.id, "SIAP_DIAMBIL",
				pel.telepon, isi, "TERKIRIM", pegawaiID, terkirim, terkirim})
			if d.cfg.Aktif(configloader.FiturPengingat) &&
				status == "SIAP_DIAMBIL" && umur >= 5 {
				pengingatRows = append(pengingatRows, []any{pel.id, 3,
					d.hari(-1, 9, 0), isi, true, nota})
				pesanRows = append(pesanRows, []any{nota, pel.id, "PENGINGAT",
					pel.telepon, isi, "TERKIRIM", pegawaiID,
					d.hari(-1, 9, 0), d.hari(-1, 9, 0)})
			}
		}
	}

	// Tulis seluruh dataset per tabel dalam satu batch.
	idTransaksi := map[string]int64{}
	{
		var q strings.Builder
		q.WriteString(`INSERT INTO transaksi (nomor_nota, pelanggan_id, pegawai_id,
			cabang_id, voucher_id, tanggal_masuk, estimasi_selesai,
			subtotal, nilai_diskon, potongan_poin, ongkos_antar_jemput,
			total_harga, status_transaksi, status_pembayaran,
			alasan_pembatalan, waktu_pengambilan, token_pelacakan,
			dibuat_pada, diperbarui_pada, waktu_siap_diambil) VALUES `)
		var args []any
		for i, row := range transaksiRows {
			if i > 0 {
				q.WriteString(",")
			}
			q.WriteString("(")
			for j := range row {
				if j > 0 {
					q.WriteString(",")
				}
				fmt.Fprintf(&q, "$%d", i*len(row)+j+1)
			}
			q.WriteString(")")
			args = append(args, row...)
		}
		q.WriteString(` RETURNING id, nomor_nota`)
		hasil, err := d.tx.QueryContext(d.ctx, q.String(), args...)
		if err != nil {
			return fmt.Errorf("seed transaksi: %w", err)
		}
		for hasil.Next() {
			var id int64
			var nota string
			if err := hasil.Scan(&id, &nota); err != nil {
				hasil.Close()
				return err
			}
			idTransaksi[nota] = id
		}
		hasil.Close()
		if err := hasil.Err(); err != nil {
			return err
		}
	}
	// Ganti nomor nota penanda di baris anak dengan id transaksi.
	gantiNota := func(rows [][]any, kolom int) {
		for _, row := range rows {
			row[kolom] = idTransaksi[row[kolom].(string)]
		}
	}
	for _, rows := range [][][]any{detailRows, itemRows, notaRows, prosesRows,
		riwayatRows, pembayaranRows, jadwalRows, pesanRows} {
		gantiNota(rows, 0)
	}
	gantiNota(poinRows, 1)
	gantiNota(pengingatRows, 5)

	for _, batch := range []struct {
		nama   string
		awalan string
		rows   [][]any
		akhir  string
	}{
		{"detail transaksi", `INSERT INTO detail_transaksi (transaksi_id, layanan_id,
			jumlah_kg, jumlah_item, tarif_saat_transaksi, subtotal)`, detailRows, ""},
		{"item pakaian", `INSERT INTO item_pakaian (transaksi_id, nama_item, jumlah, keterangan)`, itemRows, ""},
		{"nota", `INSERT INTO nota (transaksi_id, tanggal_cetak, jumlah_rangkap, jumlah_cetak)`, notaRows, ""},
		{"proses pengerjaan", `INSERT INTO proses_pengerjaan (transaksi_id, tahap,
			waktu_mulai, waktu_selesai)`, prosesRows, `ON CONFLICT (transaksi_id, tahap) DO NOTHING`},
		{"riwayat status", `INSERT INTO riwayat_status_transaksi (transaksi_id,
			status_lama, status_baru, pegawai_id, catatan, dibuat_pada)`, riwayatRows, ""},
		{"pembayaran", `INSERT INTO pembayaran (transaksi_id, pegawai_id,
			saldo_pelanggan_id, tanggal_bayar, jumlah_bayar, uang_diterima,
			kembalian, nama_pengirim, bank_pengirim, metode, skema,
			status_pembayaran)`, pembayaranRows, ""},
		{"mutasi saldo", `INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis,
			perubahan_saldo, perubahan_kuota_kg, keterangan, dibuat_pada)`, mutasiSaldoRows, ""},
		{"poin loyalitas", `INSERT INTO poin_loyalitas (pelanggan_id, transaksi_id,
			jenis, jumlah_poin, tanggal_perolehan)`, poinRows, ""},
		{"jadwal antar jemput", `INSERT INTO jadwal_antar_jemput (transaksi_id, kurir_id,
			jenis, alamat, waktu_jadwal, ongkos, status_jadwal,
			alamat_pelanggan_id, alamat_asal, desa_asal_kode,
			alamat_tujuan, desa_tujuan_kode)`, jadwalRows, ""},
		{"pesan whatsapp", `INSERT INTO pesan_whatsapp (transaksi_id, pelanggan_id,
			jenis, nomor_tujuan, isi, status, pegawai_id, dibuat_pada,
			terkirim_pada)`, pesanRows, ""},
		{"pengingat", `INSERT INTO pengingat_pelanggan (pelanggan_id, batas_hari,
			tanggal_kirim, isi_pesan, status_kirim, transaksi_id)`, pengingatRows, ""},
	} {
		if err := d.insertBatch(batch.awalan, batch.rows, batch.akhir); err != nil {
			return fmt.Errorf("seed %s: %w", batch.nama, err)
		}
	}
	// Sisa saldo demo sesudah pemotongan ditulis sekali per saldo.
	if len(saldoBerubah) > 0 {
		var q strings.Builder
		q.WriteString(`UPDATE saldo_pelanggan sp
			SET sisa_saldo = v.sisa, sisa_kuota_kg = v.kuota
			FROM (VALUES `)
		var args []any
		i := 0
		for _, saldo := range saldoBerubah {
			if i > 0 {
				q.WriteString(",")
			}
			fmt.Fprintf(&q, "($%d::bigint,$%d::bigint,$%d::numeric)", i*3+1, i*3+2, i*3+3)
			args = append(args, saldo.id, saldo.sisa, saldo.kuota)
			i++
		}
		q.WriteString(`) AS v(id,sisa,kuota) WHERE sp.id = v.id`)
		if err := d.exec(q.String(), args...); err != nil {
			return fmt.Errorf("seed sisa saldo: %w", err)
		}
	}

	// Poin historis pelanggan setia supaya saldo poin terasa nyata.
	if d.cfg.Aktif(configloader.FiturLoyalitas) {
		var q strings.Builder
		q.WriteString(`INSERT INTO poin_loyalitas (pelanggan_id, jenis, jumlah_poin,
			tanggal_perolehan)
			SELECT v.pelanggan_id,'PEROLEHAN',v.poin,v.tanggal::date
			FROM (VALUES `)
		var args []any
		for idx, poin := range []int{85, 64, 47, 38, 29} {
			if idx > 0 {
				q.WriteString(",")
			}
			fmt.Fprintf(&q, "($%d::bigint,$%d::int,$%d::text)", idx*3+1, idx*3+2, idx*3+3)
			args = append(args, d.pelanggan[idx].id, poin,
				d.hari(-40-idx*3, 0, 0).Format("2006-01-02"))
		}
		q.WriteString(`) AS v(pelanggan_id,poin,tanggal)
			WHERE NOT EXISTS (SELECT 1 FROM poin_loyalitas pl
				WHERE pl.pelanggan_id = v.pelanggan_id AND pl.transaksi_id IS NULL)`)
		if err := d.exec(q.String(), args...); err != nil {
			return fmt.Errorf("seed poin historis: %w", err)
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
	var absensiRows, komisiRows [][]any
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
			if masuk.After(d.sekarang) {
				continue // belum masuk kerja saat seed berjalan
			}
			var keluar any
			if hari < 0 {
				keluar = d.hari(hari, 16, 5+(pi*11)%50)
			}
			absensiRows = append(absensiRows, []any{id,
				tanggal.Format("2006-01-02"), masuk, keluar, "Jadwal reguler"})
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
			komisiRows = append(komisiRows, []any{id, "PERSEN", 5, periode, total})
		}
	}
	if err := d.insertBatch(`INSERT INTO absensi (pegawai_id, tanggal, jam_masuk,
		jam_keluar, catatan)`, absensiRows,
		`ON CONFLICT (pegawai_id, tanggal) DO NOTHING`); err != nil {
		return fmt.Errorf("seed absensi: %w", err)
	}
	if err := d.insertBatch(`INSERT INTO komisi_pegawai (pegawai_id, jenis_aturan,
		nilai_aturan, periode, total_komisi)`, komisiRows,
		`ON CONFLICT (pegawai_id, periode, jenis_aturan) DO NOTHING`); err != nil {
		return fmt.Errorf("seed komisi: %w", err)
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

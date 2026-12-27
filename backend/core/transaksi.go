package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	configloader "wangikiloan/backend/config-loader"
)

// DaftarkanTransaksi memasang endpoint transaksi inti: pencatatan kiloan
// dan satuan, nota, status proses, dan pengambilan.
func (a *App) DaftarkanTransaksi(e *echo.Echo) {
	masuk := e.Group("", a.WajibMasuk)
	// Daftar dan detail dipakai halaman Transaksi, Pengambilan, dan
	// Laporan Harian, jadi izin baca salah satu menu itu cukup.
	masuk.GET("/api/transactions", a.daftarTransaksi,
		a.WajibMenuAny("baca", "transaksi", "pengambilan", "laporan-harian"))
	masuk.POST("/api/transactions", a.buatTransaksi, a.WajibMenu("transaksi", "buat"))
	masuk.GET("/api/transactions/:id", a.detailTransaksi,
		a.WajibMenuAny("baca", "transaksi", "pengambilan", "laporan-harian"))
	masuk.POST("/api/transactions/:id/cancel", a.batalkanTransaksi, a.WajibMenu("transaksi", "ubah"))
	masuk.GET("/api/transactions/:id/receipt", a.notaTransaksi,
		a.WajibMenuAny("baca", "transaksi", "pengambilan"))
	masuk.PATCH("/api/transactions/:id/status", a.majukanStatus, a.WajibMenu("transaksi", "ubah"))
	masuk.POST("/api/transactions/:id/pickup", a.catatPengambilan, a.WajibMenu("pengambilan", "ubah"))
	masuk.GET("/api/transactions/:id/status-history", a.riwayatStatus,
		a.WajibMenuAny("baca", "pengambilan", "transaksi"))
}

type transaksi struct {
	ID                int64
	NomorNota         string
	PelangganID       int64
	NamaPelanggan     string
	TeleponPelanggan  string
	PegawaiID         int64
	CabangID          sql.NullInt64
	TanggalMasuk      time.Time
	EstimasiSelesai   time.Time
	Subtotal          int64
	NilaiDiskon       int64
	PotonganPoin      int64
	OngkosAntarJemput int64
	TotalHarga        int64
	TotalTerbayar     int64
	StatusTransaksi   string
	StatusPembayaran  string
	AlasanPembatalan  string
	WaktuPengambilan  sql.NullTime
	TokenPelacakan    sql.NullString
	TahapSaatIni      sql.NullString
	NamaLayanan       string
	WaktuSiapDiambil  sql.NullTime
	NamaCabang        string
	TotalKg           float64
	TotalItem         int64
	ProsesPengerjaan  []tahapProses
}

// tahapProses adalah satu tahap proses_pengerjaan untuk stepper daftar.
type tahapProses struct {
	Tahap        string     `json:"tahap"`
	WaktuMulai   *time.Time `json:"waktuMulai"`
	WaktuSelesai *time.Time `json:"waktuSelesai"`
}

func (t transaksi) sisaTagihan() int64 {
	sisa := t.TotalHarga - t.TotalTerbayar
	if sisa < 0 {
		return 0
	}
	return sisa
}

func (t transaksi) json() map[string]any {
	hasil := map[string]any{
		"idTransaksi":       t.ID,
		"nomorNota":         t.NomorNota,
		"idPelanggan":       t.PelangganID,
		"namaPelanggan":     t.NamaPelanggan,
		"nomorTelepon":      t.TeleponPelanggan,
		"tanggalMasuk":      WaktuJSON(t.TanggalMasuk),
		"estimasiSelesai":   WaktuJSON(t.EstimasiSelesai),
		"subtotal":          t.Subtotal,
		"nilaiDiskon":       t.NilaiDiskon,
		"potonganPoin":      t.PotonganPoin,
		"ongkosAntarJemput": t.OngkosAntarJemput,
		"totalHarga":        t.TotalHarga,
		"totalTerbayar":     t.TotalTerbayar,
		"sisaTagihan":       t.sisaTagihan(),
		"statusTransaksi":   t.StatusTransaksi,
		"statusPembayaran":  t.StatusPembayaran,
		"terlambat": time.Now().After(t.EstimasiSelesai) &&
			t.StatusTransaksi != "SIAP_DIAMBIL" && t.StatusTransaksi != "SUDAH_DIAMBIL" &&
			t.StatusTransaksi != "DIBATALKAN",
		"namaCabang": t.NamaCabang,
		"totalKg":    t.TotalKg,
		"totalItem":  t.TotalItem,
	}
	if t.CabangID.Valid {
		hasil["cabangId"] = t.CabangID.Int64
	} else {
		hasil["cabangId"] = nil
	}
	proses := []map[string]any{}
	for _, p := range t.ProsesPengerjaan {
		baris := map[string]any{"tahap": p.Tahap, "waktuMulai": nil, "waktuSelesai": nil}
		if p.WaktuMulai != nil {
			baris["waktuMulai"] = WaktuJSON(*p.WaktuMulai)
		}
		if p.WaktuSelesai != nil {
			baris["waktuSelesai"] = WaktuJSON(*p.WaktuSelesai)
		}
		proses = append(proses, baris)
	}
	hasil["prosesPengerjaan"] = proses
	if t.TahapSaatIni.Valid {
		hasil["tahapProses"] = t.TahapSaatIni.String
	}
	if t.NamaLayanan != "" {
		hasil["namaLayanan"] = t.NamaLayanan
	}
	if t.WaktuSiapDiambil.Valid {
		hasil["waktuSiapDiambil"] = WaktuJSON(t.WaktuSiapDiambil.Time)
	}
	if t.AlasanPembatalan != "" {
		hasil["alasanPembatalan"] = t.AlasanPembatalan
	}
	if t.WaktuPengambilan.Valid {
		hasil["waktuPengambilan"] = WaktuJSON(t.WaktuPengambilan.Time)
	}
	if t.TokenPelacakan.Valid && t.TokenPelacakan.String != "" {
		hasil["tokenPelacakan"] = t.TokenPelacakan.String
		hasil["tautanPelacakan"] = "/lacak/" + t.TokenPelacakan.String
	}
	return hasil
}

const kolomTransaksi = `
	t.id, t.nomor_nota, t.pelanggan_id, p.nama, p.nomor_telepon, t.pegawai_id,
	t.cabang_id, t.tanggal_masuk, t.estimasi_selesai, t.subtotal, t.nilai_diskon,
	t.potongan_poin, t.ongkos_antar_jemput, t.total_harga,
	COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = t.id), 0),
	t.status_transaksi, t.status_pembayaran, t.alasan_pembatalan,
	t.waktu_pengambilan, t.token_pelacakan,
	(SELECT tahap FROM proses_pengerjaan WHERE transaksi_id = t.id AND waktu_selesai IS NULL
	 ORDER BY waktu_mulai DESC LIMIT 1),
	COALESCE((SELECT string_agg(DISTINCT l.nama_layanan, ', ' ORDER BY l.nama_layanan)
	 FROM detail_transaksi d JOIN layanan l ON l.id = d.layanan_id
	 WHERE d.transaksi_id = t.id), ''),
	t.waktu_siap_diambil,
	COALESCE((SELECT nama_cabang FROM cabang WHERE id = t.cabang_id), ''),
	COALESCE((SELECT SUM(jumlah_kg) FROM detail_transaksi WHERE transaksi_id = t.id), 0)::float8,
	COALESCE((SELECT SUM(jumlah_item) FROM detail_transaksi WHERE transaksi_id = t.id), 0),
	COALESCE((SELECT json_agg(json_build_object(
		'tahap', pp.tahap, 'waktuMulai', pp.waktu_mulai, 'waktuSelesai', pp.waktu_selesai)
		ORDER BY pp.waktu_mulai, pp.id)
	 FROM proses_pengerjaan pp WHERE pp.transaksi_id = t.id), '[]'::json)`

func pindaiTransaksi(scan func(...any) error) (transaksi, error) {
	var t transaksi
	var prosesJSON []byte
	err := scan(&t.ID, &t.NomorNota, &t.PelangganID, &t.NamaPelanggan,
		&t.TeleponPelanggan, &t.PegawaiID, &t.CabangID, &t.TanggalMasuk,
		&t.EstimasiSelesai, &t.Subtotal, &t.NilaiDiskon, &t.PotonganPoin,
		&t.OngkosAntarJemput, &t.TotalHarga, &t.TotalTerbayar,
		&t.StatusTransaksi, &t.StatusPembayaran, &t.AlasanPembatalan,
		&t.WaktuPengambilan, &t.TokenPelacakan, &t.TahapSaatIni,
		&t.NamaLayanan, &t.WaktuSiapDiambil, &t.NamaCabang,
		&t.TotalKg, &t.TotalItem, &prosesJSON)
	if err != nil {
		return t, err
	}
	if len(prosesJSON) > 0 {
		if err := json.Unmarshal(prosesJSON, &t.ProsesPengerjaan); err != nil {
			return t, err
		}
	}
	return t, nil
}

func (a *App) ambilTransaksi(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, id int64) (transaksi, error) {
	row := q.QueryRowContext(ctx, `
		SELECT `+kolomTransaksi+`
		FROM transaksi t JOIN pelanggan p ON p.id = t.pelanggan_id
		WHERE t.id = $1`, id)
	return pindaiTransaksi(row.Scan)
}

// PeriksaCabangTransaksi menolak akses pegawai cabang lain dengan 403
// pada produk Banyak Cabang (FR-ACL-01).
func (a *App) PeriksaCabangTransaksi(c echo.Context, t transaksi) error {
	batas := a.CabangTerbatas(PegawaiMasuk(c))
	if batas != 0 && (!t.CabangID.Valid || t.CabangID.Int64 != batas) {
		return GalatBaru(http.StatusForbidden, "transaksi ini milik cabang lain")
	}
	return nil
}

// cabangFilter membaca query cabangId dan menegakkan batas cabang pegawai:
// pegawai terbatas selalu dipaksa ke cabangnya sendiri, dan meminta cabang
// lain ditolak 403. Hasil 0 berarti semua cabang (pemilik tanpa filter).
func (a *App) cabangFilter(c echo.Context) (int64, error) {
	batas := a.CabangTerbatas(PegawaiMasuk(c))
	s := strings.TrimSpace(c.QueryParam("cabangId"))
	if s == "" {
		return batas, nil
	}
	id, err := strconv.ParseInt(s, 10, 64)
	if err != nil || id <= 0 {
		return 0, Validasi("cabangId harus bilangan bulat positif")
	}
	if batas != 0 && id != batas {
		return 0, GalatBaru(http.StatusForbidden, "data cabang lain tidak dapat diakses")
	}
	return id, nil
}

func (a *App) daftarTransaksiQuery(c echo.Context, syarat string, args ...any) ([]map[string]any, error) {
	// limit opsional merampingkan payload daftar awal, bawaan dan
	// batas atas tetap 200 seperti sebelumnya.
	limit := 200
	if n, err := strconv.Atoi(c.QueryParam("limit")); err == nil && n > 0 && n < limit {
		limit = n
	}
	rows, err := a.DB.QueryContext(c.Request().Context(), fmt.Sprintf(`
		SELECT `+kolomTransaksi+`
		FROM transaksi t JOIN pelanggan p ON p.id = t.pelanggan_id
		WHERE `+syarat+`
		ORDER BY t.tanggal_masuk DESC LIMIT %d`, limit), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		t, err := pindaiTransaksi(rows.Scan)
		if err != nil {
			return nil, err
		}
		daftar = append(daftar, t.json())
	}
	return daftar, rows.Err()
}

// daftarTransaksi mendukung filter status, statusPembayaran, cabangId,
// q (nomor nota, nama, atau telepon pelanggan), telepon, tanggal (masuk),
// dan tanggalPengambilan. Jawaban membawa ringkasan jumlah per status dari
// seluruh data yang cocok dengan filter selain status, supaya kartu dan
// tab berangka tidak bergantung pada batas 200 baris daftar.
func (a *App) daftarTransaksi(c echo.Context) error {
	cabangID, err := a.cabangFilter(c)
	if err != nil {
		return TulisGalat(c, err)
	}
	syarat := []string{"true"}
	args := []any{}
	tambah := func(kondisi string, nilai any) {
		args = append(args, nilai)
		syarat = append(syarat, fmt.Sprintf(kondisi, len(args)))
	}
	// tambahMulti untuk kondisi dengan beberapa placeholder bernilai sama,
	// karena pgx tidak mendukung satu placeholder dipakai berulang.
	tambahMulti := func(kondisi string, nilai ...any) {
		nomor := make([]any, len(nilai))
		for i, n := range nilai {
			args = append(args, n)
			nomor[i] = len(args)
		}
		syarat = append(syarat, fmt.Sprintf(kondisi, nomor...))
	}
	if cabangID != 0 {
		tambah("t.cabang_id = $%d", cabangID)
	}
	if q := strings.TrimSpace(c.QueryParam("q")); q != "" {
		pola := "%" + q + "%"
		tambahMulti("(t.nomor_nota ILIKE $%d OR p.nama ILIKE $%d OR p.nomor_telepon ILIKE $%d)",
			pola, pola, pola)
	}
	if telepon := strings.TrimSpace(c.QueryParam("telepon")); telepon != "" {
		tambah("p.nomor_telepon ILIKE $%d", "%"+telepon+"%")
	}
	if statusPembayaran := strings.TrimSpace(c.QueryParam("statusPembayaran")); statusPembayaran != "" {
		switch statusPembayaran {
		case "BELUM_LUNAS", "DP", "LUNAS":
			tambah("t.status_pembayaran = $%d", statusPembayaran)
		default:
			return TulisGalat(c, Validasi("statusPembayaran harus BELUM_LUNAS, DP, atau LUNAS"))
		}
	}
	if tanggal := c.QueryParam("tanggal"); tanggal != "" {
		awal, err := UraiTanggal(tanggal)
		if err != nil {
			return TulisGalat(c, Validasi("format tanggal harus yyyy-MM-dd"))
		}
		tambah("t.tanggal_masuk >= $%d", awal)
		tambah("t.tanggal_masuk < $%d", awal.AddDate(0, 0, 1))
	}
	if tanggal := c.QueryParam("tanggalPengambilan"); tanggal != "" {
		awal, err := UraiTanggal(tanggal)
		if err != nil {
			return TulisGalat(c, Validasi("format tanggalPengambilan harus yyyy-MM-dd"))
		}
		tambah("t.waktu_pengambilan >= $%d", awal)
		tambah("t.waktu_pengambilan < $%d", awal.AddDate(0, 0, 1))
	}

	// Ringkasan dihitung sebelum filter status transaksi ditambahkan,
	// supaya angka tab lain tetap terlihat saat satu tab dipilih.
	ringkasan, err := a.ringkasanStatusTransaksi(c, strings.Join(syarat, " AND "), args)
	if err != nil {
		return TulisGalat(c, err)
	}

	status := strings.TrimSpace(c.QueryParam("status"))
	if status == "" {
		status = strings.TrimSpace(c.QueryParam("statusTransaksi"))
	}
	if status != "" {
		switch status {
		case "DITERIMA", "DIPROSES", "SIAP_DIAMBIL", "SUDAH_DIAMBIL", "DIBATALKAN":
			tambah("t.status_transaksi = $%d", status)
		default:
			return TulisGalat(c, Validasi("status harus DITERIMA, DIPROSES, SIAP_DIAMBIL, SUDAH_DIAMBIL, atau DIBATALKAN"))
		}
	}
	daftar, err := a.daftarTransaksiQuery(c, strings.Join(syarat, " AND "), args...)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data":            daftar,
		"ringkasan":       ringkasan,
		"ringkasanStatus": ringkasan["perStatus"],
	})
}

// ringkasanStatusTransaksi menghitung jumlah transaksi per status transaksi
// dan per status pembayaran untuk syarat filter yang diberikan. Syarat
// memakai alias t (transaksi) dan p (pelanggan) seperti daftarTransaksi.
func (a *App) ringkasanStatusTransaksi(c echo.Context, syarat string, args []any) (map[string]any, error) {
	rows, err := a.DB.QueryContext(c.Request().Context(), `
		SELECT t.status_transaksi, t.status_pembayaran, COUNT(*)
		FROM transaksi t JOIN pelanggan p ON p.id = t.pelanggan_id
		WHERE `+syarat+`
		GROUP BY t.status_transaksi, t.status_pembayaran`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	perStatus := map[string]int64{
		"DITERIMA": 0, "DIPROSES": 0, "SIAP_DIAMBIL": 0, "SUDAH_DIAMBIL": 0, "DIBATALKAN": 0,
	}
	perPembayaran := map[string]int64{"BELUM_LUNAS": 0, "DP": 0, "LUNAS": 0}
	var total int64
	for rows.Next() {
		var statusTransaksi, statusPembayaran string
		var jumlah int64
		if err := rows.Scan(&statusTransaksi, &statusPembayaran, &jumlah); err != nil {
			return nil, err
		}
		perStatus[statusTransaksi] += jumlah
		perPembayaran[statusPembayaran] += jumlah
		total += jumlah
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return map[string]any{
		"total":               total,
		"diterima":            perStatus["DITERIMA"],
		"diproses":            perStatus["DIPROSES"],
		"dalamProses":         perStatus["DITERIMA"] + perStatus["DIPROSES"],
		"siapDiambil":         perStatus["SIAP_DIAMBIL"],
		"sudahDiambil":        perStatus["SUDAH_DIAMBIL"],
		"dibatalkan":          perStatus["DIBATALKAN"],
		"belumLunas":          perPembayaran["BELUM_LUNAS"],
		"dp":                  perPembayaran["DP"],
		"lunas":               perPembayaran["LUNAS"],
		"perStatus":           perStatus,
		"perStatusPembayaran": perPembayaran,
	}, nil
}

// --- Pembuatan transaksi (FR-TRX-01 sampai FR-TRX-05) ---

type barisPermintaan struct {
	ServiceID  int64   `json:"serviceId"`
	LayananID  int64   `json:"layananId"`
	WeightKg   float64 `json:"weightKg"`
	JumlahKg   float64 `json:"jumlahKg"`
	Quantity   int     `json:"quantity"`
	JumlahItem int     `json:"jumlahItem"`
}

func (b barisPermintaan) idLayanan() int64 {
	if b.ServiceID != 0 {
		return b.ServiceID
	}
	return b.LayananID
}

func (b barisPermintaan) kg() float64 {
	if b.WeightKg != 0 {
		return b.WeightKg
	}
	return b.JumlahKg
}

func (b barisPermintaan) item() int {
	if b.Quantity != 0 {
		return b.Quantity
	}
	return b.JumlahItem
}

type antarJemputPermintaan struct {
	Jenis       string `json:"jenis"`
	Alamat      string `json:"alamat"`
	AlamatID    *int64 `json:"alamatId"`
	WaktuJadwal string `json:"waktuJadwal"`
	Ongkos      int64  `json:"ongkos"`
	KurirID     *int64 `json:"kurirId"`
}

type permintaanTransaksi struct {
	CustomerID   int64                  `json:"customerId"`
	PelangganID  int64                  `json:"pelangganId"`
	CabangID     *int64                 `json:"cabangId"`
	Items        []barisPermintaan      `json:"items"`
	Detail       []barisPermintaan      `json:"detail"`
	KodeVoucher  string                 `json:"kodeVoucher"`
	VoucherCode  string                 `json:"voucherCode"`
	TukarPoin    int                    `json:"tukarPoin"`
	RedeemPoints int                    `json:"redeemPoints"`
	AntarJemput  *antarJemputPermintaan `json:"antarJemput"`
	Delivery     *antarJemputPermintaan `json:"delivery"`
}

func (a *App) buatTransaksi(c echo.Context) error {
	var req permintaanTransaksi
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	pelangganID := req.CustomerID
	if pelangganID == 0 {
		pelangganID = req.PelangganID
	}
	barisReq := req.Items
	if len(barisReq) == 0 {
		barisReq = req.Detail
	}
	if pelangganID <= 0 || len(barisReq) == 0 {
		return TulisGalat(c, Validasi("customerId dan minimal satu baris items wajib diisi"))
	}
	kodeVoucher := strings.TrimSpace(req.KodeVoucher)
	if kodeVoucher == "" {
		kodeVoucher = strings.TrimSpace(req.VoucherCode)
	}
	if kodeVoucher != "" && !a.Config.Aktif(configloader.FiturPromoVoucher) {
		return TulisGalat(c, Validasi("fitur promo dan voucher tidak aktif pada konfigurasi ini"))
	}
	tukarPoin := req.TukarPoin
	if tukarPoin == 0 {
		tukarPoin = req.RedeemPoints
	}
	if tukarPoin < 0 {
		return TulisGalat(c, Validasi("tukarPoin tidak boleh negatif"))
	}
	if tukarPoin > 0 && !a.Config.Aktif(configloader.FiturLoyalitas) {
		return TulisGalat(c, Validasi("fitur program loyalitas tidak aktif pada konfigurasi ini"))
	}
	antarJemput := req.AntarJemput
	if antarJemput == nil {
		antarJemput = req.Delivery
	}
	if antarJemput != nil && !a.Config.Aktif(configloader.FiturAntarJemput) {
		return TulisGalat(c, Validasi("fitur antar jemput tidak aktif pada konfigurasi ini"))
	}

	pegawai := PegawaiMasuk(c)
	// Pegawai terbatas cabang tidak boleh mencatat transaksi cabang lain.
	if batas := a.CabangTerbatas(pegawai); batas != 0 {
		if req.CabangID != nil && *req.CabangID != batas {
			return TulisGalat(c, GalatBaru(http.StatusForbidden, "data cabang lain tidak dapat diakses"))
		}
		req.CabangID = &batas
	}
	ctx := c.Request().Context()
	var hasil transaksi
	err := a.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var namaPelanggan string
		if err := tx.QueryRowContext(ctx,
			`SELECT nama FROM pelanggan WHERE id = $1`, pelangganID).Scan(&namaPelanggan); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return TidakDitemukan("pelanggan")
			}
			return err
		}

		type barisSiap struct {
			layananID int64
			nama      string
			hitung    BarisHitung
			durasiJam int
		}
		var baris []barisSiap
		var barisHitung []BarisHitung
		durasiTerlama := 0
		semuaSetrika := true
		for _, b := range barisReq {
			var l layanan
			err := tx.QueryRowContext(ctx, `
				SELECT id, kode_layanan, nama_layanan, jenis_layanan, tarif_per_kg,
				       tarif_per_item, durasi_jam, status_aktif
				FROM layanan WHERE id = $1`, b.idLayanan()).
				Scan(&l.ID, &l.Kode, &l.Nama, &l.Jenis, &l.TarifPerKg, &l.TarifPerItem, &l.DurasiJam, &l.Aktif)
			if errors.Is(err, sql.ErrNoRows) {
				return TidakDitemukan(fmt.Sprintf("layanan %d", b.idLayanan()))
			}
			if err != nil {
				return err
			}
			if !l.Aktif {
				return Validasi("layanan %s tidak aktif", l.Nama)
			}
			hitung := BarisHitung{JenisLayanan: l.Jenis}
			if l.Jenis == "KILOAN" {
				if !BeratValid(b.kg()) {
					return Validasi("berat layanan %s harus lebih dari 0 dengan ketelitian 0,1 kg", l.Nama)
				}
				hitung.JumlahKg = b.kg()
				hitung.Tarif = l.TarifPerKg
			} else {
				if b.item() <= 0 {
					return Validasi("jumlah item layanan %s harus bilangan bulat lebih dari 0", l.Nama)
				}
				hitung.JumlahItem = b.item()
				hitung.Tarif = l.TarifPerItem
			}
			if !strings.Contains(strings.ToLower(l.Nama), "setrika") {
				semuaSetrika = false
			}
			if l.DurasiJam > durasiTerlama {
				durasiTerlama = l.DurasiJam
			}
			baris = append(baris, barisSiap{l.ID, l.Nama, hitung, l.DurasiJam})
			barisHitung = append(barisHitung, hitung)
		}

		var subtotal int64
		for _, bh := range barisHitung {
			subtotal += SubtotalBaris(bh)
		}

		// Voucher: satu per transaksi, masa berlaku, kuota, minimal (FR-PRM-02).
		var voucherID any
		var diskon int64
		if kodeVoucher != "" {
			var vID, promoID int64
			var terpakai bool
			var jenisDiskon string
			var nilaiDiskon, minimal int64
			var mulai, berakhir time.Time
			var batas sql.NullInt64
			err := tx.QueryRowContext(ctx, `
				SELECT v.id, v.promo_id, v.status_pakai, pr.jenis_diskon, pr.nilai_diskon,
				       pr.tanggal_mulai, pr.tanggal_berakhir, pr.batas_pemakaian, pr.minimal_transaksi
				FROM voucher v JOIN promo pr ON pr.id = v.promo_id AND pr.aktif
				WHERE v.kode_voucher = $1 AND v.aktif FOR UPDATE OF v`, kodeVoucher).
				Scan(&vID, &promoID, &terpakai, &jenisDiskon, &nilaiDiskon, &mulai, &berakhir, &batas, &minimal)
			if errors.Is(err, sql.ErrNoRows) {
				return Validasi("kode voucher tidak ditemukan")
			}
			if err != nil {
				return err
			}
			hariIni := TanggalHariIniWIB()
			if terpakai {
				return Validasi("voucher sudah pernah dipakai")
			}
			if hariIni.Before(TanggalSaja(mulai)) || hariIni.After(TanggalSaja(berakhir)) {
				return Validasi("voucher di luar masa berlaku promo")
			}
			if subtotal < minimal {
				return Validasi("subtotal belum mencapai minimal transaksi promo %s", FormatRupiah(minimal))
			}
			if batas.Valid {
				var jumlahTerpakai int64
				if err := tx.QueryRowContext(ctx,
					`SELECT COUNT(*) FROM voucher WHERE promo_id = $1 AND status_pakai`, promoID).
					Scan(&jumlahTerpakai); err != nil {
					return err
				}
				if jumlahTerpakai >= batas.Int64 {
					return Validasi("kuota pemakaian promo sudah habis")
				}
			}
			diskon = DiskonPromo(jenisDiskon, nilaiDiskon, subtotal)
			voucherID = vID
		}

		// Penukaran poin (FR-LOY-02).
		var potonganPoin int64
		if tukarPoin > 0 {
			saldoPoin, err := SaldoPoin(ctx, tx, pelangganID)
			if err != nil {
				return err
			}
			if tukarPoin > saldoPoin {
				return Validasi("poin pelanggan hanya %d", saldoPoin)
			}
			potonganPoin = NilaiTukarPoin(tukarPoin)
		}

		var ongkos int64
		if antarJemput != nil {
			if antarJemput.Ongkos < 0 {
				return Validasi("ongkos antar jemput tidak boleh negatif")
			}
			ongkos = antarJemput.Ongkos
		}

		hasilHitung := HitungTotal(barisHitung, diskon, potonganPoin, ongkos)
		// Poin yang benar-benar terpotong mengikuti batas 50%.
		poinTerpakai := int(hasilHitung.PotonganPoin / 100)

		// Cabang transaksi: dari permintaan, cabang pegawai, atau PUSAT.
		var cabangID any
		kodeCabang := ""
		if req.CabangID != nil {
			cabangID = *req.CabangID
		} else if pegawai.CabangID.Valid {
			cabangID = pegawai.CabangID.Int64
		}
		if cabangID != nil {
			if err := tx.QueryRowContext(ctx,
				`SELECT kode_cabang FROM cabang WHERE id = $1 AND aktif`, cabangID).Scan(&kodeCabang); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return TidakDitemukan("cabang")
				}
				return err
			}
		}

		sekarang := time.Now()
		estimasi := sekarang.Add(time.Duration(durasiTerlama) * time.Hour)

		// Nomor nota tanggal + nomor urut harian (FR-NOT-01), memuat kode
		// cabang pada produk Banyak Cabang (FR-BRC-02).
		if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(20261219)`); err != nil {
			return err
		}
		awalHari := TanggalHariIniWIB()
		var urutan int64
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*) + 1 FROM transaksi WHERE tanggal_masuk >= $1`, awalHari).Scan(&urutan); err != nil {
			return err
		}
		nomorNota := fmt.Sprintf("%s-%03d", awalHari.Format("20060102"), urutan)
		if a.Config.Aktif(configloader.FiturBanyakCabang) && kodeCabang != "" {
			nomorNota = kodeCabang + "-" + nomorNota
		}

		var token any
		if a.Config.Aktif(configloader.FiturPelacakan) {
			t, err := TokenAcak(16) // 128 bit (NFR-10)
			if err != nil {
				return err
			}
			token = t
		}

		var transaksiID int64
		err := tx.QueryRowContext(ctx, `
			INSERT INTO transaksi (nomor_nota, pelanggan_id, pegawai_id, cabang_id, voucher_id,
				tanggal_masuk, estimasi_selesai, subtotal, nilai_diskon, potongan_poin,
				ongkos_antar_jemput, total_harga, token_pelacakan)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
			RETURNING id`,
			nomorNota, pelangganID, pegawai.ID, cabangID, voucherID, sekarang, estimasi,
			hasilHitung.Subtotal, hasilHitung.NilaiDiskon, hasilHitung.PotonganPoin,
			hasilHitung.OngkosAntarJemput, hasilHitung.TotalHarga, token).Scan(&transaksiID)
		if err != nil {
			return err
		}

		for _, b := range baris {
			var jumlahKg, jumlahItem any
			if b.hitung.JenisLayanan == "KILOAN" {
				jumlahKg = b.hitung.JumlahKg
			} else {
				jumlahItem = b.hitung.JumlahItem
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO detail_transaksi (transaksi_id, layanan_id, jumlah_kg, jumlah_item,
					tarif_saat_transaksi, subtotal)
				VALUES ($1,$2,$3,$4,$5,$6)`,
				transaksiID, b.layananID, jumlahKg, jumlahItem, b.hitung.Tarif,
				SubtotalBaris(b.hitung)); err != nil {
				return err
			}
		}

		if _, err := tx.ExecContext(ctx,
			`INSERT INTO nota (transaksi_id) VALUES ($1)`, transaksiID); err != nil {
			return err
		}

		// Tahap awal: setrika saja langsung PENYETRIKAAN (Bab 3.3).
		tahapAwal := "PENCUCIAN"
		if semuaSetrika {
			tahapAwal = "PENYETRIKAAN"
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO proses_pengerjaan (transaksi_id, tahap) VALUES ($1, $2)`,
			transaksiID, tahapAwal); err != nil {
			return err
		}

		if err := CatatRiwayatStatus(ctx, tx, transaksiID, PegawaiMasuk(c).ID, "", "DITERIMA", "transaksi dibuat"); err != nil {
			return err
		}
		if voucherID != nil {
			if _, err := tx.ExecContext(ctx,
				`UPDATE voucher SET status_pakai = true WHERE id = $1`, voucherID); err != nil {
				return err
			}
		}
		if poinTerpakai > 0 {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO poin_loyalitas (pelanggan_id, transaksi_id, jenis, jumlah_poin)
				VALUES ($1, $2, 'PENUKARAN', $3)`, pelangganID, transaksiID, poinTerpakai); err != nil {
				return err
			}
		}
		if antarJemput != nil {
			if err := a.SimpanJadwalAntarJemput(ctx, tx, transaksiID, *antarJemput); err != nil {
				return err
			}
		}

		hasil, err = a.ambilTransaksi(ctx, tx, transaksiID)
		return err
	})
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, hasil.json())
}

// SaldoPoin adalah jumlah perolehan dikurangi penukaran (FR-LOY-02).
func SaldoPoin(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, pelangganID int64) (int, error) {
	var saldo int
	err := q.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(CASE WHEN jenis = 'PEROLEHAN' THEN jumlah_poin ELSE -jumlah_poin END), 0)
		FROM poin_loyalitas WHERE pelanggan_id = $1`, pelangganID).Scan(&saldo)
	return saldo, err
}

// SimpanJadwalAntarJemput dipakai pembuatan transaksi dan endpoint antar
// jemput (FR-DLV-01).
func (a *App) SimpanJadwalAntarJemput(ctx context.Context, tx *sql.Tx, transaksiID int64, req antarJemputPermintaan) error {
	if req.Jenis != "PENJEMPUTAN" && req.Jenis != "PENGANTARAN" {
		return Validasi("jenis antar jemput harus PENJEMPUTAN atau PENGANTARAN")
	}
	waktu, err := time.Parse(time.RFC3339, req.WaktuJadwal)
	if err != nil {
		return Validasi("waktuJadwal harus format RFC3339, misalnya 2026-12-20T09:00:00+07:00")
	}
	var kurirID any
	if req.KurirID != nil {
		kurirID = *req.KurirID
	}
	// Snapshot asal cabang dan tujuan pelanggan.
	var cabangID sql.NullInt64
	_ = tx.QueryRowContext(ctx, `SELECT cabang_id FROM transaksi WHERE id=$1`, transaksiID).Scan(&cabangID)
	asal, desaAsal := "", ""
	if cabangID.Valid {
		asal, desaAsal = a.SnapshotCabang(ctx, cabangID.Int64)
	}
	tujuan, desaTujuan := req.Alamat, ""
	if req.AlamatID != nil {
		teks, desa, err := a.SnapshotAlamat(ctx, *req.AlamatID)
		if err != nil {
			return Validasi("alamatId tidak ditemukan")
		}
		tujuan, desaTujuan = teks, desa
	}
	if req.Jenis == "PENJEMPUTAN" {
		asal, tujuan = tujuan, asal
		desaAsal, desaTujuan = desaTujuan, desaAsal
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO jadwal_antar_jemput (transaksi_id, kurir_id, jenis, alamat, waktu_jadwal, ongkos,
			alamat_pelanggan_id, alamat_asal, desa_asal_kode, alamat_tujuan, desa_tujuan_kode)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,''),$10,NULLIF($11,''))`,
		transaksiID, kurirID, req.Jenis, req.Alamat, waktu, req.Ongkos,
		req.AlamatID, asal, desaAsal, tujuan, desaTujuan)
	return err
}

// --- Rincian, pembatalan, nota, status, pengambilan ---

func (a *App) detailTransaksi(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	t, err := a.ambilTransaksi(ctx, a.DB, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	if err := a.PeriksaCabangTransaksi(c, t); err != nil {
		return TulisGalat(c, err)
	}
	hasil := t.json()

	rows, err := a.DB.QueryContext(ctx, `
		SELECT d.id, d.layanan_id, l.nama_layanan, l.jenis_layanan, d.jumlah_kg,
		       d.jumlah_item, d.tarif_saat_transaksi, d.subtotal
		FROM detail_transaksi d JOIN layanan l ON l.id = d.layanan_id
		WHERE d.transaksi_id = $1 ORDER BY d.id`, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	detail := []map[string]any{}
	for rows.Next() {
		var detailID, layananID, tarif, subtotal int64
		var nama, jenis string
		var kg sql.NullFloat64
		var item sql.NullInt64
		if err := rows.Scan(&detailID, &layananID, &nama, &jenis, &kg, &item, &tarif, &subtotal); err != nil {
			return TulisGalat(c, err)
		}
		baris := map[string]any{
			"idDetail": detailID, "idLayanan": layananID, "namaLayanan": nama,
			"jenisLayanan": jenis, "tarifSaatTransaksi": tarif, "subtotal": subtotal,
		}
		if kg.Valid {
			baris["jumlahKg"] = kg.Float64
		}
		if item.Valid {
			baris["jumlahItem"] = item.Int64
		}
		detail = append(detail, baris)
	}
	hasil["detail"] = detail

	pembayaran, err := a.daftarPembayaran(ctx, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	hasil["pembayaran"] = pembayaran

	prosesRows, err := a.DB.QueryContext(ctx, `
		SELECT tahap, waktu_mulai, waktu_selesai FROM proses_pengerjaan
		WHERE transaksi_id = $1 ORDER BY waktu_mulai`, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer prosesRows.Close()
	proses := []map[string]any{}
	for prosesRows.Next() {
		var tahap string
		var mulai time.Time
		var selesai sql.NullTime
		if err := prosesRows.Scan(&tahap, &mulai, &selesai); err != nil {
			return TulisGalat(c, err)
		}
		proses = append(proses, map[string]any{
			"tahap": tahap, "waktuMulai": WaktuJSON(mulai),
			"waktuSelesai": WaktuJSONNull(selesai),
		})
	}
	hasil["prosesPengerjaan"] = proses
	riwayat, err := a.ambilRiwayatStatus(ctx, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	hasil["riwayatStatus"] = riwayat
	return c.JSON(http.StatusOK, hasil)
}

func (a *App) batalkanTransaksi(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req struct {
		Alasan string `json:"alasan"`
	}
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	if strings.TrimSpace(req.Alasan) == "" {
		return TulisGalat(c, Validasi("alasan pembatalan wajib diisi"))
	}
	ctx := c.Request().Context()
	err = a.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		t, err := a.ambilTransaksi(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := a.PeriksaCabangTransaksi(c, t); err != nil {
			return err
		}
		if t.StatusTransaksi != "DITERIMA" {
			return Validasi("hanya transaksi berstatus DITERIMA yang dapat dibatalkan")
		}
		// Voucher dan poin yang terpakai dikembalikan.
		if _, err := tx.ExecContext(ctx, `
			UPDATE voucher SET status_pakai = false
			WHERE id = (SELECT voucher_id FROM transaksi WHERE id = $1)`, id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM poin_loyalitas WHERE transaksi_id = $1 AND jenis = 'PENUKARAN'`, id); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `
			UPDATE transaksi SET status_transaksi = 'DIBATALKAN', alasan_pembatalan = $2,
				voucher_id = NULL, diperbarui_pada = now()
			WHERE id = $1`, id, strings.TrimSpace(req.Alasan)); err != nil {
			return err
		}
		return CatatRiwayatStatus(ctx, tx, id, PegawaiMasuk(c).ID, t.StatusTransaksi, "DIBATALKAN", strings.TrimSpace(req.Alasan))
	})
	if err != nil {
		return TulisGalat(c, err)
	}
	a.Audit(ctx, PegawaiMasuk(c).ID, "BATAL", "transaksi", fmt.Sprint(id), nil, req.Alasan)
	t, err := a.ambilTransaksi(ctx, a.DB, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, t.json())
}

func (a *App) ambilRiwayatStatus(ctx context.Context, id int64) ([]map[string]any, error) {
	rows, err := a.DB.QueryContext(ctx, `SELECT r.status_lama,r.status_baru,COALESCE(p.nama,''),
		r.catatan,r.dibuat_pada FROM riwayat_status_transaksi r
		LEFT JOIN pegawai p ON p.id=r.pegawai_id WHERE r.transaksi_id=$1 ORDER BY r.id`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	data := []map[string]any{}
	for rows.Next() {
		var lama, baru, nama, catatan string
		var waktu time.Time
		if err := rows.Scan(&lama, &baru, &nama, &catatan, &waktu); err != nil {
			return nil, err
		}
		data = append(data, map[string]any{"statusLama": lama, "statusBaru": baru,
			"pegawai": nama, "catatan": catatan, "dibuatPada": WaktuJSON(waktu)})
	}
	return data, rows.Err()
}
func (a *App) riwayatStatus(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	t, err := a.ambilTransaksi(c.Request().Context(), a.DB, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	if err := a.PeriksaCabangTransaksi(c, t); err != nil {
		return TulisGalat(c, err)
	}
	data, err := a.ambilRiwayatStatus(c.Request().Context(), id)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{"data": data})
}

func (a *App) notaTransaksi(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	t, err := a.ambilTransaksi(ctx, a.DB, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	if err := a.PeriksaCabangTransaksi(c, t); err != nil {
		return TulisGalat(c, err)
	}
	var jumlahCetak int
	var jumlahRangkap int
	// Pratinjau dialog hanya membaca nota. Jumlah cetak baru bertambah
	// saat pengguna menekan tombol cetak dan frontend memanggil tanpa
	// parameter preview.
	if c.QueryParam("preview") == "1" {
		err = a.DB.QueryRowContext(ctx, `
			SELECT jumlah_cetak, jumlah_rangkap FROM nota
			WHERE transaksi_id = $1`, id).Scan(&jumlahCetak, &jumlahRangkap)
	} else {
		err = a.DB.QueryRowContext(ctx, `
			UPDATE nota SET tanggal_cetak = now(), jumlah_cetak = jumlah_cetak + 1
			WHERE transaksi_id = $1
			RETURNING jumlah_cetak, jumlah_rangkap`, id).Scan(&jumlahCetak, &jumlahRangkap)
	}
	if err != nil {
		return TulisGalat(c, err)
	}
	namaGerai := a.PengaturanTeks(ctx, "gerai.nama")

	rows, err := a.DB.QueryContext(ctx, `
		SELECT l.nama_layanan, l.jenis_layanan, d.jumlah_kg, d.jumlah_item,
		       d.tarif_saat_transaksi, d.subtotal
		FROM detail_transaksi d JOIN layanan l ON l.id = d.layanan_id
		WHERE d.transaksi_id = $1 ORDER BY d.id`, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	rincian := []map[string]any{}
	for rows.Next() {
		var nama, jenis string
		var kg sql.NullFloat64
		var item sql.NullInt64
		var tarif, subtotal int64
		if err := rows.Scan(&nama, &jenis, &kg, &item, &tarif, &subtotal); err != nil {
			return TulisGalat(c, err)
		}
		baris := map[string]any{
			"namaLayanan": nama, "jenisLayanan": jenis,
			"tarif": tarif, "subtotal": subtotal,
		}
		if kg.Valid {
			baris["jumlahKg"] = kg.Float64
		}
		if item.Valid {
			baris["jumlahItem"] = item.Int64
		}
		rincian = append(rincian, baris)
	}

	itemRows, err := a.DB.QueryContext(ctx, `
		SELECT nama_item, jumlah, keterangan FROM item_pakaian
		WHERE transaksi_id = $1 ORDER BY id`, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer itemRows.Close()
	items := []map[string]any{}
	for itemRows.Next() {
		var nama, keterangan string
		var jumlah int
		if err := itemRows.Scan(&nama, &jumlah, &keterangan); err != nil {
			return TulisGalat(c, err)
		}
		items = append(items, map[string]any{
			"namaItem": nama, "jumlah": jumlah, "keterangan": keterangan,
		})
	}

	return c.JSON(http.StatusOK, map[string]any{
		"namaGerai":         namaGerai,
		"nomorNota":         t.NomorNota,
		"tanggalMasuk":      WaktuJSON(t.TanggalMasuk),
		"namaPelanggan":     t.NamaPelanggan,
		"rincian":           rincian,
		"itemPakaian":       items,
		"subtotal":          t.Subtotal,
		"nilaiDiskon":       t.NilaiDiskon,
		"potonganPoin":      t.PotonganPoin,
		"ongkosAntarJemput": t.OngkosAntarJemput,
		"totalHarga":        t.TotalHarga,
		"totalHargaTampil":  FormatRupiah(t.TotalHarga),
		"sisaTagihan":       t.sisaTagihan(),
		"estimasiSelesai":   WaktuJSON(t.EstimasiSelesai),
		"statusPembayaran":  t.StatusPembayaran,
		"jumlahRangkap":     jumlahRangkap,
		"salinan":           []string{"arsip gerai", "pelanggan"},
		"cetakUlang":        jumlahCetak > 1,
		"jumlahCetak":       jumlahCetak,
	})
}

var urutanTahap = []string{"PENCUCIAN", "PENGERINGAN", "PENYETRIKAAN", "SELESAI"}

func tahapBerikutnya(sekarang string) string {
	for i, t := range urutanTahap {
		if t == sekarang && i+1 < len(urutanTahap) {
			return urutanTahap[i+1]
		}
	}
	return ""
}

// majukanStatus memajukan tahap proses satu langkah berurutan (FR-STS-01).
// Badan permintaan boleh kosong atau {"tahap": "PENGERINGAN"} untuk
// memastikan tahap tujuan.
func (a *App) majukanStatus(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req struct {
		Tahap string `json:"tahap"`
	}
	_ = c.Bind(&req)
	ctx := c.Request().Context()
	err = a.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		t, err := a.ambilTransaksi(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := a.PeriksaCabangTransaksi(c, t); err != nil {
			return err
		}
		if t.StatusTransaksi == "DIBATALKAN" || t.StatusTransaksi == "SUDAH_DIAMBIL" {
			return Validasi("transaksi berstatus %s tidak dapat diproses lagi", t.StatusTransaksi)
		}
		if t.StatusTransaksi == "SIAP_DIAMBIL" {
			return Validasi("cucian sudah siap diambil")
		}
		var tahapSekarang string
		err = tx.QueryRowContext(ctx, `
			SELECT tahap FROM proses_pengerjaan
			WHERE transaksi_id = $1 AND waktu_selesai IS NULL
			ORDER BY waktu_mulai DESC LIMIT 1`, id).Scan(&tahapSekarang)
		if errors.Is(err, sql.ErrNoRows) {
			return Validasi("tidak ada tahap proses yang sedang berjalan")
		}
		if err != nil {
			return err
		}
		berikutnya := tahapBerikutnya(tahapSekarang)
		if berikutnya == "" {
			return Validasi("tahap proses sudah selesai")
		}
		if req.Tahap != "" && req.Tahap != berikutnya {
			return Validasi("tahap berikutnya harus %s, bukan %s", berikutnya, req.Tahap)
		}
		// Data seed lama bisa punya tahap yang mulai di masa depan.
		// Selesai tidak boleh mendahului mulai, dan tahap berikutnya
		// tidak boleh mulai sebelum tahap ini selesai.
		var waktuSelesai time.Time
		if err := tx.QueryRowContext(ctx, `
			UPDATE proses_pengerjaan
			SET waktu_selesai = GREATEST(now(), waktu_mulai)
			WHERE transaksi_id = $1 AND tahap = $2 AND waktu_selesai IS NULL
			RETURNING waktu_selesai`, id, tahapSekarang).Scan(&waktuSelesai); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO proses_pengerjaan (transaksi_id, tahap, waktu_mulai)
			VALUES ($1, $2, GREATEST(now(), $3))`,
			id, berikutnya, waktuSelesai); err != nil {
			return err
		}
		statusLama := t.StatusTransaksi
		statusBaru := "DIPROSES"
		if berikutnya == "SELESAI" {
			statusBaru = "SIAP_DIAMBIL"
			_, err = tx.ExecContext(ctx, `
				UPDATE transaksi SET status_transaksi = $2,
					waktu_siap_diambil = GREATEST(now(), $3),
					diperbarui_pada = now()
				WHERE id = $1`, id, statusBaru, waktuSelesai)
		} else {
			_, err = tx.ExecContext(ctx, `
				UPDATE transaksi SET status_transaksi = $2, diperbarui_pada = now()
				WHERE id = $1`, id, statusBaru)
		}
		if err != nil {
			return err
		}
		if statusBaru != statusLama {
			return CatatRiwayatStatus(ctx, tx, id, PegawaiMasuk(c).ID, statusLama, statusBaru, "tahap "+berikutnya)
		}
		return nil
	})
	if err != nil {
		return TulisGalat(c, err)
	}
	t, err := a.ambilTransaksi(ctx, a.DB, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, t.json())
}

func (a *App) catatPengambilan(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	t, err := a.ambilTransaksi(ctx, a.DB, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	if err := a.PeriksaCabangTransaksi(c, t); err != nil {
		return TulisGalat(c, err)
	}
	if t.StatusTransaksi != "SIAP_DIAMBIL" {
		return TulisGalat(c, Validasi("pengambilan hanya dapat dicatat untuk cucian berstatus SIAP_DIAMBIL"))
	}
	if t.sisaTagihan() > 0 {
		return TulisGalat(c, Validasi("Tagihan belum lunas"))
	}
	if _, err := a.DB.ExecContext(ctx, `
		UPDATE transaksi SET status_transaksi = 'SUDAH_DIAMBIL',
			waktu_pengambilan = now(), diperbarui_pada = now()
		WHERE id = $1`, id); err != nil {
		return TulisGalat(c, err)
	}
	_, _ = a.DB.ExecContext(ctx, `INSERT INTO riwayat_status_transaksi
		(transaksi_id,status_lama,status_baru,pegawai_id,catatan) VALUES($1,'SIAP_DIAMBIL','SUDAH_DIAMBIL',$2,'pengambilan dicatat')`,
		id, PegawaiMasuk(c).ID)
	t, err = a.ambilTransaksi(ctx, a.DB, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, t.json())
}

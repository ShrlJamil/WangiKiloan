// Package laporanlanjutan adalah modul fitur Laporan Bisnis Lanjutan
// (FR-RPA-01 sampai FR-RPA-03). Pendapatan dihitung dari pembayaran yang
// benar-benar diterima pada rentang tanggal (konsisten dengan Laporan
// Harian), jumlah transaksi dari transaksi masuk pada rentang yang sama,
// rata-rata nilai transaksi adalah pendapatan dibagi jumlah transaksi.
package laporanlanjutan

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	// Menu Laporan Bisnis berkode laporan-lanjutan di tabel menu; pemilik
	// selalu lolos WajibMenu, peran lain mengikuti checklist peran_menu.
	izin := []echo.MiddlewareFunc{app.WajibPengelola, app.WajibMenu("laporan-lanjutan", "baca")}
	masuk.GET("/api/reports/analytics", func(c echo.Context) error { return analitik(app, c) }, izin...)
	masuk.GET("/api/reports/analytics/export", func(c echo.Context) error { return ekspor(app, c, "") }, izin...)
	masuk.GET("/api/reports/analytics/export.pdf", func(c echo.Context) error { return ekspor(app, c, "pdf") }, izin...)
	masuk.GET("/api/reports/analytics/export.xlsx", func(c echo.Context) error { return ekspor(app, c, "xlsx") }, izin...)
}

type barisHarian struct {
	Tanggal         string
	Pendapatan      int64
	JumlahTransaksi int64
	PelangganBaru   int64
}

type barisMetode struct {
	Metode           string
	Label            string
	JumlahPembayaran int64
	JumlahTransaksi  int64
	Pendapatan       int64
}

type barisLayanan struct {
	Nama        string
	JumlahBaris int64
	TotalKg     float64
	TotalItem   int64
	Pendapatan  int64
}

type barisCabang struct {
	Nama            string
	JumlahTransaksi int64
	Pendapatan      int64
}

type barisPromo struct {
	NamaPromo      string
	JumlahTerpakai int64
	TotalPotongan  int64
}

type laporanBisnis struct {
	Dari, Sampai          time.Time
	CabangID              int64
	NamaCabang            string
	Pendapatan            int64
	JumlahTransaksi       int64
	TotalKg               float64
	TotalItem             int64
	RataRata              int64
	PelangganBaru         int64
	DeretHarian           []barisHarian
	PerMetode             []barisMetode
	LayananTerlaris       []barisLayanan
	PerCabang             []barisCabang
	PromoTerpakai         []barisPromo
	JumlahVoucherTerpakai int64
	PotonganPromo         int64
	PoinTerpakai          int64
	PotonganPoin          int64
	PelangganBerlangganan int64
	SaldoBeredar          int64
	PemakaianSaldo        int64
}

func uraiParameter(c echo.Context) (dari, sampai time.Time, cabangID int64, err error) {
	dari = core.TanggalHariIniWIB().AddDate(0, 0, -29)
	sampai = core.TanggalHariIniWIB()
	if s := c.QueryParam("dari"); s != "" {
		if dari, err = core.UraiTanggal(s); err != nil {
			return dari, sampai, 0, core.Validasi("dari harus format yyyy-MM-dd")
		}
	}
	if s := c.QueryParam("sampai"); s != "" {
		if sampai, err = core.UraiTanggal(s); err != nil {
			return dari, sampai, 0, core.Validasi("sampai harus format yyyy-MM-dd")
		}
	}
	if sampai.Before(dari) {
		return dari, sampai, 0, core.Validasi("sampai tidak boleh sebelum dari")
	}
	if sampai.Sub(dari) > 366*24*time.Hour {
		return dari, sampai, 0, core.Validasi("rentang laporan maksimal 367 hari")
	}
	if s := c.QueryParam("cabangId"); s != "" {
		if cabangID, err = strconv.ParseInt(s, 10, 64); err != nil || cabangID < 0 {
			return dari, sampai, 0, core.Validasi("cabangId tidak valid")
		}
	}
	return dari, sampai, cabangID, nil
}

func ambilLaporan(ctx context.Context, app *core.App, dari, sampai time.Time, cabangID int64) (*laporanBisnis, error) {
	akhir := sampai.AddDate(0, 0, 1)
	l := &laporanBisnis{Dari: dari, Sampai: sampai, CabangID: cabangID,
		DeretHarian: []barisHarian{}, PerMetode: []barisMetode{},
		LayananTerlaris: []barisLayanan{}, PerCabang: []barisCabang{}, PromoTerpakai: []barisPromo{}}

	if cabangID > 0 {
		err := app.DB.QueryRowContext(ctx, `SELECT nama_cabang FROM cabang WHERE id=$1`, cabangID).Scan(&l.NamaCabang)
		if err != nil {
			return nil, core.TidakDitemukan("cabang")
		}
	}

	err := app.DB.QueryRowContext(ctx, `
		SELECT COALESCE((SELECT SUM(p.jumlah_bayar) FROM pembayaran p
			JOIN transaksi t ON t.id = p.transaksi_id
			WHERE p.tanggal_bayar >= $1 AND p.tanggal_bayar < $2
			  AND t.status_transaksi <> 'DIBATALKAN'
			  AND ($3 = 0 OR t.cabang_id = $3)), 0),
		       COUNT(DISTINCT t.id),
		       COALESCE(SUM(d.jumlah_kg), 0),
		       COALESCE(SUM(d.jumlah_item), 0),
		       COUNT(DISTINCT t.id) FILTER (WHERE t.voucher_id IS NOT NULL),
		       COALESCE((SELECT SUM(t2.nilai_diskon) FROM transaksi t2
			WHERE t2.tanggal_masuk >= $1 AND t2.tanggal_masuk < $2
			  AND t2.status_transaksi <> 'DIBATALKAN'
			  AND ($3 = 0 OR t2.cabang_id = $3)), 0),
		       COALESCE((SELECT SUM(t3.potongan_poin) FROM transaksi t3
			WHERE t3.tanggal_masuk >= $1 AND t3.tanggal_masuk < $2
			  AND t3.status_transaksi <> 'DIBATALKAN'
			  AND ($3 = 0 OR t3.cabang_id = $3)), 0)
		FROM transaksi t LEFT JOIN detail_transaksi d ON d.transaksi_id = t.id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)`,
		dari, akhir, cabangID).Scan(&l.Pendapatan, &l.JumlahTransaksi, &l.TotalKg,
		&l.TotalItem, &l.JumlahVoucherTerpakai, &l.PotonganPromo, &l.PotonganPoin)
	if err != nil {
		return nil, err
	}
	if l.JumlahTransaksi > 0 {
		l.RataRata = l.Pendapatan / l.JumlahTransaksi
	}

	// Pelanggan baru: tanggal daftar pada rentang; bila disaring cabang,
	// pelanggan itu harus pernah bertransaksi di cabang tersebut.
	err = app.DB.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM pelanggan pl
		WHERE pl.tanggal_daftar >= $1::date AND pl.tanggal_daftar < $2::date
		  AND ($3 = 0 OR EXISTS (SELECT 1 FROM transaksi t
			WHERE t.pelanggan_id = pl.id AND t.cabang_id = $3
			  AND t.status_transaksi <> 'DIBATALKAN'))`,
		dari.Format("2006-01-02"), akhir.Format("2006-01-02"), cabangID).Scan(&l.PelangganBaru)
	if err != nil {
		return nil, err
	}

	// Poin terpakai mengikuti transaksi pada rentang agar saringan cabang
	// konsisten dengan potongan poinnya.
	err = app.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(pl.jumlah_poin), 0) FROM poin_loyalitas pl
		JOIN transaksi t ON t.id = pl.transaksi_id
		WHERE pl.jenis = 'PENUKARAN'
		  AND t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)`,
		dari, akhir, cabangID).Scan(&l.PoinTerpakai)
	if err != nil {
		return nil, err
	}

	// Deret harian lengkap termasuk hari tanpa transaksi, tanggal WIB.
	harianRows, err := app.DB.QueryContext(ctx, `
		SELECT d.tanggal::date::text,
		  COALESCE((SELECT SUM(p.jumlah_bayar) FROM pembayaran p
			JOIN transaksi t ON t.id = p.transaksi_id
			WHERE (p.tanggal_bayar AT TIME ZONE 'Asia/Jakarta')::date = d.tanggal
			  AND t.status_transaksi <> 'DIBATALKAN'
			  AND ($3 = 0 OR t.cabang_id = $3)), 0),
		  (SELECT COUNT(*) FROM transaksi t
			WHERE (t.tanggal_masuk AT TIME ZONE 'Asia/Jakarta')::date = d.tanggal
			  AND t.status_transaksi <> 'DIBATALKAN'
			  AND ($3 = 0 OR t.cabang_id = $3)),
		  (SELECT COUNT(*) FROM pelanggan pl
			WHERE pl.tanggal_daftar = d.tanggal
			  AND ($3 = 0 OR EXISTS (SELECT 1 FROM transaksi t
				WHERE t.pelanggan_id = pl.id AND t.cabang_id = $3
				  AND t.status_transaksi <> 'DIBATALKAN')))
		FROM generate_series($1::date, $2::date, interval '1 day') AS d(tanggal)
		ORDER BY d.tanggal`,
		dari.Format("2006-01-02"), sampai.Format("2006-01-02"), cabangID)
	if err != nil {
		return nil, err
	}
	defer harianRows.Close()
	for harianRows.Next() {
		var b barisHarian
		if err := harianRows.Scan(&b.Tanggal, &b.Pendapatan, &b.JumlahTransaksi, &b.PelangganBaru); err != nil {
			return nil, err
		}
		l.DeretHarian = append(l.DeretHarian, b)
	}
	if err := harianRows.Err(); err != nil {
		return nil, err
	}

	// Metode pembayaran selalu empat baris agar grafik frontend stabil.
	metodeRows, err := app.DB.QueryContext(ctx, `
		SELECT m.metode,
		  COUNT(p.id), COUNT(DISTINCT p.transaksi_id), COALESCE(SUM(p.jumlah_bayar), 0)
		FROM (VALUES ('TUNAI'), ('TRANSFER'), ('QRIS'), ('SALDO')) AS m(metode)
		LEFT JOIN pembayaran p ON p.metode = m.metode
		  AND p.tanggal_bayar >= $1 AND p.tanggal_bayar < $2
		  AND EXISTS (SELECT 1 FROM transaksi t WHERE t.id = p.transaksi_id
			AND t.status_transaksi <> 'DIBATALKAN'
			AND ($3 = 0 OR t.cabang_id = $3))
		GROUP BY m.metode
		ORDER BY CASE m.metode WHEN 'TUNAI' THEN 1 WHEN 'TRANSFER' THEN 2
			WHEN 'QRIS' THEN 3 ELSE 4 END`, dari, akhir, cabangID)
	if err != nil {
		return nil, err
	}
	defer metodeRows.Close()
	labelMetode := map[string]string{"TUNAI": "Tunai", "TRANSFER": "Transfer", "QRIS": "QRIS", "SALDO": "Saldo Langganan"}
	for metodeRows.Next() {
		var b barisMetode
		if err := metodeRows.Scan(&b.Metode, &b.JumlahPembayaran, &b.JumlahTransaksi, &b.Pendapatan); err != nil {
			return nil, err
		}
		b.Label = labelMetode[b.Metode]
		l.PerMetode = append(l.PerMetode, b)
	}
	if err := metodeRows.Err(); err != nil {
		return nil, err
	}

	layananRows, err := app.DB.QueryContext(ctx, `
		SELECT l.nama_layanan, COUNT(*) AS jumlah,
		       COALESCE(SUM(d.jumlah_kg), 0), COALESCE(SUM(d.jumlah_item), 0),
		       COALESCE(SUM(d.subtotal), 0)
		FROM detail_transaksi d
		JOIN transaksi t ON t.id = d.transaksi_id
		JOIN layanan l ON l.id = d.layanan_id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)
		GROUP BY l.nama_layanan ORDER BY jumlah DESC, 5 DESC LIMIT 5`, dari, akhir, cabangID)
	if err != nil {
		return nil, err
	}
	defer layananRows.Close()
	for layananRows.Next() {
		var b barisLayanan
		if err := layananRows.Scan(&b.Nama, &b.JumlahBaris, &b.TotalKg, &b.TotalItem, &b.Pendapatan); err != nil {
			return nil, err
		}
		l.LayananTerlaris = append(l.LayananTerlaris, b)
	}
	if err := layananRows.Err(); err != nil {
		return nil, err
	}

	cabangRows, err := app.DB.QueryContext(ctx, `
		SELECT COALESCE(cb.nama_cabang, 'Tanpa cabang'), COUNT(DISTINCT t.id),
		       COALESCE((SELECT SUM(p.jumlah_bayar) FROM pembayaran p
		                 JOIN transaksi t2 ON t2.id = p.transaksi_id
		                 WHERE t2.cabang_id IS NOT DISTINCT FROM t.cabang_id
		                   AND p.tanggal_bayar >= $1 AND p.tanggal_bayar < $2
		                   AND t2.status_transaksi <> 'DIBATALKAN'), 0)
		FROM transaksi t LEFT JOIN cabang cb ON cb.id = t.cabang_id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)
		GROUP BY cb.nama_cabang, t.cabang_id ORDER BY 3 DESC`, dari, akhir, cabangID)
	if err != nil {
		return nil, err
	}
	defer cabangRows.Close()
	for cabangRows.Next() {
		var b barisCabang
		if err := cabangRows.Scan(&b.Nama, &b.JumlahTransaksi, &b.Pendapatan); err != nil {
			return nil, err
		}
		l.PerCabang = append(l.PerCabang, b)
	}
	if err := cabangRows.Err(); err != nil {
		return nil, err
	}

	promoRows, err := app.DB.QueryContext(ctx, `
		SELECT pr.nama_promo, COUNT(DISTINCT t.id), COALESCE(SUM(t.nilai_diskon), 0)
		FROM transaksi t
		JOIN voucher v ON v.id = t.voucher_id
		JOIN promo pr ON pr.id = v.promo_id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)
		GROUP BY pr.nama_promo ORDER BY 2 DESC, 3 DESC`, dari, akhir, cabangID)
	if err != nil {
		return nil, err
	}
	defer promoRows.Close()
	for promoRows.Next() {
		var b barisPromo
		if err := promoRows.Scan(&b.NamaPromo, &b.JumlahTerpakai, &b.TotalPotongan); err != nil {
			return nil, err
		}
		l.PromoTerpakai = append(l.PromoTerpakai, b)
	}
	if err := promoRows.Err(); err != nil {
		return nil, err
	}

	_ = app.DB.QueryRowContext(ctx, `
		SELECT COUNT(DISTINCT pelanggan_id), COALESCE(SUM(sisa_saldo), 0)
		FROM saldo_pelanggan WHERE tanggal_berakhir >= CURRENT_DATE`).
		Scan(&l.PelangganBerlangganan, &l.SaldoBeredar)
	_ = app.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(-perubahan_saldo), 0) FROM mutasi_saldo
		WHERE jenis = 'PEMOTONGAN' AND dibuat_pada >= $1 AND dibuat_pada < $2`,
		dari, akhir).Scan(&l.PemakaianSaldo)
	return l, nil
}

func (l *laporanBisnis) json() map[string]any {
	deret := make([]map[string]any, 0, len(l.DeretHarian))
	for _, b := range l.DeretHarian {
		deret = append(deret, map[string]any{
			"tanggal": b.Tanggal, "pendapatan": b.Pendapatan,
			"jumlahTransaksi": b.JumlahTransaksi, "pelangganBaru": b.PelangganBaru,
		})
	}
	metode := make([]map[string]any, 0, len(l.PerMetode))
	for _, b := range l.PerMetode {
		metode = append(metode, map[string]any{
			"metode": b.Metode, "label": b.Label, "jumlahPembayaran": b.JumlahPembayaran,
			"jumlahTransaksi": b.JumlahTransaksi, "pendapatan": b.Pendapatan,
		})
	}
	terlaris := make([]map[string]any, 0, len(l.LayananTerlaris))
	for _, b := range l.LayananTerlaris {
		terlaris = append(terlaris, map[string]any{
			"namaLayanan": b.Nama, "jumlahBaris": b.JumlahBaris,
			"totalKg": b.TotalKg, "beratKg": b.TotalKg,
			"totalItem": b.TotalItem, "jumlahItem": b.TotalItem,
			"pendapatan": b.Pendapatan,
		})
	}
	perCabang := make([]map[string]any, 0, len(l.PerCabang))
	for _, b := range l.PerCabang {
		perCabang = append(perCabang, map[string]any{
			"namaCabang": b.Nama, "jumlahTransaksi": b.JumlahTransaksi, "pendapatan": b.Pendapatan,
		})
	}
	promo := make([]map[string]any, 0, len(l.PromoTerpakai))
	for _, b := range l.PromoTerpakai {
		promo = append(promo, map[string]any{
			"namaPromo": b.NamaPromo, "jumlahTerpakai": b.JumlahTerpakai,
			"totalPotongan": b.TotalPotongan,
		})
	}
	totalPotongan := l.PotonganPromo + l.PotonganPoin
	var cabangID any
	if l.CabangID > 0 {
		cabangID = l.CabangID
	}
	return map[string]any{
		"dari": l.Dari.Format("2006-01-02"), "sampai": l.Sampai.Format("2006-01-02"),
		"cabangId": cabangID, "namaCabang": l.NamaCabang,
		"pendapatan": l.Pendapatan, "pendapatanTampil": core.FormatRupiah(l.Pendapatan),
		"jumlahTransaksi":              l.JumlahTransaksi,
		"rataRataNilaiTransaksi":       l.RataRata,
		"rataRataTransaksi":            l.RataRata,
		"rataRataNilaiTransaksiTampil": core.FormatRupiah(l.RataRata),
		"pelangganBaru":                l.PelangganBaru,
		"totalKg":                      l.TotalKg, "totalItem": l.TotalItem,
		"deretHarian":           deret,
		"pendapatanPerHari":     deret,
		"perMetodePembayaran":   metode,
		"metodePembayaran":      metode,
		"layananTerlaris":       terlaris,
		"perCabang":             perCabang,
		"promoTerpakai":         promo,
		"jumlahVoucherTerpakai": l.JumlahVoucherTerpakai,
		"voucherTerpakai":       l.JumlahVoucherTerpakai,
		"potonganPromo":         l.PotonganPromo,
		"poinTerpakai":          l.PoinTerpakai,
		"potonganPoin":          l.PotonganPoin,
		"totalPotongan":         totalPotongan,
		"promoVoucher": map[string]any{
			"jumlahVoucherTerpakai": l.JumlahVoucherTerpakai,
			"potonganPromo":         l.PotonganPromo,
			"poinTerpakai":          l.PoinTerpakai,
			"potonganPoin":          l.PotonganPoin,
			"totalPotongan":         totalPotongan,
			"perPromo":              promo,
		},
		"langganan": map[string]any{
			"pelangganBerlangganan": l.PelangganBerlangganan,
			"saldoBeredar":          l.SaldoBeredar,
			"pemakaianSaldo":        l.PemakaianSaldo,
		},
	}
}

func analitik(app *core.App, c echo.Context) error {
	dari, sampai, cabangID, err := uraiParameter(c)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	l, err := ambilLaporan(c.Request().Context(), app, dari, sampai, cabangID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, l.json())
}

func ekspor(app *core.App, c echo.Context, format string) error {
	if format == "" {
		format = strings.ToLower(strings.TrimSpace(c.QueryParam("format")))
	}
	if format == "excel" {
		format = "xlsx"
	}
	if format != "pdf" && format != "xlsx" {
		return core.TulisGalat(c, core.Validasi("format ekspor harus pdf atau xlsx"))
	}
	dari, sampai, cabangID, err := uraiParameter(c)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	l, err := ambilLaporan(c.Request().Context(), app, dari, sampai, cabangID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	nama := fmt.Sprintf("laporan-bisnis-%s_%s.%s",
		dari.Format("2006-01-02"), sampai.Format("2006-01-02"), format)
	c.Response().Header().Set(echo.HeaderContentDisposition,
		fmt.Sprintf(`attachment; filename="%s"`, nama))
	if format == "pdf" {
		return c.Blob(http.StatusOK, "application/pdf", buatPDF(l))
	}
	data, err := buatXLSX(l)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.Blob(http.StatusOK,
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data)
}

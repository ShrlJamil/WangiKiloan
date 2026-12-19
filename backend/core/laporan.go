package core

import (
	"net/http"

	"github.com/labstack/echo/v4"
)

// DaftarkanLaporanHarian memasang laporan harian sederhana (fitur wajib,
// FR-REP-01 dan FR-REP-02).
func (a *App) DaftarkanLaporanHarian(e *echo.Echo) {
	masuk := e.Group("", a.WajibMasuk)
	masuk.GET("/api/reports/daily", a.laporanHarian, a.WajibPengelola)
}

func (a *App) laporanHarian(c echo.Context) error {
	tanggal := TanggalHariIniWIB()
	if s := c.QueryParam("tanggal"); s != "" {
		parsed, err := UraiTanggal(s)
		if err != nil {
			return TulisGalat(c, Validasi("format tanggal harus yyyy-MM-dd"))
		}
		tanggal = parsed
	}
	berikutnya := tanggal.AddDate(0, 0, 1)
	ctx := c.Request().Context()
	batasCabang := a.CabangTerbatas(PegawaiMasuk(c))

	var jumlahTransaksi int64
	var totalKg float64
	err := a.DB.QueryRowContext(ctx, `
		SELECT COUNT(DISTINCT t.id), COALESCE(SUM(d.jumlah_kg), 0)
		FROM transaksi t
		LEFT JOIN detail_transaksi d ON d.transaksi_id = t.id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)`,
		tanggal, berikutnya, batasCabang).Scan(&jumlahTransaksi, &totalKg)
	if err != nil {
		return TulisGalat(c, err)
	}

	var pendapatan int64
	err = a.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(p.jumlah_bayar), 0)
		FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id
		WHERE p.tanggal_bayar >= $1 AND p.tanggal_bayar < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)`,
		tanggal, berikutnya, batasCabang).Scan(&pendapatan)
	if err != nil {
		return TulisGalat(c, err)
	}

	rows, err := a.DB.QueryContext(ctx, `
		SELECT l.nama_layanan, COALESCE(SUM(d.subtotal), 0), COUNT(*)
		FROM detail_transaksi d
		JOIN transaksi t ON t.id = d.transaksi_id
		JOIN layanan l ON l.id = d.layanan_id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)
		GROUP BY l.nama_layanan ORDER BY 2 DESC`,
		tanggal, berikutnya, batasCabang)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	perLayanan := []map[string]any{}
	for rows.Next() {
		var nama string
		var nilai, jumlah int64
		if err := rows.Scan(&nama, &nilai, &jumlah); err != nil {
			return TulisGalat(c, err)
		}
		perLayanan = append(perLayanan, map[string]any{
			"namaLayanan": nama, "pendapatan": nilai, "jumlahBaris": jumlah,
		})
	}

	var siapBelumDiambil int64
	err = a.DB.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM transaksi
		WHERE status_transaksi = 'SIAP_DIAMBIL'
		  AND ($1 = 0 OR cabang_id = $1)`, batasCabang).Scan(&siapBelumDiambil)
	if err != nil {
		return TulisGalat(c, err)
	}

	return c.JSON(http.StatusOK, map[string]any{
		"tanggal":              tanggal.Format("2006-01-02"),
		"jumlahTransaksi":      jumlahTransaksi,
		"totalKg":              totalKg,
		"pendapatan":           pendapatan,
		"pendapatanTampil":     FormatRupiah(pendapatan),
		"pendapatanPerLayanan": perLayanan,
		"siapBelumDiambil":     siapBelumDiambil,
	})
}

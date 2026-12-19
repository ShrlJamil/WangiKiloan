// Package laporanlanjutan adalah modul fitur Laporan Bisnis Lanjutan
// (FR-RPA-01 sampai FR-RPA-03).
package laporanlanjutan

import (
	"net/http"
	"strconv"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/reports/analytics", func(c echo.Context) error { return analitik(app, c) }, app.WajibPengelola)
}

func analitik(app *core.App, c echo.Context) error {
	dari := core.TanggalHariIniWIB().AddDate(0, 0, -29)
	sampai := core.TanggalHariIniWIB()
	var err error
	if s := c.QueryParam("dari"); s != "" {
		if dari, err = core.UraiTanggal(s); err != nil {
			return core.TulisGalat(c, core.Validasi("dari harus format yyyy-MM-dd"))
		}
	}
	if s := c.QueryParam("sampai"); s != "" {
		if sampai, err = core.UraiTanggal(s); err != nil {
			return core.TulisGalat(c, core.Validasi("sampai harus format yyyy-MM-dd"))
		}
	}
	if sampai.Before(dari) {
		return core.TulisGalat(c, core.Validasi("sampai tidak boleh sebelum dari"))
	}
	akhir := sampai.AddDate(0, 0, 1)
	var cabangID int64
	if s := c.QueryParam("cabangId"); s != "" {
		if cabangID, err = strconv.ParseInt(s, 10, 64); err != nil {
			return core.TulisGalat(c, core.Validasi("cabangId tidak valid"))
		}
	}
	ctx := c.Request().Context()

	var pendapatan, jumlahTransaksi int64
	var totalKg float64
	err = app.DB.QueryRowContext(ctx, `
		SELECT COALESCE((SELECT SUM(p.jumlah_bayar) FROM pembayaran p
			JOIN transaksi t ON t.id = p.transaksi_id
			WHERE p.tanggal_bayar >= $1 AND p.tanggal_bayar < $2
			  AND t.status_transaksi <> 'DIBATALKAN'
			  AND ($3 = 0 OR t.cabang_id = $3)), 0),
		       COUNT(DISTINCT t.id), COALESCE(SUM(d.jumlah_kg), 0)
		FROM transaksi t LEFT JOIN detail_transaksi d ON d.transaksi_id = t.id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)`,
		dari, akhir, cabangID).Scan(&pendapatan, &jumlahTransaksi, &totalKg)
	if err != nil {
		return core.TulisGalat(c, err)
	}

	layananRows, err := app.DB.QueryContext(ctx, `
		SELECT l.nama_layanan, COUNT(*) AS jumlah, COALESCE(SUM(d.subtotal), 0)
		FROM detail_transaksi d
		JOIN transaksi t ON t.id = d.transaksi_id
		JOIN layanan l ON l.id = d.layanan_id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)
		GROUP BY l.nama_layanan ORDER BY jumlah DESC LIMIT 5`, dari, akhir, cabangID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer layananRows.Close()
	terlaris := []map[string]any{}
	for layananRows.Next() {
		var nama string
		var jumlah, nilai int64
		if err := layananRows.Scan(&nama, &jumlah, &nilai); err != nil {
			return core.TulisGalat(c, err)
		}
		terlaris = append(terlaris, map[string]any{
			"namaLayanan": nama, "jumlahBaris": jumlah, "pendapatan": nilai,
		})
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
		GROUP BY cb.nama_cabang, t.cabang_id ORDER BY 3 DESC`, dari, akhir)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer cabangRows.Close()
	perCabang := []map[string]any{}
	for cabangRows.Next() {
		var nama string
		var jumlah, nilai int64
		if err := cabangRows.Scan(&nama, &jumlah, &nilai); err != nil {
			return core.TulisGalat(c, err)
		}
		perCabang = append(perCabang, map[string]any{
			"namaCabang": nama, "jumlahTransaksi": jumlah, "pendapatan": nilai,
		})
	}

	var pelangganBerlangganan, saldoBeredar, pemakaianSaldo int64
	_ = app.DB.QueryRowContext(ctx, `
		SELECT COUNT(DISTINCT pelanggan_id), COALESCE(SUM(sisa_saldo), 0)
		FROM saldo_pelanggan WHERE tanggal_berakhir >= CURRENT_DATE`).
		Scan(&pelangganBerlangganan, &saldoBeredar)
	_ = app.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(-perubahan_saldo), 0) FROM mutasi_saldo
		WHERE jenis = 'PEMOTONGAN' AND dibuat_pada >= $1 AND dibuat_pada < $2`,
		dari, akhir).Scan(&pemakaianSaldo)

	return c.JSON(http.StatusOK, map[string]any{
		"dari": dari.Format("2006-01-02"), "sampai": sampai.Format("2006-01-02"),
		"pendapatan": pendapatan, "pendapatanTampil": core.FormatRupiah(pendapatan),
		"jumlahTransaksi": jumlahTransaksi, "totalKg": totalKg,
		"layananTerlaris": terlaris, "perCabang": perCabang,
		"langganan": map[string]any{
			"pelangganBerlangganan": pelangganBerlangganan,
			"saldoBeredar":          saldoBeredar,
			"pemakaianSaldo":        pemakaianSaldo,
		},
	})
}

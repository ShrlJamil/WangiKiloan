// Package tautanpelacakan adalah modul fitur Tautan Pelacakan Pelanggan
// (FR-TRK-01 dan FR-TRK-02). Endpoint publik baca saja ber-token acak
// 128 bit, tanpa nama, nomor telepon, atau alamat pelanggan.
package tautanpelacakan

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	e.GET("/api/tracking/:token", func(c echo.Context) error {
		var nomorNota, status, statusPembayaran, namaCabang string
		var tahap sql.NullString
		var estimasi time.Time
		var totalHarga, totalTerbayar int64
		err := app.DB.QueryRowContext(c.Request().Context(), `
			SELECT t.nomor_nota, t.status_transaksi, t.status_pembayaran,
			       t.estimasi_selesai, t.total_harga,
			       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran
			                 WHERE transaksi_id = t.id), 0),
			       COALESCE((SELECT nama_cabang FROM cabang
			                 WHERE id = t.cabang_id), ''),
			       (SELECT tahap FROM proses_pengerjaan
			        WHERE transaksi_id = t.id
			        ORDER BY (waktu_selesai IS NULL) DESC, waktu_mulai DESC, id DESC
			        LIMIT 1)
			FROM transaksi t WHERE t.token_pelacakan = $1`, c.Param("token")).
			Scan(&nomorNota, &status, &statusPembayaran, &estimasi,
				&totalHarga, &totalTerbayar, &namaCabang, &tahap)
		if err != nil {
			return core.TulisGalat(c, core.TidakDitemukan("tautan pelacakan"))
		}
		sisaTagihan := totalHarga - totalTerbayar
		if sisaTagihan < 0 {
			sisaTagihan = 0
		}
		hasil := map[string]any{
			"namaGerai":        app.PengaturanTeks(c.Request().Context(), "gerai.nama"),
			"logoGerai":        app.PengaturanTeks(c.Request().Context(), "gerai.logo"),
			"namaCabang":       namaCabang,
			"nomorNota":        nomorNota,
			"statusTransaksi":  status,
			"statusPembayaran": statusPembayaran,
			"estimasiSelesai":  core.WaktuJSON(estimasi),
			"sisaTagihan":      sisaTagihan,
		}
		if tahap.Valid && tahap.String != "" {
			hasil["tahapProses"] = tahap.String
		}
		return c.JSON(http.StatusOK, hasil)
	})
}

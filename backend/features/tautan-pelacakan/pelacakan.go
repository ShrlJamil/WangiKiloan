// Package tautanpelacakan adalah modul fitur Tautan Pelacakan Pelanggan
// (FR-TRK-01 dan FR-TRK-02). Endpoint publik baca saja ber-token acak
// 128 bit, tanpa nomor telepon, alamat, atau rincian harga.
package tautanpelacakan

import (
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	e.GET("/api/tracking/:token", func(c echo.Context) error {
		var nomorNota, status string
		var estimasi time.Time
		err := app.DB.QueryRowContext(c.Request().Context(), `
			SELECT nomor_nota, status_transaksi, estimasi_selesai
			FROM transaksi WHERE token_pelacakan = $1`, c.Param("token")).
			Scan(&nomorNota, &status, &estimasi)
		if err != nil {
			return core.TulisGalat(c, core.TidakDitemukan("tautan pelacakan"))
		}
		return c.JSON(http.StatusOK, map[string]any{
			"nomorNota":       nomorNota,
			"statusTransaksi": status,
			"estimasiSelesai": core.WaktuJSON(estimasi),
		})
	})
}

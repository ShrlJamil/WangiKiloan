// Package itempakaian adalah modul fitur Pencatatan Item Pakaian
// (FR-ITM-01 dan FR-ITM-02).
package itempakaian

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.POST("/api/transactions/:id/items", func(c echo.Context) error {
		id, err := core.IDParam(c, "id")
		if err != nil {
			return core.TulisGalat(c, err)
		}
		var req struct {
			Items []struct {
				NamaItem   string `json:"namaItem"`
				Jumlah     int    `json:"jumlah"`
				Keterangan string `json:"keterangan"`
			} `json:"items"`
			NamaItem   string `json:"namaItem"`
			Jumlah     int    `json:"jumlah"`
			Keterangan string `json:"keterangan"`
		}
		if err := core.BindJSON(c, &req); err != nil {
			return core.TulisGalat(c, err)
		}
		items := req.Items
		if len(items) == 0 && req.NamaItem != "" {
			items = append(items, struct {
				NamaItem   string `json:"namaItem"`
				Jumlah     int    `json:"jumlah"`
				Keterangan string `json:"keterangan"`
			}{req.NamaItem, req.Jumlah, req.Keterangan})
		}
		if len(items) == 0 {
			return core.TulisGalat(c, core.Validasi("minimal satu item pakaian wajib diisi"))
		}
		ctx := c.Request().Context()
		var ada bool
		if err := app.DB.QueryRowContext(ctx,
			`SELECT EXISTS(SELECT 1 FROM transaksi WHERE id = $1)`, id).Scan(&ada); err != nil {
			return core.TulisGalat(c, err)
		}
		if !ada {
			return core.TulisGalat(c, core.TidakDitemukan("transaksi"))
		}
		hasil := []map[string]any{}
		for _, item := range items {
			if strings.TrimSpace(item.NamaItem) == "" || item.Jumlah <= 0 {
				return core.TulisGalat(c, core.Validasi("namaItem dan jumlah positif wajib diisi untuk tiap item"))
			}
			var itemID int64
			if err := app.DB.QueryRowContext(ctx, `
				INSERT INTO item_pakaian (transaksi_id, nama_item, jumlah, keterangan)
				VALUES ($1, $2, $3, $4) RETURNING id`,
				id, strings.TrimSpace(item.NamaItem), item.Jumlah, item.Keterangan).Scan(&itemID); err != nil {
				return core.TulisGalat(c, err)
			}
			hasil = append(hasil, map[string]any{
				"idItem": itemID, "namaItem": item.NamaItem,
				"jumlah": item.Jumlah, "keterangan": item.Keterangan,
			})
		}
		return c.JSON(http.StatusCreated, map[string]any{"idTransaksi": id, "data": hasil})
	}, app.WajibMenu("transaksi", "ubah"))
}

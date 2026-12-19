// Package pengingatpelanggan adalah modul fitur Pengingat Pelanggan
// (FR-RMD-01 dan FR-RMD-02): daftar cucian SIAP_DIAMBIL yang belum diambil
// melewati batas hari, bawaan 3 hari dari pengaturan gerai.
package pengingatpelanggan

import (
	"net/http"
	"strconv"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/reminders", func(c echo.Context) error {
		ctx := c.Request().Context()
		batasHari := int(app.PengaturanAngka(ctx, "pengingat.batasHari"))
		if s := c.QueryParam("batasHari"); s != "" {
			n, err := strconv.Atoi(s)
			if err != nil || n <= 0 {
				return core.TulisGalat(c, core.Validasi("batasHari harus bilangan positif"))
			}
			batasHari = n
		}
		rows, err := app.DB.QueryContext(ctx, `
			SELECT t.id, t.nomor_nota, p.nama, p.nomor_telepon,
			       COALESCE(t.waktu_siap_diambil, t.diperbarui_pada),
			       EXISTS(SELECT 1 FROM pengingat_pelanggan pg
			          WHERE pg.transaksi_id = t.id AND pg.status_kirim
			            AND pg.tanggal_kirim >= CURRENT_DATE)
			FROM transaksi t JOIN pelanggan p ON p.id = t.pelanggan_id
			WHERE t.status_transaksi = 'SIAP_DIAMBIL'
			  AND COALESCE(t.waktu_siap_diambil, t.diperbarui_pada) < now() - make_interval(days => $1)
			ORDER BY 5`, batasHari)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		defer rows.Close()
		daftar := []map[string]any{}
		for rows.Next() {
			var id int64
			var nomorNota, nama, telepon string
			var siapPada time.Time
			var sudahHariIni bool
			if err := rows.Scan(&id, &nomorNota, &nama, &telepon, &siapPada, &sudahHariIni); err != nil {
				return core.TulisGalat(c, err)
			}
			daftar = append(daftar, map[string]any{
				"idTransaksi":            id,
				"nomorNota":              nomorNota,
				"namaPelanggan":          nama,
				"nomorTelepon":           telepon,
				"siapDiambilPada":        core.WaktuJSON(siapPada),
				"hariMenunggu":           int(time.Since(siapPada).Hours() / 24),
				"sudahDiingatkanHariIni": sudahHariIni,
			})
		}
		return c.JSON(http.StatusOK, map[string]any{
			"batasHari": batasHari, "data": daftar,
		})
	})
}

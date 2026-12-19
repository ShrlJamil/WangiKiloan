// Package transfer adalah alias kompatibilitas endpoint lama
// /api/settings/payment di atas tabel pengaturan kunci-nilai.
package transfer

import (
	"net/http"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/settings/payment", func(c echo.Context) error { return ambil(app, c) })
	masuk.PATCH("/api/settings/payment", func(c echo.Context) error { return ubah(app, c) },
		app.WajibPemilik, app.WajibMenu("pengaturan", "ubah"))
}

func ambil(app *core.App, c echo.Context) error {
	ctx := c.Request().Context()
	return c.JSON(http.StatusOK, map[string]any{
		"namaGerai":          app.PengaturanTeks(ctx, "gerai.nama"),
		"namaBank":           app.PengaturanTeks(ctx, "transfer.namaBank"),
		"nomorRekening":      app.PengaturanTeks(ctx, "transfer.nomorRekening"),
		"atasNamaRekening":   app.PengaturanTeks(ctx, "transfer.atasNamaRekening"),
		"gambarQris":         app.PengaturanTeks(ctx, "qris.gambar"),
		"templatWhatsapp":    app.PengaturanTeks(ctx, "whatsapp.templatSiapDiambil"),
		"batasHariPengingat": int(app.PengaturanAngka(ctx, "pengingat.batasHari")),
		"komisiPersen":       app.PengaturanAngka(ctx, "komisi.persen"),
	})
}

func ubah(app *core.App, c echo.Context) error {
	var req struct {
		NamaGerai          *string  `json:"namaGerai"`
		NamaBank           *string  `json:"namaBank"`
		NomorRekening      *string  `json:"nomorRekening"`
		AtasNamaRekening   *string  `json:"atasNamaRekening"`
		GambarQris         *string  `json:"gambarQris"`
		TemplatWhatsapp    *string  `json:"templatWhatsapp"`
		BatasHariPengingat *int     `json:"batasHariPengingat"`
		KomisiPersen       *float64 `json:"komisiPersen"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	if req.BatasHariPengingat != nil && *req.BatasHariPengingat <= 0 {
		return core.TulisGalat(c, core.Validasi("batasHariPengingat harus positif"))
	}
	if req.KomisiPersen != nil && (*req.KomisiPersen < 0 || *req.KomisiPersen > 100) {
		return core.TulisGalat(c, core.Validasi("komisiPersen harus antara 0 dan 100"))
	}
	ctx := c.Request().Context()
	pegawaiID := core.PegawaiMasuk(c).ID
	teks := map[string]*string{
		"gerai.nama": req.NamaGerai, "transfer.namaBank": req.NamaBank,
		"transfer.nomorRekening": req.NomorRekening, "transfer.atasNamaRekening": req.AtasNamaRekening,
		"qris.gambar": req.GambarQris, "whatsapp.templatSiapDiambil": req.TemplatWhatsapp,
	}
	for kunci, nilai := range teks {
		if nilai != nil {
			if err := app.SimpanPengaturan(ctx, kunci, *nilai, pegawaiID); err != nil {
				return core.TulisGalat(c, err)
			}
		}
	}
	if req.BatasHariPengingat != nil {
		_ = app.SimpanPengaturan(ctx, "pengingat.batasHari", *req.BatasHariPengingat, pegawaiID)
	}
	if req.KomisiPersen != nil {
		_ = app.SimpanPengaturan(ctx, "komisi.persen", *req.KomisiPersen, pegawaiID)
	}
	app.Audit(ctx, pegawaiID, "UBAH", "pengaturan", "settings/payment", nil, nil)
	return ambil(app, c)
}

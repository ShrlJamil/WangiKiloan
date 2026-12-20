// Package transfer adalah alias kompatibilitas endpoint lama
// /api/settings/payment di atas tabel pengaturan kunci-nilai, sekaligus
// data Cetak QRIS. Gambar QRIS dan logo gerai yang disimpan lewat sini
// juga dicatat sebagai lampiran (GAMBAR_QRIS / LOGO_GERAI) supaya satu
// alur dengan unggahan lampiran di core/modular.go.
package transfer

import (
	"context"
	"database/sql"
	"encoding/base64"
	"net/http"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	// Baca pengaturan pembayaran tetap terbuka bagi pegawai masuk karena
	// kasir membutuhkannya saat menerima transfer/QRIS; mengubahnya dan
	// data cetak QRIS mengikuti menu Pengaturan (pemilik selalu lolos).
	masuk.GET("/api/settings/payment", func(c echo.Context) error { return ambil(app, c) })
	masuk.PATCH("/api/settings/payment", func(c echo.Context) error { return ubah(app, c) },
		app.WajibPemilik, app.WajibMenu("pengaturan", "ubah"))
	masuk.GET("/api/settings/qris-print", func(c echo.Context) error { return cetakQris(app, c) },
		app.WajibMenu("pengaturan", "baca"))
}

func ambil(app *core.App, c echo.Context) error {
	ctx := c.Request().Context()
	return c.JSON(http.StatusOK, map[string]any{
		"namaGerai":          app.PengaturanTeks(ctx, "gerai.nama"),
		"logoGerai":          app.PengaturanTeks(ctx, "gerai.logo"),
		"namaBank":           app.PengaturanTeks(ctx, "transfer.namaBank"),
		"nomorRekening":      app.PengaturanTeks(ctx, "transfer.nomorRekening"),
		"atasNamaRekening":   app.PengaturanTeks(ctx, "transfer.atasNamaRekening"),
		"gambarQris":         app.PengaturanTeks(ctx, "qris.gambar"),
		"templatWhatsapp":    app.PengaturanTeks(ctx, "whatsapp.templatSiapDiambil"),
		"batasHariPengingat": int(app.PengaturanAngka(ctx, "pengingat.batasHari")),
		"komisiPersen":       app.PengaturanAngka(ctx, "komisi.persen"),
	})
}

// validasiGambar menerima kosong (hapus gambar), URL http(s), atau data
// URL gambar PNG/JPEG/WebP maksimal 2 MB. Mengembalikan tipe konten dan
// ukuran byte bila data URL, kosong bila bukan.
func validasiGambar(nilai string) (tipe string, ukuran int, err error) {
	if nilai == "" || strings.HasPrefix(nilai, "https://") || strings.HasPrefix(nilai, "http://") {
		return "", 0, nil
	}
	for _, t := range []string{"image/png", "image/jpeg", "image/webp"} {
		if strings.HasPrefix(nilai, "data:"+t+";base64,") {
			tipe = t
		}
	}
	if tipe == "" {
		return "", 0, core.Validasi("gambar harus URL atau data URL PNG, JPEG, atau WebP")
	}
	isi, e := base64.StdEncoding.DecodeString(strings.TrimPrefix(nilai, "data:"+tipe+";base64,"))
	if e != nil || len(isi) == 0 || len(isi) > 2*1024*1024 {
		return "", 0, core.Validasi("ukuran gambar harus antara 1 byte dan 2 MB")
	}
	return tipe, len(isi), nil
}

// catatLampiranGambar menyimpan salinan lampiran untuk gambar yang masuk
// lewat pengaturan, agar riwayat unggahan QRIS/logo tetap satu tempat.
func catatLampiranGambar(ctx context.Context, app *core.App, jenis, nilai string, pegawaiID int64) error {
	tipe, ukuran, err := validasiGambar(nilai)
	if err != nil || tipe == "" {
		return err
	}
	nama := "qris"
	if jenis == "LOGO_GERAI" {
		nama = "logo-gerai"
	}
	_, err = app.DB.ExecContext(ctx, `INSERT INTO lampiran
		(jenis,nama_berkas,tipe_konten,ukuran_byte,data_url,pengunggah_id)
		VALUES($1,$2,$3,$4,$5,$6)`, jenis, nama, tipe, ukuran, nilai, pegawaiID)
	return err
}

func ubah(app *core.App, c echo.Context) error {
	var req struct {
		NamaGerai          *string  `json:"namaGerai"`
		LogoGerai          *string  `json:"logoGerai"`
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
	for _, gambar := range []*string{req.LogoGerai, req.GambarQris} {
		if gambar != nil {
			if _, _, err := validasiGambar(*gambar); err != nil {
				return core.TulisGalat(c, err)
			}
		}
	}
	ctx := c.Request().Context()
	pegawaiID := core.PegawaiMasuk(c).ID
	teks := map[string]*string{
		"gerai.nama": req.NamaGerai, "gerai.logo": req.LogoGerai,
		"transfer.namaBank":      req.NamaBank,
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
	if req.LogoGerai != nil {
		if err := catatLampiranGambar(ctx, app, "LOGO_GERAI", *req.LogoGerai, pegawaiID); err != nil {
			return core.TulisGalat(c, err)
		}
	}
	if req.GambarQris != nil {
		if err := catatLampiranGambar(ctx, app, "GAMBAR_QRIS", *req.GambarQris, pegawaiID); err != nil {
			return core.TulisGalat(c, err)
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

// cetakQris memberi data siap cetak QRIS statis meja kasir: identitas
// gerai, logo, gambar QRIS, rekening transfer, dan cabang yang dicetak
// (cabangId bila diberikan, selain itu cabang pusat).
func cetakQris(app *core.App, c echo.Context) error {
	ctx := c.Request().Context()
	var cabangID int64
	if s := c.QueryParam("cabangId"); s != "" {
		id, err := strconv.ParseInt(s, 10, 64)
		if err != nil || id <= 0 {
			return core.TulisGalat(c, core.Validasi("cabangId tidak valid"))
		}
		cabangID = id
	}
	var id int64
	var kode, nama, alamat, telepon string
	var pusat bool
	err := app.DB.QueryRowContext(ctx, `SELECT id,kode_cabang,nama_cabang,alamat,nomor_telepon,pusat
		FROM cabang WHERE ($1=0 AND pusat) OR id=$1
		ORDER BY pusat DESC LIMIT 1`, cabangID).Scan(&id, &kode, &nama, &alamat, &telepon, &pusat)
	var cabang any
	if err == nil {
		cabang = map[string]any{
			"idCabang": id, "kodeCabang": kode, "namaCabang": nama,
			"alamat": alamat, "nomorTelepon": telepon, "cabangPusat": pusat,
		}
	} else if cabangID > 0 && err == sql.ErrNoRows {
		return core.TulisGalat(c, core.TidakDitemukan("cabang"))
	}
	gambar := app.PengaturanTeks(ctx, "qris.gambar")
	return c.JSON(http.StatusOK, map[string]any{
		"tersedia":         gambar != "",
		"namaGerai":        app.PengaturanTeks(ctx, "gerai.nama"),
		"logoGerai":        app.PengaturanTeks(ctx, "gerai.logo"),
		"gambarQris":       gambar,
		"namaBank":         app.PengaturanTeks(ctx, "transfer.namaBank"),
		"nomorRekening":    app.PengaturanTeks(ctx, "transfer.nomorRekening"),
		"atasNamaRekening": app.PengaturanTeks(ctx, "transfer.atasNamaRekening"),
		"cabang":           cabang,
	})
}

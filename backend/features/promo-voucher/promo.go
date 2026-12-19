// Package promovoucher adalah modul fitur Promo dan Voucher
// (FR-PRM-01 dan FR-PRM-02).
package promovoucher

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/promotions", func(c echo.Context) error { return daftar(app, c) }, app.WajibPengelola)
	masuk.POST("/api/promotions", func(c echo.Context) error { return buat(app, c) }, app.WajibPengelola)
	masuk.POST("/api/promotions/validate", func(c echo.Context) error { return validasi(app, c) })
}

func daftar(app *core.App, c echo.Context) error {
	ctx := c.Request().Context()
	rows, err := app.DB.QueryContext(ctx, `
		SELECT id, nama_promo, jenis_diskon, nilai_diskon, tanggal_mulai,
		       tanggal_berakhir, batas_pemakaian, minimal_transaksi, aktif,
		       (SELECT COUNT(*) FROM voucher v WHERE v.promo_id = promo.id AND v.status_pakai)
		FROM promo ORDER BY tanggal_berakhir DESC`)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var id, nilai, minimal, terpakai int64
		var nama, jenis string
		var mulai, berakhir time.Time
		var batas sql.NullInt64
		var aktif bool
		if err := rows.Scan(&id, &nama, &jenis, &nilai, &mulai, &berakhir,
			&batas, &minimal, &aktif, &terpakai); err != nil {
			return core.TulisGalat(c, err)
		}
		item := map[string]any{
			"idPromo": id, "namaPromo": nama, "jenisDiskon": jenis,
			"nilaiDiskon": nilai, "tanggalMulai": mulai.In(core.WIB).Format("2006-01-02"),
			"tanggalBerakhir":  berakhir.In(core.WIB).Format("2006-01-02"),
			"minimalTransaksi": minimal, "statusAktif": aktif,
			"jumlahTerpakai": terpakai,
		}
		if batas.Valid {
			item["batasPemakaian"] = batas.Int64
		}
		daftar = append(daftar, item)
	}
	voucherRows, err := app.DB.QueryContext(ctx, `
		SELECT v.id, v.promo_id, v.kode_voucher, v.status_pakai
		FROM voucher v ORDER BY v.kode_voucher`)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer voucherRows.Close()
	vouchers := []map[string]any{}
	for voucherRows.Next() {
		var id, promoID int64
		var kode string
		var terpakai bool
		if err := voucherRows.Scan(&id, &promoID, &kode, &terpakai); err != nil {
			return core.TulisGalat(c, err)
		}
		vouchers = append(vouchers, map[string]any{
			"idVoucher": id, "idPromo": promoID, "kodeVoucher": kode,
			"statusPakai": terpakai,
		})
	}
	return c.JSON(http.StatusOK, map[string]any{"data": daftar, "voucher": vouchers})
}

func buat(app *core.App, c echo.Context) error {
	var req struct {
		NamaPromo        string   `json:"namaPromo"`
		JenisDiskon      string   `json:"jenisDiskon"`
		NilaiDiskon      int64    `json:"nilaiDiskon"`
		TanggalMulai     string   `json:"tanggalMulai"`
		TanggalBerakhir  string   `json:"tanggalBerakhir"`
		BatasPemakaian   *int64   `json:"batasPemakaian"`
		MinimalTransaksi int64    `json:"minimalTransaksi"`
		KodeVoucher      string   `json:"kodeVoucher"`
		KodeVouchers     []string `json:"kodeVouchers"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	if strings.TrimSpace(req.NamaPromo) == "" ||
		(req.JenisDiskon != "PERSEN" && req.JenisDiskon != "NOMINAL") ||
		req.NilaiDiskon <= 0 || (req.JenisDiskon == "PERSEN" && req.NilaiDiskon > 100) {
		return core.TulisGalat(c, core.Validasi("namaPromo, jenisDiskon PERSEN atau NOMINAL, dan nilaiDiskon positif wajib diisi"))
	}
	mulai, err := core.UraiTanggal(req.TanggalMulai)
	if err != nil {
		return core.TulisGalat(c, core.Validasi("tanggalMulai harus format yyyy-MM-dd"))
	}
	berakhir, err := core.UraiTanggal(req.TanggalBerakhir)
	if err != nil || berakhir.Before(mulai) {
		return core.TulisGalat(c, core.Validasi("tanggalBerakhir harus format yyyy-MM-dd dan tidak sebelum tanggalMulai"))
	}
	kode := req.KodeVouchers
	if strings.TrimSpace(req.KodeVoucher) != "" {
		kode = append(kode, strings.TrimSpace(req.KodeVoucher))
	}
	if len(kode) == 0 {
		return core.TulisGalat(c, core.Validasi("minimal satu kodeVoucher wajib diisi"))
	}
	ctx := c.Request().Context()
	var promoID int64
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var batas any
		if req.BatasPemakaian != nil {
			batas = *req.BatasPemakaian
		}
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO promo (nama_promo, jenis_diskon, nilai_diskon, tanggal_mulai,
				tanggal_berakhir, batas_pemakaian, minimal_transaksi)
			VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
			strings.TrimSpace(req.NamaPromo), req.JenisDiskon, req.NilaiDiskon,
			mulai, berakhir, batas, req.MinimalTransaksi).Scan(&promoID); err != nil {
			return err
		}
		for _, k := range kode {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO voucher (promo_id, kode_voucher) VALUES ($1, $2)`,
				promoID, strings.ToUpper(strings.TrimSpace(k))); err != nil {
				if strings.Contains(err.Error(), "voucher_kode_voucher_key") {
					return core.Validasi("kode voucher %s sudah ada", k)
				}
				return err
			}
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, map[string]any{
		"idPromo": promoID, "namaPromo": req.NamaPromo, "kodeVoucher": kode,
	})
}

func validasi(app *core.App, c echo.Context) error {
	var req struct {
		KodeVoucher string `json:"kodeVoucher"`
		Code        string `json:"code"`
		Subtotal    int64  `json:"subtotal"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	kode := strings.TrimSpace(req.KodeVoucher)
	if kode == "" {
		kode = strings.TrimSpace(req.Code)
	}
	if kode == "" || req.Subtotal < 0 {
		return core.TulisGalat(c, core.Validasi("kodeVoucher dan subtotal wajib diisi"))
	}
	ctx := c.Request().Context()
	var promoID int64
	var nama, jenis string
	var nilai, minimal int64
	var mulai, berakhir time.Time
	var batas sql.NullInt64
	var terpakai bool
	err := app.DB.QueryRowContext(ctx, `
		SELECT pr.id, pr.nama_promo, pr.jenis_diskon, pr.nilai_diskon,
		       pr.tanggal_mulai, pr.tanggal_berakhir, pr.batas_pemakaian,
		       pr.minimal_transaksi, v.status_pakai
		FROM voucher v JOIN promo pr ON pr.id = v.promo_id AND pr.aktif
		WHERE v.kode_voucher = $1`, kode).
		Scan(&promoID, &nama, &jenis, &nilai, &mulai, &berakhir, &batas, &minimal, &terpakai)
	if errors.Is(err, sql.ErrNoRows) {
		return c.JSON(http.StatusOK, map[string]any{
			"valid": false, "alasan": "kode voucher tidak ditemukan", "nilaiDiskon": 0,
		})
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	alasan := ""
	hariIni := core.TanggalHariIniWIB()
	switch {
	case terpakai:
		alasan = "voucher sudah pernah dipakai"
	case hariIni.Before(core.TanggalSaja(mulai)) || hariIni.After(core.TanggalSaja(berakhir)):
		alasan = "voucher di luar masa berlaku promo"
	case req.Subtotal < minimal:
		alasan = "subtotal belum mencapai minimal transaksi " + core.FormatRupiah(minimal)
	}
	if alasan == "" && batas.Valid {
		var jumlah int64
		if err := app.DB.QueryRowContext(ctx,
			`SELECT COUNT(*) FROM voucher WHERE promo_id = $1 AND status_pakai`, promoID).Scan(&jumlah); err != nil {
			return core.TulisGalat(c, err)
		}
		if jumlah >= batas.Int64 {
			alasan = "kuota pemakaian promo sudah habis"
		}
	}
	diskon := int64(0)
	if alasan == "" {
		diskon = core.DiskonPromo(jenis, nilai, req.Subtotal)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"valid": alasan == "", "alasan": alasan, "kodeVoucher": kode,
		"namaPromo": nama, "jenisDiskon": jenis, "nilaiDiskon": diskon,
		"subtotal": req.Subtotal, "totalSetelahDiskon": req.Subtotal - diskon,
	})
}

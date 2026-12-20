// Package promovoucher adalah modul fitur Promo dan Voucher
// (FR-PRM-01 dan FR-PRM-02).
package promovoucher

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	baca := app.WajibMenu("promo-voucher", "baca")
	buatMenu := app.WajibMenu("promo-voucher", "buat")
	ubahMenu := app.WajibMenu("promo-voucher", "ubah")
	masuk.GET("/api/promotions", func(c echo.Context) error { return daftar(app, c) }, baca)
	masuk.POST("/api/promotions", func(c echo.Context) error { return buat(app, c) }, app.WajibPengelola, buatMenu)
	masuk.POST("/api/promotions/validate", func(c echo.Context) error { return validasi(app, c) })
	// Voucher terpisah dari pembuatan promo.
	masuk.GET("/api/promotions/vouchers", func(c echo.Context) error { return daftarVoucher(app, c, 0) }, baca)
	masuk.POST("/api/promotions/vouchers", func(c echo.Context) error { return buatVoucher(app, c, 0) }, app.WajibPengelola, buatMenu)
	masuk.PATCH("/api/promotions/vouchers/:voucherId", func(c echo.Context) error { return ubahVoucher(app, c) }, app.WajibPengelola, ubahMenu)
	masuk.POST("/api/vouchers", func(c echo.Context) error { return buatVoucher(app, c, 0) }, app.WajibPengelola, buatMenu)
	masuk.PATCH("/api/vouchers/:voucherId", func(c echo.Context) error { return ubahVoucher(app, c) }, app.WajibPengelola, ubahMenu)
	masuk.GET("/api/promotions/:id", func(c echo.Context) error { return satuPromo(app, c) }, baca)
	masuk.PATCH("/api/promotions/:id", func(c echo.Context) error { return ubahPromo(app, c) }, app.WajibPengelola, ubahMenu)
	masuk.GET("/api/promotions/:id/vouchers", func(c echo.Context) error {
		id, err := core.IDParam(c, "id")
		if err != nil {
			return core.TulisGalat(c, err)
		}
		return daftarVoucher(app, c, id)
	}, baca)
	masuk.POST("/api/promotions/:id/vouchers", func(c echo.Context) error {
		id, err := core.IDParam(c, "id")
		if err != nil {
			return core.TulisGalat(c, err)
		}
		return buatVoucher(app, c, id)
	}, app.WajibPengelola, buatMenu)
	masuk.PATCH("/api/promotions/:id/vouchers/:voucherId", func(c echo.Context) error { return ubahVoucher(app, c) }, app.WajibPengelola, ubahMenu)
}

// statusMasa menurunkan status promo/voucher dari flag aktif dan masa berlaku.
func statusMasa(aktif bool, mulai, berakhir time.Time) string {
	if !aktif {
		return "NONAKTIF"
	}
	hariIni := core.TanggalHariIniWIB()
	if hariIni.Before(core.TanggalSaja(mulai)) {
		return "BELUM_MULAI"
	}
	if hariIni.After(core.TanggalSaja(berakhir)) {
		return "KEDALUWARSA"
	}
	return "AKTIF"
}

func sisaKuota(batas sql.NullInt64, terpakai int64) any {
	if !batas.Valid {
		return nil
	}
	sisa := batas.Int64 - terpakai
	if sisa < 0 {
		sisa = 0
	}
	return sisa
}

const kolomPromo = `pr.id, pr.nama_promo, pr.jenis_diskon, pr.nilai_diskon,
	pr.tanggal_mulai, pr.tanggal_berakhir, pr.batas_pemakaian,
	pr.minimal_transaksi, pr.aktif,
	(SELECT COUNT(*) FROM voucher v WHERE v.promo_id = pr.id),
	(SELECT COUNT(*) FROM voucher v WHERE v.promo_id = pr.id AND v.status_pakai),
	(SELECT COUNT(*) FROM voucher v WHERE v.promo_id = pr.id AND v.aktif AND NOT v.status_pakai)`

func scanPromo(rows interface{ Scan(...any) error }) (map[string]any, error) {
	var id, nilai, minimal, jumlahVoucher, terpakai, tersedia int64
	var nama, jenis string
	var mulai, berakhir time.Time
	var batas sql.NullInt64
	var aktif bool
	if err := rows.Scan(&id, &nama, &jenis, &nilai, &mulai, &berakhir,
		&batas, &minimal, &aktif, &jumlahVoucher, &terpakai, &tersedia); err != nil {
		return nil, err
	}
	mulaiStr := mulai.In(core.WIB).Format("2006-01-02")
	berakhirStr := berakhir.In(core.WIB).Format("2006-01-02")
	item := map[string]any{
		"idPromo": id, "namaPromo": nama, "jenisDiskon": jenis,
		"nilaiDiskon": nilai, "tanggalMulai": mulaiStr,
		"tanggalBerakhir":  berakhirStr,
		"masaBerlaku":      map[string]any{"tanggalMulai": mulaiStr, "tanggalBerakhir": berakhirStr},
		"minimalTransaksi": minimal, "statusAktif": aktif, "aktif": aktif,
		"status":        statusMasa(aktif, mulai, berakhir),
		"jumlahVoucher": jumlahVoucher, "jumlahTerpakai": terpakai,
		"terpakai": terpakai, "voucherTerpakai": terpakai,
		"voucherTersedia": tersedia, "sisaVoucher": tersedia,
		"sisaKuota": sisaKuota(batas, terpakai), "sisa": sisaKuota(batas, terpakai),
		"sisaPemakaian": sisaKuota(batas, terpakai),
	}
	if batas.Valid {
		item["batasPemakaian"] = batas.Int64
		item["kuota"] = batas.Int64
	} else {
		item["batasPemakaian"] = nil
		item["kuota"] = nil
	}
	return item, nil
}

const kolomVoucher = `v.id, v.promo_id, v.kode_voucher, v.status_pakai, v.aktif,
	pr.nama_promo, pr.jenis_diskon, pr.nilai_diskon, pr.tanggal_mulai,
	pr.tanggal_berakhir, pr.batas_pemakaian, pr.minimal_transaksi, pr.aktif,
	(SELECT COUNT(*) FROM voucher vx WHERE vx.promo_id = pr.id AND vx.status_pakai),
	v.dibuat_pada`

func scanVoucher(rows interface{ Scan(...any) error }) (map[string]any, error) {
	var id, promoID, nilai, minimal, terpakai int64
	var kode, nama, jenis string
	var statusPakai, aktif, promoAktif bool
	var mulai, berakhir, dibuat time.Time
	var batas sql.NullInt64
	if err := rows.Scan(&id, &promoID, &kode, &statusPakai, &aktif,
		&nama, &jenis, &nilai, &mulai, &berakhir, &batas, &minimal,
		&promoAktif, &terpakai, &dibuat); err != nil {
		return nil, err
	}
	mulaiStr := mulai.In(core.WIB).Format("2006-01-02")
	berakhirStr := berakhir.In(core.WIB).Format("2006-01-02")
	status := statusMasa(aktif && promoAktif, mulai, berakhir)
	if statusPakai {
		status = "TERPAKAI"
	} else if status == "AKTIF" {
		status = "TERSEDIA"
	}
	item := map[string]any{
		"idVoucher": id, "idPromo": promoID, "kodeVoucher": kode,
		"namaPromo": nama, "jenisDiskon": jenis, "nilaiDiskon": nilai,
		"minimalTransaksi": minimal,
		"tanggalMulai":     mulaiStr, "tanggalBerakhir": berakhirStr,
		"masaBerlaku": map[string]any{"tanggalMulai": mulaiStr, "tanggalBerakhir": berakhirStr},
		"statusPakai": statusPakai, "terpakai": terpakai,
		"jumlahTerpakai": terpakai,
		"sisaKuota":      sisaKuota(batas, terpakai), "sisa": sisaKuota(batas, terpakai),
		"sisaPemakaian": sisaKuota(batas, terpakai),
		"statusAktif":   aktif, "aktif": aktif, "promoAktif": promoAktif,
		"status": status, "dibuatPada": core.WaktuJSON(dibuat),
	}
	if batas.Valid {
		item["kuota"] = batas.Int64
		item["batasPemakaian"] = batas.Int64
	} else {
		item["kuota"] = nil
		item["batasPemakaian"] = nil
	}
	return item, nil
}

func argBool(b *bool) any {
	if b == nil {
		return nil
	}
	return *b
}

// filterBool membaca query boolean opsional; ok=false bila nilainya rusak.
func filterBool(c echo.Context, nama ...string) (nilai *bool, ok bool) {
	for _, n := range nama {
		s := strings.TrimSpace(c.QueryParam(n))
		if s == "" {
			continue
		}
		b, err := strconv.ParseBool(s)
		if err != nil {
			return nil, false
		}
		return &b, true
	}
	return nil, true
}

func queryVoucher(ctx context.Context, app *core.App, c echo.Context, promoID int64, statusAktifUntukVoucher ...bool) ([]map[string]any, error) {
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	namaFilterAktif := []string{"voucherAktif"}
	if len(statusAktifUntukVoucher) > 0 && statusAktifUntukVoucher[0] {
		namaFilterAktif = append(namaFilterAktif, "statusAktif", "aktif")
	}
	aktif, ok := filterBool(c, namaFilterAktif...)
	if !ok {
		return nil, core.Validasi("filter aktif harus true atau false")
	}
	terpakai, ok := filterBool(c, "statusPakai", "terpakai")
	if !ok {
		return nil, core.Validasi("filter statusPakai harus true atau false")
	}
	status := strings.ToUpper(strings.TrimSpace(c.QueryParam("statusVoucher")))
	rows, err := app.DB.QueryContext(ctx, `
		SELECT `+kolomVoucher+`
		FROM voucher v JOIN promo pr ON pr.id = v.promo_id
		WHERE ($1 = 0 OR v.promo_id = $1)
		  AND ($2 = '%%' OR v.kode_voucher ILIKE $2 OR pr.nama_promo ILIKE $2)
		  AND ($3::boolean IS NULL OR v.aktif = $3)
		  AND ($4::boolean IS NULL OR v.status_pakai = $4)
		ORDER BY v.kode_voucher`, promoID, q, argBool(aktif), argBool(terpakai))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	hasil := []map[string]any{}
	for rows.Next() {
		item, err := scanVoucher(rows)
		if err != nil {
			return nil, err
		}
		if status != "" && item["status"] != status {
			continue
		}
		hasil = append(hasil, item)
	}
	return hasil, rows.Err()
}

func ringkasanVoucher(vouchers []map[string]any) map[string]any {
	var aktif, terpakai, tersedia int64
	for _, v := range vouchers {
		if v["statusAktif"] == true {
			aktif++
		}
		if v["statusPakai"] == true {
			terpakai++
		}
		if v["status"] == "TERSEDIA" {
			tersedia++
		}
	}
	return map[string]any{
		"totalVoucher": int64(len(vouchers)), "voucherAktif": aktif,
		"voucherNonaktif": int64(len(vouchers)) - aktif,
		"voucherTerpakai": terpakai, "voucherTersedia": tersedia,
		"sisaVoucher": tersedia,
	}
}

func daftarVoucher(app *core.App, c echo.Context, promoID int64) error {
	if promoID > 0 {
		var ada bool
		if err := app.DB.QueryRowContext(c.Request().Context(),
			`SELECT EXISTS(SELECT 1 FROM promo WHERE id = $1)`, promoID).Scan(&ada); err != nil {
			return core.TulisGalat(c, err)
		}
		if !ada {
			return core.TulisGalat(c, core.TidakDitemukan("promo"))
		}
	}
	vouchers, err := queryVoucher(c.Request().Context(), app, c, promoID, true)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": vouchers, "voucher": vouchers, "ringkasan": ringkasanVoucher(vouchers),
	})
}

func daftar(app *core.App, c echo.Context) error {
	ctx := c.Request().Context()
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	aktif, ok := filterBool(c, "statusAktif", "aktif")
	if !ok {
		return core.TulisGalat(c, core.Validasi("filter aktif harus true atau false"))
	}
	jenis := strings.ToUpper(strings.TrimSpace(c.QueryParam("jenisDiskon")))
	if jenis != "" && jenis != "PERSEN" && jenis != "NOMINAL" {
		return core.TulisGalat(c, core.Validasi("jenisDiskon harus PERSEN atau NOMINAL"))
	}
	status := strings.ToUpper(strings.TrimSpace(c.QueryParam("status")))
	rows, err := app.DB.QueryContext(ctx, `
		SELECT `+kolomPromo+`
		FROM promo pr
		WHERE ($1 = '%%' OR pr.nama_promo ILIKE $1
		       OR EXISTS(SELECT 1 FROM voucher v WHERE v.promo_id = pr.id AND v.kode_voucher ILIKE $1))
		  AND ($2::boolean IS NULL OR pr.aktif = $2)
		  AND ($3 = '' OR pr.jenis_diskon = $3)
		ORDER BY pr.tanggal_berakhir DESC, pr.id DESC`, q, argBool(aktif), jenis)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	var promoAktif, totalKuota, totalTerpakai, sisaTotal int64
	var adaKuota bool
	for rows.Next() {
		item, err := scanPromo(rows)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		if status != "" && item["status"] != status {
			continue
		}
		if item["statusAktif"] == true {
			promoAktif++
		}
		if kuota, ok := item["kuota"].(int64); ok {
			adaKuota = true
			totalKuota += kuota
			if sisa, ok := item["sisaKuota"].(int64); ok {
				sisaTotal += sisa
			}
		}
		totalTerpakai += item["jumlahTerpakai"].(int64)
		daftar = append(daftar, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	vouchers, err := queryVoucher(ctx, app, c, 0)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	// Bila daftar promo tersaring, voucher mengikuti promo yang tampil.
	if q != "%%" || aktif != nil || jenis != "" || status != "" {
		tampil := map[int64]bool{}
		for _, p := range daftar {
			tampil[p["idPromo"].(int64)] = true
		}
		// Filter voucherAktif/statusPakai/statusVoucher tetap dihormati queryVoucher;
		// q yang cocok ke kode voucher mempertahankan promonya lewat EXISTS di atas.
		tersaring := []map[string]any{}
		for _, v := range vouchers {
			if tampil[v["idPromo"].(int64)] {
				tersaring = append(tersaring, v)
			}
		}
		vouchers = tersaring
	}
	ringkasan := ringkasanVoucher(vouchers)
	ringkasan["totalPromo"] = int64(len(daftar))
	ringkasan["promoAktif"] = promoAktif
	ringkasan["promoNonaktif"] = int64(len(daftar)) - promoAktif
	ringkasan["totalTerpakai"] = totalTerpakai
	if adaKuota {
		ringkasan["totalKuota"] = totalKuota
		ringkasan["sisaKuota"] = sisaTotal
	} else {
		ringkasan["totalKuota"] = nil
		ringkasan["sisaKuota"] = nil
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": daftar, "voucher": vouchers, "ringkasan": ringkasan,
	})
}

func satuPromo(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item, err := ambilPromo(c.Request().Context(), app, id)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	vouchers, err := queryVoucher(c.Request().Context(), app, c, id)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item["voucher"] = vouchers
	return c.JSON(http.StatusOK, item)
}

func ambilPromo(ctx context.Context, app *core.App, id int64) (map[string]any, error) {
	row := app.DB.QueryRowContext(ctx,
		`SELECT `+kolomPromo+` FROM promo pr WHERE pr.id = $1`, id)
	item, err := scanPromo(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.TidakDitemukan("promo")
	}
	return item, err
}

func buat(app *core.App, c echo.Context) error {
	var req struct {
		NamaPromo        string   `json:"namaPromo"`
		JenisDiskon      string   `json:"jenisDiskon"`
		NilaiDiskon      int64    `json:"nilaiDiskon"`
		TanggalMulai     string   `json:"tanggalMulai"`
		TanggalBerakhir  string   `json:"tanggalBerakhir"`
		BatasPemakaian   *int64   `json:"batasPemakaian"`
		Kuota            *int64   `json:"kuota"`
		MinimalTransaksi int64    `json:"minimalTransaksi"`
		KodeVoucher      string   `json:"kodeVoucher"`
		KodeVouchers     []string `json:"kodeVouchers"`
		StatusAktif      *bool    `json:"statusAktif"`
		Aktif            *bool    `json:"aktif"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	if strings.TrimSpace(req.NamaPromo) == "" ||
		(req.JenisDiskon != "PERSEN" && req.JenisDiskon != "NOMINAL") ||
		req.NilaiDiskon <= 0 || (req.JenisDiskon == "PERSEN" && req.NilaiDiskon > 100) ||
		req.MinimalTransaksi < 0 {
		return core.TulisGalat(c, core.Validasi("namaPromo, jenisDiskon PERSEN atau NOMINAL, dan nilaiDiskon positif wajib diisi"))
	}
	if req.BatasPemakaian == nil {
		req.BatasPemakaian = req.Kuota
	}
	if req.BatasPemakaian != nil && *req.BatasPemakaian <= 0 {
		return core.TulisGalat(c, core.Validasi("batasPemakaian harus positif"))
	}
	mulai, err := core.UraiTanggal(req.TanggalMulai)
	if err != nil {
		return core.TulisGalat(c, core.Validasi("tanggalMulai harus format yyyy-MM-dd"))
	}
	berakhir, err := core.UraiTanggal(req.TanggalBerakhir)
	if err != nil || berakhir.Before(mulai) {
		return core.TulisGalat(c, core.Validasi("tanggalBerakhir harus format yyyy-MM-dd dan tidak sebelum tanggalMulai"))
	}
	kode, err := normalisasiKode(req.KodeVoucher, req.KodeVouchers)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if len(kode) == 0 {
		return core.TulisGalat(c, core.Validasi("minimal satu kodeVoucher wajib diisi"))
	}
	aktif := true
	if req.StatusAktif != nil {
		aktif = *req.StatusAktif
	} else if req.Aktif != nil {
		aktif = *req.Aktif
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
				tanggal_berakhir, batas_pemakaian, minimal_transaksi, aktif)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
			strings.TrimSpace(req.NamaPromo), req.JenisDiskon, req.NilaiDiskon,
			mulai, berakhir, batas, req.MinimalTransaksi, aktif).Scan(&promoID); err != nil {
			return err
		}
		return sisipVoucher(ctx, tx, promoID, kode)
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item, err := ambilPromo(ctx, app, promoID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item["kodeVoucher"] = kode
	return c.JSON(http.StatusCreated, item)
}

func normalisasiKode(tunggal string, banyak []string) ([]string, error) {
	mentah := append([]string{}, banyak...)
	if strings.TrimSpace(tunggal) != "" {
		mentah = append(mentah, tunggal)
	}
	hasil := []string{}
	terlihat := map[string]bool{}
	for _, k := range mentah {
		k = strings.ToUpper(strings.TrimSpace(k))
		if k == "" {
			return nil, core.Validasi("kodeVoucher tidak boleh kosong")
		}
		if terlihat[k] {
			return nil, core.Validasi("kode voucher %s dobel dalam permintaan", k)
		}
		terlihat[k] = true
		hasil = append(hasil, k)
	}
	return hasil, nil
}

func sisipVoucher(ctx context.Context, tx *sql.Tx, promoID int64, kode []string) error {
	for _, k := range kode {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO voucher (promo_id, kode_voucher) VALUES ($1, $2)`,
			promoID, k); err != nil {
			if strings.Contains(err.Error(), "voucher_kode_voucher_key") {
				return core.Validasi("kode voucher %s sudah ada", k)
			}
			return err
		}
	}
	return nil
}

// buatVoucher menambah voucher ke promo yang sudah ada, terpisah dari
// pembuatan promo. promoID 0 berarti diambil dari badan permintaan.
func buatVoucher(app *core.App, c echo.Context, promoID int64) error {
	var req struct {
		PromoID      int64    `json:"promoId"`
		IDPromo      int64    `json:"idPromo"`
		KodeVoucher  string   `json:"kodeVoucher"`
		KodeVouchers []string `json:"kodeVouchers"`
		StatusAktif  *bool    `json:"statusAktif"`
		Aktif        *bool    `json:"aktif"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	if promoID == 0 {
		promoID = req.PromoID
		if promoID == 0 {
			promoID = req.IDPromo
		}
	}
	if promoID <= 0 {
		return core.TulisGalat(c, core.Validasi("promoId wajib diisi"))
	}
	kode, err := normalisasiKode(req.KodeVoucher, req.KodeVouchers)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if len(kode) == 0 {
		return core.TulisGalat(c, core.Validasi("minimal satu kodeVoucher wajib diisi"))
	}
	aktif := true
	if req.StatusAktif != nil {
		aktif = *req.StatusAktif
	} else if req.Aktif != nil {
		aktif = *req.Aktif
	}
	ctx := c.Request().Context()
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var ada bool
		if err := tx.QueryRowContext(ctx,
			`SELECT EXISTS(SELECT 1 FROM promo WHERE id = $1)`, promoID).Scan(&ada); err != nil {
			return err
		}
		if !ada {
			return core.TidakDitemukan("promo")
		}
		for _, k := range kode {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO voucher (promo_id, kode_voucher, aktif) VALUES ($1, $2, $3)`,
				promoID, k, aktif); err != nil {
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
	vouchers, err := queryVoucher(ctx, app, c, promoID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	baru := []map[string]any{}
	for _, v := range vouchers {
		for _, k := range kode {
			if v["kodeVoucher"] == k {
				baru = append(baru, v)
			}
		}
	}
	return c.JSON(http.StatusCreated, map[string]any{
		"data": baru, "voucher": baru, "idPromo": promoID,
		"ringkasan": ringkasanVoucher(baru),
	})
}

// ubahPromo mengubah sebagian field promo, termasuk mengaktifkan dan
// menonaktifkan lewat statusAktif/aktif.
func ubahPromo(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req struct {
		NamaPromo        *string `json:"namaPromo"`
		JenisDiskon      *string `json:"jenisDiskon"`
		NilaiDiskon      *int64  `json:"nilaiDiskon"`
		TanggalMulai     *string `json:"tanggalMulai"`
		TanggalBerakhir  *string `json:"tanggalBerakhir"`
		BatasPemakaian   *int64  `json:"batasPemakaian"`
		Kuota            *int64  `json:"kuota"`
		HapusKuota       bool    `json:"hapusBatasPemakaian"`
		MinimalTransaksi *int64  `json:"minimalTransaksi"`
		StatusAktif      *bool   `json:"statusAktif"`
		Aktif            *bool   `json:"aktif"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var nama, jenis string
	var nilai, minimal int64
	var mulai, berakhir time.Time
	var batas sql.NullInt64
	var aktif bool
	err = app.DB.QueryRowContext(ctx, `
		SELECT nama_promo, jenis_diskon, nilai_diskon, tanggal_mulai,
		       tanggal_berakhir, batas_pemakaian, minimal_transaksi, aktif
		FROM promo WHERE id = $1`, id).
		Scan(&nama, &jenis, &nilai, &mulai, &berakhir, &batas, &minimal, &aktif)
	if errors.Is(err, sql.ErrNoRows) {
		return core.TulisGalat(c, core.TidakDitemukan("promo"))
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if req.NamaPromo != nil {
		nama = strings.TrimSpace(*req.NamaPromo)
	}
	if req.JenisDiskon != nil {
		jenis = strings.ToUpper(strings.TrimSpace(*req.JenisDiskon))
	}
	if req.NilaiDiskon != nil {
		nilai = *req.NilaiDiskon
	}
	if req.TanggalMulai != nil {
		mulai, err = core.UraiTanggal(*req.TanggalMulai)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("tanggalMulai harus format yyyy-MM-dd"))
		}
	}
	if req.TanggalBerakhir != nil {
		berakhir, err = core.UraiTanggal(*req.TanggalBerakhir)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("tanggalBerakhir harus format yyyy-MM-dd"))
		}
	}
	if req.BatasPemakaian == nil {
		req.BatasPemakaian = req.Kuota
	}
	if req.HapusKuota {
		batas = sql.NullInt64{}
	} else if req.BatasPemakaian != nil {
		batas = sql.NullInt64{Int64: *req.BatasPemakaian, Valid: true}
	}
	if req.MinimalTransaksi != nil {
		minimal = *req.MinimalTransaksi
	}
	if req.StatusAktif != nil {
		aktif = *req.StatusAktif
	} else if req.Aktif != nil {
		aktif = *req.Aktif
	}
	if nama == "" || (jenis != "PERSEN" && jenis != "NOMINAL") || nilai <= 0 ||
		(jenis == "PERSEN" && nilai > 100) || minimal < 0 ||
		(batas.Valid && batas.Int64 <= 0) || berakhir.Before(mulai) {
		return core.TulisGalat(c, core.Validasi("field promo tidak valid: periksa namaPromo, jenisDiskon, nilaiDiskon, masa berlaku, kuota, dan minimalTransaksi"))
	}
	var batasArg any
	if batas.Valid {
		batasArg = batas.Int64
	}
	if _, err := app.DB.ExecContext(ctx, `
		UPDATE promo SET nama_promo = $2, jenis_diskon = $3, nilai_diskon = $4,
			tanggal_mulai = $5, tanggal_berakhir = $6, batas_pemakaian = $7,
			minimal_transaksi = $8, aktif = $9
		WHERE id = $1`, id, nama, jenis, nilai, mulai, berakhir, batasArg, minimal, aktif); err != nil {
		return core.TulisGalat(c, err)
	}
	item, err := ambilPromo(ctx, app, id)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, item)
}

// ubahVoucher mengaktifkan/menonaktifkan satu voucher (kolom voucher.aktif).
func ubahVoucher(app *core.App, c echo.Context) error {
	voucherID, err := core.IDParam(c, "voucherId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req struct {
		StatusAktif *bool `json:"statusAktif"`
		Aktif       *bool `json:"aktif"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	aktif := req.StatusAktif
	if aktif == nil {
		aktif = req.Aktif
	}
	if aktif == nil {
		return core.TulisGalat(c, core.Validasi("statusAktif wajib diisi"))
	}
	ctx := c.Request().Context()
	// Bila promo disebut di path, voucher wajib milik promo itu.
	var promoID int64
	if s := c.Param("id"); s != "" {
		promoID, err = core.IDParam(c, "id")
		if err != nil {
			return core.TulisGalat(c, err)
		}
	}
	res, err := app.DB.ExecContext(ctx, `
		UPDATE voucher SET aktif = $2
		WHERE id = $1 AND ($3 = 0 OR promo_id = $3)`, voucherID, *aktif, promoID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return core.TulisGalat(c, core.TidakDitemukan("voucher"))
	}
	row := app.DB.QueryRowContext(ctx, `
		SELECT `+kolomVoucher+`
		FROM voucher v JOIN promo pr ON pr.id = v.promo_id WHERE v.id = $1`, voucherID)
	item, err := scanVoucher(row)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, item)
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
	kode := strings.ToUpper(strings.TrimSpace(req.KodeVoucher))
	if kode == "" {
		kode = strings.ToUpper(strings.TrimSpace(req.Code))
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
	var terpakai, voucherAktif, promoAktif bool
	err := app.DB.QueryRowContext(ctx, `
		SELECT pr.id, pr.nama_promo, pr.jenis_diskon, pr.nilai_diskon,
		       pr.tanggal_mulai, pr.tanggal_berakhir, pr.batas_pemakaian,
		       pr.minimal_transaksi, v.status_pakai, v.aktif, pr.aktif
		FROM voucher v JOIN promo pr ON pr.id = v.promo_id
		WHERE v.kode_voucher = $1`, kode).
		Scan(&promoID, &nama, &jenis, &nilai, &mulai, &berakhir, &batas, &minimal, &terpakai, &voucherAktif, &promoAktif)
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
	case !promoAktif:
		alasan = "promo tidak aktif"
	case !voucherAktif:
		alasan = "voucher tidak aktif"
	case terpakai:
		alasan = "voucher sudah pernah dipakai"
	case hariIni.Before(core.TanggalSaja(mulai)) || hariIni.After(core.TanggalSaja(berakhir)):
		alasan = "voucher di luar masa berlaku promo"
	case req.Subtotal < minimal:
		alasan = "subtotal belum mencapai minimal transaksi " + core.FormatRupiah(minimal)
	}
	var jumlahTerpakai int64
	if err := app.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM voucher WHERE promo_id = $1 AND status_pakai`, promoID).Scan(&jumlahTerpakai); err != nil {
		return core.TulisGalat(c, err)
	}
	if alasan == "" && batas.Valid && jumlahTerpakai >= batas.Int64 {
		alasan = "kuota pemakaian promo sudah habis"
	}
	diskon := int64(0)
	if alasan == "" {
		diskon = core.DiskonPromo(jenis, nilai, req.Subtotal)
	}
	hasil := map[string]any{
		"valid": alasan == "", "alasan": alasan, "kodeVoucher": kode,
		"idPromo": promoID, "namaPromo": nama, "jenisDiskon": jenis,
		"nilaiDiskon": diskon, "minimalTransaksi": minimal,
		"tanggalMulai":    mulai.In(core.WIB).Format("2006-01-02"),
		"tanggalBerakhir": berakhir.In(core.WIB).Format("2006-01-02"),
		"terpakai":        jumlahTerpakai, "jumlahTerpakai": jumlahTerpakai,
		"sisaKuota": sisaKuota(batas, jumlahTerpakai), "sisa": sisaKuota(batas, jumlahTerpakai),
		"statusAktif": voucherAktif && promoAktif,
		"subtotal":    req.Subtotal, "totalSetelahDiskon": req.Subtotal - diskon,
	}
	if batas.Valid {
		hasil["kuota"] = batas.Int64
		hasil["batasPemakaian"] = batas.Int64
	} else {
		hasil["kuota"] = nil
		hasil["batasPemakaian"] = nil
	}
	return c.JSON(http.StatusOK, hasil)
}

// Package stokbahan adalah modul fitur Stok Bahan (FR-STK-01 dan
// FR-STK-02). Stok tidak boleh negatif, bahan di bawah batas minimum
// ditandai perlu diisi ulang. Pegawai yang terbatas cabang hanya
// melihat dan mengubah stok cabangnya sendiri.
package stokbahan

import (
	"context"
	"database/sql"
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	baca := app.WajibMenu("stok-bahan", "baca")
	buatMenu := app.WajibMenu("stok-bahan", "buat")
	ubahMenu := app.WajibMenu("stok-bahan", "ubah")
	masuk.GET("/api/inventory", func(c echo.Context) error { return daftar(app, c) }, baca)
	masuk.POST("/api/inventory", func(c echo.Context) error { return buatBahan(app, c) }, buatMenu)
	masuk.GET("/api/inventory/movements", func(c echo.Context) error { return riwayatMutasi(app, c, 0) }, baca)
	masuk.POST("/api/inventory/movements", func(c echo.Context) error { return mutasi(app, c) }, ubahMenu)
	masuk.GET("/api/inventory/:id", func(c echo.Context) error { return satuBahan(app, c) }, baca)
	masuk.PATCH("/api/inventory/:id", func(c echo.Context) error { return ubahBahan(app, c) }, ubahMenu)
	masuk.GET("/api/inventory/:id/movements", func(c echo.Context) error {
		id, err := core.IDParam(c, "id")
		if err != nil {
			return core.TulisGalat(c, err)
		}
		return riwayatMutasi(app, c, id)
	}, baca)
}

func galatCabangLain() error {
	return core.GalatBaru(http.StatusForbidden, "stok cabang lain tidak dapat diakses pegawai cabang ini")
}

// cabangTujuan menentukan cabang bahan baru dan menegakkan batas cabang:
// pegawai terbatas selalu memakai cabangnya, permintaan cabang lain 403.
func cabangTujuan(app *core.App, pegawai core.Pegawai, diminta *int64) (any, error) {
	batas := app.CabangTerbatas(pegawai)
	if batas != 0 {
		if diminta != nil && *diminta != batas {
			return nil, galatCabangLain()
		}
		return batas, nil
	}
	if diminta != nil {
		if *diminta <= 0 {
			return nil, core.Validasi("cabangId tidak valid")
		}
		return *diminta, nil
	}
	if pegawai.CabangID.Valid {
		return pegawai.CabangID.Int64, nil
	}
	return nil, nil
}

func cekBatasCabang(app *core.App, pegawai core.Pegawai, cabangID sql.NullInt64) error {
	batas := app.CabangTerbatas(pegawai)
	if batas != 0 && (!cabangID.Valid || cabangID.Int64 != batas) {
		return galatCabangLain()
	}
	return nil
}

const kolomBahan = `s.id, s.cabang_id, COALESCE(cb.nama_cabang, ''), s.nama_bahan,
	s.satuan, s.jumlah_stok, s.batas_minimum, s.diperbarui_pada,
	(SELECT COUNT(*) FROM mutasi_stok m WHERE m.stok_bahan_id = s.id),
	COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m
	          WHERE m.stok_bahan_id = s.id AND m.jenis = 'MASUK'), 0),
	COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m
	          WHERE m.stok_bahan_id = s.id AND m.jenis = 'KELUAR'), 0),
	(SELECT MAX(m.dibuat_pada) FROM mutasi_stok m WHERE m.stok_bahan_id = s.id)`

func scanBahan(rows interface{ Scan(...any) error }) (map[string]any, error) {
	var id, jumlahMutasi int64
	var cabangID sql.NullInt64
	var namaCabang, nama, satuan string
	var jumlah, batasMinimum, totalMasuk, totalKeluar float64
	var diperbarui time.Time
	var mutasiTerakhir sql.NullTime
	if err := rows.Scan(&id, &cabangID, &namaCabang, &nama, &satuan,
		&jumlah, &batasMinimum, &diperbarui, &jumlahMutasi,
		&totalMasuk, &totalKeluar, &mutasiTerakhir); err != nil {
		return nil, err
	}
	status := "AMAN"
	if jumlah <= 0 {
		status = "HABIS"
	} else if jumlah <= batasMinimum {
		status = "MENIPIS"
	}
	item := map[string]any{
		"idBahan": id, "namaBahan": nama, "satuan": satuan,
		"jumlahStok": jumlah, "stok": jumlah, "batasMinimum": batasMinimum,
		"perluIsiUlang": jumlah <= batasMinimum, "statusStok": status,
		"namaCabang": namaCabang, "diperbaruiPada": core.WaktuJSON(diperbarui),
		"jumlahMutasi": jumlahMutasi, "totalMasuk": totalMasuk,
		"totalKeluar": totalKeluar,
	}
	if cabangID.Valid {
		item["cabangId"] = cabangID.Int64
	} else {
		item["cabangId"] = nil
	}
	if mutasiTerakhir.Valid {
		item["mutasiTerakhirPada"] = core.WaktuJSON(mutasiTerakhir.Time)
	} else {
		item["mutasiTerakhirPada"] = nil
	}
	return item, nil
}

func ambilBahan(ctx context.Context, app *core.App, id int64) (map[string]any, error) {
	row := app.DB.QueryRowContext(ctx, `
		SELECT `+kolomBahan+`
		FROM stok_bahan s LEFT JOIN cabang cb ON cb.id = s.cabang_id
		WHERE s.id = $1`, id)
	item, err := scanBahan(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.TidakDitemukan("bahan")
	}
	return item, err
}

func daftar(app *core.App, c echo.Context) error {
	pegawai := core.PegawaiMasuk(c)
	batas := app.CabangTerbatas(pegawai)
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	satuan := strings.TrimSpace(c.QueryParam("satuan"))
	var cabangFilter int64
	if s := strings.TrimSpace(c.QueryParam("cabangId")); s != "" {
		n, err := strconv.ParseInt(s, 10, 64)
		if err != nil || n <= 0 {
			return core.TulisGalat(c, core.Validasi("cabangId tidak valid"))
		}
		if batas != 0 && n != batas {
			return core.TulisGalat(c, galatCabangLain())
		}
		cabangFilter = n
	}
	var perlu *bool
	if s := strings.TrimSpace(c.QueryParam("perluIsiUlang")); s != "" {
		b, err := strconv.ParseBool(s)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("perluIsiUlang harus true atau false"))
		}
		perlu = &b
	}
	var perluArg any
	if perlu != nil {
		perluArg = *perlu
	}
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT `+kolomBahan+`
		FROM stok_bahan s LEFT JOIN cabang cb ON cb.id = s.cabang_id
		WHERE ($1 = 0 OR s.cabang_id = $1)
		  AND ($2 = 0 OR s.cabang_id = $2)
		  AND ($3 = '%%' OR s.nama_bahan ILIKE $3 OR s.satuan ILIKE $3
		       OR COALESCE(cb.nama_cabang, '') ILIKE $3)
		  AND ($4 = '' OR s.satuan ILIKE $4)
		  AND ($5::boolean IS NULL OR (s.jumlah_stok <= s.batas_minimum) = $5)
		ORDER BY s.nama_bahan, s.id`, batas, cabangFilter, q, satuan, perluArg)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	var perluCount, habis, aman int64
	perSatuan := map[string]float64{}
	for rows.Next() {
		item, err := scanBahan(rows)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		if item["perluIsiUlang"] == true {
			perluCount++
		}
		switch item["statusStok"] {
		case "HABIS":
			habis++
		case "AMAN":
			aman++
		}
		perSatuan[item["satuan"].(string)] += item["jumlahStok"].(float64)
		daftar = append(daftar, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": daftar,
		"ringkasan": map[string]any{
			"totalBahan": int64(len(daftar)), "perluIsiUlang": perluCount,
			"stokHabis": habis, "stokAman": aman,
			"totalStokPerSatuan": perSatuan,
		},
	})
}

func satuBahan(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item, err := ambilBahan(c.Request().Context(), app, id)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if err := cekBatasCabang(app, core.PegawaiMasuk(c), cabangDariItem(item)); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, item)
}

func cabangDariItem(item map[string]any) sql.NullInt64 {
	if id, ok := item["cabangId"].(int64); ok {
		return sql.NullInt64{Int64: id, Valid: true}
	}
	return sql.NullInt64{}
}

func pastikanCabangAda(ctx context.Context, tx *sql.Tx, cabang any) error {
	if cabang == nil {
		return nil
	}
	var ada bool
	if err := tx.QueryRowContext(ctx,
		`SELECT EXISTS(SELECT 1 FROM cabang WHERE id = $1)`, cabang).Scan(&ada); err != nil {
		return err
	}
	if !ada {
		return core.TidakDitemukan("cabang")
	}
	return nil
}

func buatBahan(app *core.App, c echo.Context) error {
	var req struct {
		NamaBahan    string   `json:"namaBahan"`
		Satuan       string   `json:"satuan"`
		JumlahStok   *float64 `json:"jumlahStok"`
		StokAwal     *float64 `json:"stokAwal"`
		BatasMinimum *float64 `json:"batasMinimum"`
		CabangID     *int64   `json:"cabangId"`
		Keterangan   string   `json:"keterangan"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	nama := strings.TrimSpace(req.NamaBahan)
	satuan := strings.TrimSpace(req.Satuan)
	stokAwal := 0.0
	if req.JumlahStok != nil {
		stokAwal = *req.JumlahStok
	} else if req.StokAwal != nil {
		stokAwal = *req.StokAwal
	}
	batasMinimum := 0.0
	if req.BatasMinimum != nil {
		batasMinimum = *req.BatasMinimum
	}
	if nama == "" || satuan == "" || stokAwal < 0 || batasMinimum < 0 {
		return core.TulisGalat(c, core.Validasi("namaBahan, satuan, jumlahStok tidak negatif, dan batasMinimum tidak negatif wajib diisi"))
	}
	pegawai := core.PegawaiMasuk(c)
	cabang, err := cabangTujuan(app, pegawai, req.CabangID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var bahanID int64
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		if err := pastikanCabangAda(ctx, tx, cabang); err != nil {
			return err
		}
		var dobel bool
		if err := tx.QueryRowContext(ctx, `
			SELECT EXISTS(SELECT 1 FROM stok_bahan
			              WHERE cabang_id IS NOT DISTINCT FROM $1 AND nama_bahan = $2)`,
			cabang, nama).Scan(&dobel); err != nil {
			return err
		}
		if dobel {
			return core.Validasi("bahan %s sudah ada di cabang ini", nama)
		}
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO stok_bahan (cabang_id, nama_bahan, satuan, jumlah_stok, batas_minimum)
			VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			cabang, nama, satuan, stokAwal, batasMinimum).Scan(&bahanID); err != nil {
			return err
		}
		if stokAwal > 0 {
			keterangan := strings.TrimSpace(req.Keterangan)
			if keterangan == "" {
				keterangan = "Stok awal"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO mutasi_stok (stok_bahan_id, pegawai_id, jenis, jumlah, keterangan)
				VALUES ($1, $2, 'MASUK', $3, $4)`,
				bahanID, pegawai.ID, stokAwal, keterangan); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item, err := ambilBahan(ctx, app, bahanID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, item)
}

func ubahBahan(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req struct {
		NamaBahan    *string  `json:"namaBahan"`
		Satuan       *string  `json:"satuan"`
		JumlahStok   *float64 `json:"jumlahStok"`
		BatasMinimum *float64 `json:"batasMinimum"`
		CabangID     *int64   `json:"cabangId"`
		Keterangan   string   `json:"keterangan"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	pegawai := core.PegawaiMasuk(c)
	ctx := c.Request().Context()
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var cabangID sql.NullInt64
		var nama, satuan string
		var jumlahStok, batasMinimum float64
		err := tx.QueryRowContext(ctx, `
			SELECT cabang_id, nama_bahan, satuan, jumlah_stok, batas_minimum
			FROM stok_bahan WHERE id = $1 FOR UPDATE`, id).
			Scan(&cabangID, &nama, &satuan, &jumlahStok, &batasMinimum)
		if errors.Is(err, sql.ErrNoRows) {
			return core.TidakDitemukan("bahan")
		}
		if err != nil {
			return err
		}
		if err := cekBatasCabang(app, pegawai, cabangID); err != nil {
			return err
		}
		if req.NamaBahan != nil {
			nama = strings.TrimSpace(*req.NamaBahan)
		}
		if req.Satuan != nil {
			satuan = strings.TrimSpace(*req.Satuan)
		}
		if req.BatasMinimum != nil {
			batasMinimum = *req.BatasMinimum
		}
		baru := jumlahStok
		if req.JumlahStok != nil {
			baru = *req.JumlahStok
		}
		var cabangBaru any
		if cabangID.Valid {
			cabangBaru = cabangID.Int64
		}
		if req.CabangID != nil {
			cabangBaru, err = cabangTujuan(app, pegawai, req.CabangID)
			if err != nil {
				return err
			}
			if err := pastikanCabangAda(ctx, tx, cabangBaru); err != nil {
				return err
			}
		}
		if nama == "" || satuan == "" || baru < 0 || batasMinimum < 0 {
			return core.Validasi("namaBahan, satuan, jumlahStok tidak negatif, dan batasMinimum tidak negatif wajib diisi")
		}
		var dobel bool
		if err := tx.QueryRowContext(ctx, `
			SELECT EXISTS(SELECT 1 FROM stok_bahan
			              WHERE id <> $1 AND cabang_id IS NOT DISTINCT FROM $2
			                AND nama_bahan = $3)`, id, cabangBaru, nama).Scan(&dobel); err != nil {
			return err
		}
		if dobel {
			return core.Validasi("bahan %s sudah ada di cabang ini", nama)
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE stok_bahan SET cabang_id = $2, nama_bahan = $3, satuan = $4,
				jumlah_stok = $5, batas_minimum = $6, diperbarui_pada = now()
			WHERE id = $1`, id, cabangBaru, nama, satuan, baru, batasMinimum); err != nil {
			return err
		}
		// Perubahan jumlahStok lewat PATCH dicatat sebagai mutasi penyesuaian.
		if selisih := baru - jumlahStok; math.Abs(selisih) > 0.000001 {
			jenis := "MASUK"
			if selisih < 0 {
				jenis = "KELUAR"
				selisih = -selisih
			}
			keterangan := strings.TrimSpace(req.Keterangan)
			if keterangan == "" {
				keterangan = "Penyesuaian stok"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO mutasi_stok (stok_bahan_id, pegawai_id, jenis, jumlah, keterangan)
				VALUES ($1, $2, $3, $4, $5)`,
				id, pegawai.ID, jenis, selisih, keterangan); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item, err := ambilBahan(ctx, app, id)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, item)
}

// riwayatMutasi: filter bahanId, jenis, pegawaiId, cabangId, q
// (bahan/keterangan/pegawai), dari, sampai (yyyy-MM-dd, tanggal mutasi).
func riwayatMutasi(app *core.App, c echo.Context, bahanID int64) error {
	pegawai := core.PegawaiMasuk(c)
	batas := app.CabangTerbatas(pegawai)
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	jenis := strings.ToUpper(strings.TrimSpace(c.QueryParam("jenis")))
	if jenis != "" && jenis != "MASUK" && jenis != "KELUAR" {
		return core.TulisGalat(c, core.Validasi("jenis harus MASUK atau KELUAR"))
	}
	parseID := func(nama string) (int64, error) {
		s := strings.TrimSpace(c.QueryParam(nama))
		if s == "" {
			return 0, nil
		}
		n, err := strconv.ParseInt(s, 10, 64)
		if err != nil || n <= 0 {
			return 0, core.Validasi("%s tidak valid", nama)
		}
		return n, nil
	}
	var err error
	if bahanID == 0 {
		if bahanID, err = parseID("bahanId"); err != nil {
			return core.TulisGalat(c, err)
		}
	}
	pegawaiID, err := parseID("pegawaiId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	cabangFilter, err := parseID("cabangId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if batas != 0 && cabangFilter != 0 && cabangFilter != batas {
		return core.TulisGalat(c, galatCabangLain())
	}
	var dari, sampai any
	if s := strings.TrimSpace(c.QueryParam("dari")); s != "" {
		t, err := core.UraiTanggal(s)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("dari harus format yyyy-MM-dd"))
		}
		dari = t
	}
	if s := strings.TrimSpace(c.QueryParam("sampai")); s != "" {
		t, err := core.UraiTanggal(s)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("sampai harus format yyyy-MM-dd"))
		}
		// Sampai inklusif satu hari penuh.
		sampai = t.AddDate(0, 0, 1)
	}
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT m.id, m.stok_bahan_id, s.nama_bahan, s.satuan,
		       s.cabang_id, COALESCE(cb.nama_cabang, ''),
		       m.pegawai_id, COALESCE(pg.nama, ''), m.jenis, m.jumlah,
		       m.keterangan, m.dibuat_pada, s.jumlah_stok, s.batas_minimum
		FROM mutasi_stok m
		JOIN stok_bahan s ON s.id = m.stok_bahan_id
		LEFT JOIN cabang cb ON cb.id = s.cabang_id
		LEFT JOIN pegawai pg ON pg.id = m.pegawai_id
		WHERE ($1 = 0 OR s.cabang_id = $1)
		  AND ($2 = 0 OR m.stok_bahan_id = $2)
		  AND ($3 = '' OR m.jenis = $3)
		  AND ($4 = 0 OR m.pegawai_id = $4)
		  AND ($5 = 0 OR s.cabang_id = $5)
		  AND ($6 = '%%' OR s.nama_bahan ILIKE $6 OR m.keterangan ILIKE $6
		       OR COALESCE(pg.nama, '') ILIKE $6)
		  AND ($7::timestamptz IS NULL OR m.dibuat_pada >= $7)
		  AND ($8::timestamptz IS NULL OR m.dibuat_pada < $8)
		ORDER BY m.dibuat_pada DESC, m.id DESC`,
		batas, bahanID, jenis, pegawaiID, cabangFilter, q, dari, sampai)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	var totalMasuk, totalKeluar float64
	for rows.Next() {
		var cabangMutasi, pegawaiMutasi sql.NullInt64
		var mutasiID, bahanIDBaris int64
		var namaBahan, satuan, namaCabang, namaPegawai, jenisBaris, keterangan string
		var jumlah, stokSekarang, batasMinimum float64
		var dibuat time.Time
		if err := rows.Scan(&mutasiID, &bahanIDBaris, &namaBahan, &satuan,
			&cabangMutasi, &namaCabang, &pegawaiMutasi, &namaPegawai, &jenisBaris,
			&jumlah, &keterangan, &dibuat, &stokSekarang, &batasMinimum); err != nil {
			return core.TulisGalat(c, err)
		}
		if jenisBaris == "MASUK" {
			totalMasuk += jumlah
		} else {
			totalKeluar += jumlah
		}
		item := map[string]any{
			"idMutasi": mutasiID, "idBahan": bahanIDBaris,
			"namaBahan": namaBahan, "satuan": satuan,
			"namaCabang": namaCabang, "jenis": jenisBaris, "jumlah": jumlah,
			"keterangan": keterangan, "namaPegawai": namaPegawai,
			"dicatatOleh": namaPegawai, "dibuatPada": core.WaktuJSON(dibuat),
			"jumlahStok": stokSekarang, "batasMinimum": batasMinimum,
			"perluIsiUlang": stokSekarang <= batasMinimum,
		}
		if cabangMutasi.Valid {
			item["cabangId"] = cabangMutasi.Int64
		} else {
			item["cabangId"] = nil
		}
		if pegawaiMutasi.Valid {
			item["pegawaiId"] = pegawaiMutasi.Int64
			item["idPegawai"] = pegawaiMutasi.Int64
		} else {
			item["pegawaiId"] = nil
			item["idPegawai"] = nil
		}
		daftar = append(daftar, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": daftar,
		"ringkasan": map[string]any{
			"totalMutasi": int64(len(daftar)),
			"totalMasuk":  totalMasuk, "totalKeluar": totalKeluar,
			"selisih": totalMasuk - totalKeluar,
		},
	})
}

func mutasi(app *core.App, c echo.Context) error {
	var req struct {
		BahanID      *int64   `json:"bahanId"`
		NamaBahan    string   `json:"namaBahan"`
		Satuan       string   `json:"satuan"`
		Jenis        string   `json:"jenis"` // MASUK atau KELUAR
		Jumlah       float64  `json:"jumlah"`
		BatasMinimum *float64 `json:"batasMinimum"`
		CabangID     *int64   `json:"cabangId"`
		Keterangan   string   `json:"keterangan"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	req.Jenis = strings.ToUpper(strings.TrimSpace(req.Jenis))
	if (req.Jenis != "MASUK" && req.Jenis != "KELUAR") || req.Jumlah <= 0 ||
		(req.BatasMinimum != nil && *req.BatasMinimum < 0) {
		return core.TulisGalat(c, core.Validasi("jenis MASUK atau KELUAR dan jumlah positif wajib diisi"))
	}
	if req.BahanID == nil && (strings.TrimSpace(req.NamaBahan) == "" || strings.TrimSpace(req.Satuan) == "") {
		return core.TulisGalat(c, core.Validasi("bahanId atau namaBahan beserta satuan wajib diisi"))
	}
	pegawai := core.PegawaiMasuk(c)
	ctx := c.Request().Context()
	var hasil map[string]any
	err := app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var bahanID int64
		var jumlahStok, batasMinimum float64
		var namaBahan, satuan, namaCabang string
		var cabangID sql.NullInt64
		if req.BahanID != nil {
			err := tx.QueryRowContext(ctx, `
				SELECT s.id, s.nama_bahan, s.satuan, s.jumlah_stok,
				       s.batas_minimum, s.cabang_id, COALESCE(cb.nama_cabang, '')
				FROM stok_bahan s LEFT JOIN cabang cb ON cb.id = s.cabang_id
				WHERE s.id = $1 FOR UPDATE OF s`, *req.BahanID).
				Scan(&bahanID, &namaBahan, &satuan, &jumlahStok,
					&batasMinimum, &cabangID, &namaCabang)
			if errors.Is(err, sql.ErrNoRows) {
				return core.TidakDitemukan("bahan")
			}
			if err != nil {
				return err
			}
			if err := cekBatasCabang(app, pegawai, cabangID); err != nil {
				return err
			}
			if req.CabangID != nil && (!cabangID.Valid || *req.CabangID != cabangID.Int64) {
				return core.Validasi("cabangId tidak sama dengan cabang bahan")
			}
		} else {
			cabang, err := cabangTujuan(app, pegawai, req.CabangID)
			if err != nil {
				return err
			}
			if err := pastikanCabangAda(ctx, tx, cabang); err != nil {
				return err
			}
			if req.BatasMinimum != nil {
				batasMinimum = *req.BatasMinimum
			}
			// Cari dulu: ON CONFLICT tidak menangkap cabang NULL.
			err = tx.QueryRowContext(ctx, `
				SELECT id, nama_bahan, satuan, jumlah_stok, batas_minimum, cabang_id
				FROM stok_bahan
				WHERE cabang_id IS NOT DISTINCT FROM $1 AND nama_bahan = $2
				FOR UPDATE`, cabang, strings.TrimSpace(req.NamaBahan)).
				Scan(&bahanID, &namaBahan, &satuan, &jumlahStok, &batasMinimum, &cabangID)
			if errors.Is(err, sql.ErrNoRows) {
				err = tx.QueryRowContext(ctx, `
					INSERT INTO stok_bahan (cabang_id, nama_bahan, satuan, jumlah_stok, batas_minimum)
					VALUES ($1, $2, $3, 0, $4)
					RETURNING id, nama_bahan, satuan, jumlah_stok, batas_minimum, cabang_id`,
					cabang, strings.TrimSpace(req.NamaBahan), strings.TrimSpace(req.Satuan), batasMinimum).
					Scan(&bahanID, &namaBahan, &satuan, &jumlahStok, &batasMinimum, &cabangID)
			}
			if err != nil {
				return err
			}
			if cabangID.Valid {
				_ = tx.QueryRowContext(ctx,
					`SELECT nama_cabang FROM cabang WHERE id = $1`, cabangID.Int64).Scan(&namaCabang)
			}
		}
		if req.BatasMinimum != nil {
			batasMinimum = *req.BatasMinimum
		}
		baru := jumlahStok + req.Jumlah
		if req.Jenis == "KELUAR" {
			baru = jumlahStok - req.Jumlah
			if baru < 0 {
				return core.Validasi("stok %s hanya %v %s, tidak cukup untuk keluar %v",
					namaBahan, jumlahStok, satuan, req.Jumlah)
			}
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE stok_bahan SET jumlah_stok = $2, batas_minimum = $3,
				diperbarui_pada = now()
			WHERE id = $1`, bahanID, baru, batasMinimum); err != nil {
			return err
		}
		var mutasiID int64
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO mutasi_stok (stok_bahan_id, pegawai_id, jenis, jumlah, keterangan)
			VALUES ($1,$2,$3,$4,$5) RETURNING id`,
			bahanID, pegawai.ID, req.Jenis, req.Jumlah, req.Keterangan).Scan(&mutasiID); err != nil {
			return err
		}
		hasil = map[string]any{
			"idMutasi": mutasiID, "idBahan": bahanID, "namaBahan": namaBahan,
			"satuan": satuan, "jenis": req.Jenis, "jumlah": req.Jumlah,
			"keterangan": req.Keterangan,
			"jumlahStok": baru, "batasMinimum": batasMinimum,
			"perluIsiUlang": baru <= batasMinimum,
			"namaCabang":    namaCabang,
			"pegawaiId":     pegawai.ID, "namaPegawai": pegawai.Nama,
			"dicatatOleh": pegawai.Nama,
		}
		if cabangID.Valid {
			hasil["cabangId"] = cabangID.Int64
		} else {
			hasil["cabangId"] = nil
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, hasil)
}

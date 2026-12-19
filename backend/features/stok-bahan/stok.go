// Package stokbahan adalah modul fitur Stok Bahan (FR-STK-01 dan
// FR-STK-02). Stok tidak boleh negatif, bahan di bawah batas minimum
// ditandai perlu diisi ulang.
package stokbahan

import (
	"database/sql"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/inventory", func(c echo.Context) error { return daftar(app, c) })
	masuk.POST("/api/inventory/movements", func(c echo.Context) error { return mutasi(app, c) })
}

func daftar(app *core.App, c echo.Context) error {
	batas := app.CabangTerbatas(core.PegawaiMasuk(c))
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT s.id, s.cabang_id, COALESCE(cb.nama_cabang, ''), s.nama_bahan,
		       s.satuan, s.jumlah_stok, s.batas_minimum, s.diperbarui_pada
		FROM stok_bahan s LEFT JOIN cabang cb ON cb.id = s.cabang_id
		WHERE ($1 = 0 OR s.cabang_id = $1)
		ORDER BY s.nama_bahan`, batas)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var id int64
		var cabangID sql.NullInt64
		var namaCabang, nama, satuan string
		var jumlah, batasMinimum float64
		var diperbarui time.Time
		if err := rows.Scan(&id, &cabangID, &namaCabang, &nama, &satuan,
			&jumlah, &batasMinimum, &diperbarui); err != nil {
			return core.TulisGalat(c, err)
		}
		item := map[string]any{
			"idBahan": id, "namaBahan": nama, "satuan": satuan,
			"jumlahStok": jumlah, "batasMinimum": batasMinimum,
			"perluIsiUlang":  jumlah <= batasMinimum,
			"namaCabang":     namaCabang,
			"diperbaruiPada": core.WaktuJSON(diperbarui),
		}
		if cabangID.Valid {
			item["cabangId"] = cabangID.Int64
		}
		daftar = append(daftar, item)
	}
	return c.JSON(http.StatusOK, map[string]any{"data": daftar})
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
	if (req.Jenis != "MASUK" && req.Jenis != "KELUAR") || req.Jumlah <= 0 {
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
		var jumlahStok float64
		var namaBahan, satuan string
		if req.BahanID != nil {
			err := tx.QueryRowContext(ctx, `
				SELECT id, nama_bahan, satuan, jumlah_stok FROM stok_bahan
				WHERE id = $1 FOR UPDATE`, *req.BahanID).
				Scan(&bahanID, &namaBahan, &satuan, &jumlahStok)
			if err == sql.ErrNoRows {
				return core.TidakDitemukan("bahan")
			}
			if err != nil {
				return err
			}
		} else {
			var cabangID any
			if req.CabangID != nil {
				cabangID = *req.CabangID
			} else if pegawai.CabangID.Valid {
				cabangID = pegawai.CabangID.Int64
			}
			batas := 0.0
			if req.BatasMinimum != nil {
				batas = *req.BatasMinimum
			}
			err := tx.QueryRowContext(ctx, `
				INSERT INTO stok_bahan (cabang_id, nama_bahan, satuan, jumlah_stok, batas_minimum)
				VALUES ($1, $2, $3, 0, $4)
				ON CONFLICT (cabang_id, nama_bahan) DO UPDATE
				SET satuan = EXCLUDED.satuan
				RETURNING id, nama_bahan, satuan, jumlah_stok`,
				cabangID, strings.TrimSpace(req.NamaBahan), strings.TrimSpace(req.Satuan), batas).
				Scan(&bahanID, &namaBahan, &satuan, &jumlahStok)
			if err != nil {
				return err
			}
			if req.BatasMinimum != nil {
				if _, err := tx.ExecContext(ctx,
					`UPDATE stok_bahan SET batas_minimum = $2 WHERE id = $1`,
					bahanID, *req.BatasMinimum); err != nil {
					return err
				}
			}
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
			UPDATE stok_bahan SET jumlah_stok = $2, diperbarui_pada = now()
			WHERE id = $1`, bahanID, baru); err != nil {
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
			"jumlahStok": baru, "dicatatOleh": pegawai.Nama,
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, hasil)
}

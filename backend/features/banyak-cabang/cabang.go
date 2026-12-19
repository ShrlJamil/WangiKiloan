// Package banyakcabang adalah modul fitur Banyak Cabang (FR-BRC-01 dan
// FR-BRC-02). Cabang membawa alamat terstruktur, provinsi terkunci dari
// cabang pusat.
package banyakcabang

import (
	"database/sql"
	"fmt"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

type cabang struct {
	ID      int64
	Kode    string
	Nama    string
	Alamat  string
	Telepon string
	Aktif   bool
	Desa    sql.NullString
	Kampung string
	RT, RW  string
	Patokan string
	KodePos string
	Peta    string
}

const kolom = `id,kode_cabang,nama_cabang,alamat,nomor_telepon,aktif,desa_kode,kampung,rt,rw,patokan,kode_pos,tautan_peta`

func scanCabang(scan func(...any) error) (cabang, error) {
	var cb cabang
	err := scan(&cb.ID, &cb.Kode, &cb.Nama, &cb.Alamat, &cb.Telepon, &cb.Aktif,
		&cb.Desa, &cb.Kampung, &cb.RT, &cb.RW, &cb.Patokan, &cb.KodePos, &cb.Peta)
	return cb, err
}

func (cb cabang) json(app *core.App, c echo.Context) map[string]any {
	var desa any
	if cb.Desa.Valid {
		desa = cb.Desa.String
	}
	return map[string]any{
		"idCabang": cb.ID, "kodeCabang": cb.Kode, "namaCabang": cb.Nama,
		"alamat": cb.Alamat, "nomorTelepon": cb.Telepon, "statusAktif": cb.Aktif,
		"desaKode": desa, "wilayah": app.TeksWilayah(c.Request().Context(), cb.Desa.String),
		"kampung": cb.Kampung, "rt": cb.RT, "rw": cb.RW, "patokan": cb.Patokan,
		"kodePos": cb.KodePos, "tautanPeta": cb.Peta,
	}
}

type permintaanCabang struct {
	KodeCabang   string  `json:"kodeCabang"`
	NamaCabang   *string `json:"namaCabang"`
	Alamat       *string `json:"alamat"`
	NomorTelepon *string `json:"nomorTelepon"`
	DesaKode     *string `json:"desaKode"`
	Kampung      *string `json:"kampung"`
	RT           *string `json:"rt"`
	RW           *string `json:"rw"`
	Patokan      *string `json:"patokan"`
	KodePos      *string `json:"kodePos"`
	TautanPeta   *string `json:"tautanPeta"`
	StatusAktif  *bool   `json:"statusAktif"`
}

func teks(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/branches", func(c echo.Context) error {
		rows, err := app.DB.QueryContext(c.Request().Context(),
			`SELECT `+kolom+` FROM cabang ORDER BY nama_cabang`)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		defer rows.Close()
		daftar := []map[string]any{}
		for rows.Next() {
			cb, err := scanCabang(rows.Scan)
			if err != nil {
				return core.TulisGalat(c, err)
			}
			daftar = append(daftar, cb.json(app, c))
		}
		return c.JSON(http.StatusOK, map[string]any{"data": daftar})
	}, app.WajibMenu("cabang", "baca"))
	masuk.POST("/api/branches", func(c echo.Context) error {
		var req permintaanCabang
		if err := core.BindJSON(c, &req); err != nil {
			return core.TulisGalat(c, err)
		}
		if strings.TrimSpace(req.KodeCabang) == "" || teks(req.NamaCabang) == "" {
			return core.TulisGalat(c, core.Validasi("kodeCabang dan namaCabang wajib diisi"))
		}
		ctx := c.Request().Context()
		desa := teks(req.DesaKode)
		if desa != "" {
			if err := app.ValidasiDesa(ctx, desa); err != nil {
				return core.TulisGalat(c, err)
			}
		}
		var desaAny any
		if desa != "" {
			desaAny = desa
		}
		row := app.DB.QueryRowContext(ctx, `INSERT INTO cabang
			(kode_cabang,nama_cabang,alamat,nomor_telepon,desa_kode,kampung,rt,rw,patokan,kode_pos,tautan_peta)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING `+kolom,
			strings.ToUpper(strings.TrimSpace(req.KodeCabang)), teks(req.NamaCabang),
			teks(req.Alamat), teks(req.NomorTelepon), desaAny, teks(req.Kampung),
			teks(req.RT), teks(req.RW), teks(req.Patokan), teks(req.KodePos), teks(req.TautanPeta))
		cb, err := scanCabang(row.Scan)
		if err != nil {
			if strings.Contains(err.Error(), "cabang_kode_cabang_key") {
				return core.TulisGalat(c, core.Validasi("kode cabang sudah dipakai"))
			}
			return core.TulisGalat(c, err)
		}
		app.Audit(ctx, core.PegawaiMasuk(c).ID, "BUAT", "cabang", fmt.Sprint(cb.ID), nil, cb.Kode)
		return c.JSON(http.StatusCreated, cb.json(app, c))
	}, app.WajibPengelola, app.WajibMenu("cabang", "buat"))
	masuk.PATCH("/api/branches/:id", func(c echo.Context) error {
		id, err := core.IDParam(c, "id")
		if err != nil {
			return core.TulisGalat(c, err)
		}
		var req permintaanCabang
		if err := core.BindJSON(c, &req); err != nil {
			return core.TulisGalat(c, err)
		}
		ctx := c.Request().Context()
		if req.DesaKode != nil && *req.DesaKode != "" {
			if err := app.ValidasiDesa(ctx, *req.DesaKode); err != nil {
				return core.TulisGalat(c, err)
			}
		}
		row := app.DB.QueryRowContext(ctx, `UPDATE cabang SET
			nama_cabang=COALESCE($2,nama_cabang),alamat=COALESCE($3,alamat),
			nomor_telepon=COALESCE($4,nomor_telepon),desa_kode=COALESCE(NULLIF($5,''),desa_kode),
			kampung=COALESCE($6,kampung),rt=COALESCE($7,rt),rw=COALESCE($8,rw),
			patokan=COALESCE($9,patokan),kode_pos=COALESCE($10,kode_pos),
			tautan_peta=COALESCE($11,tautan_peta),aktif=COALESCE($12,aktif)
			WHERE id=$1 RETURNING `+kolom,
			id, req.NamaCabang, req.Alamat, req.NomorTelepon, teks(req.DesaKode),
			req.Kampung, req.RT, req.RW, req.Patokan, req.KodePos, req.TautanPeta, req.StatusAktif)
		cb, err := scanCabang(row.Scan)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		app.Audit(ctx, core.PegawaiMasuk(c).ID, "UBAH", "cabang", fmt.Sprint(id), nil, cb.Kode)
		return c.JSON(http.StatusOK, cb.json(app, c))
	}, app.WajibPengelola, app.WajibMenu("cabang", "ubah"))
}

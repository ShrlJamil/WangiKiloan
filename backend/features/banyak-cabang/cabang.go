// Package banyakcabang adalah modul fitur Banyak Cabang (FR-BRC-01 dan
// FR-BRC-02). Cabang membawa alamat terstruktur, provinsi terkunci dari
// cabang pusat. Penanda pusat eksplisit di kolom cabang.pusat (migrasi
// 00007) dengan indeks unik parsial: paling banyak satu cabang pusat.
package banyakcabang

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

type cabang struct {
	ID            int64
	Kode          string
	Nama          string
	Alamat        string
	Telepon       string
	Aktif         bool
	Pusat         bool
	JumlahPegawai int64 // pegawai aktif di cabang ini
	TotalPegawai  int64 // semua pegawai termasuk nonaktif
	Desa          sql.NullString
	Wilayah       string
	Kampung       string
	RT, RW        string
	Patokan       string
	KodePos       string
	Peta          string
}

// kolom selalu disertai hitungan pegawai agar daftar dan jawaban ubah
// sama-sama membawa jumlahPegawai tanpa query tambahan per baris.
const kolom = `c.id,c.kode_cabang,c.nama_cabang,c.alamat,c.nomor_telepon,c.aktif,c.pusat,
	(SELECT COUNT(*) FROM pegawai pg WHERE pg.cabang_id=c.id AND pg.status_aktif),
	(SELECT COUNT(*) FROM pegawai pg WHERE pg.cabang_id=c.id),
	c.desa_kode,c.kampung,c.rt,c.rw,c.patokan,c.kode_pos,c.tautan_peta,
	COALESCE((WITH RECURSIVE rantai AS (
		SELECT w.nama,w.tingkat,w.kode_induk,0 AS jarak FROM wilayah w WHERE w.kode=c.desa_kode
		UNION ALL SELECT w.nama,w.tingkat,w.kode_induk,r.jarak+1 FROM wilayah w JOIN rantai r ON w.kode=r.kode_induk)
		SELECT string_agg(nama, ', ' ORDER BY jarak) FROM rantai WHERE tingkat<>'PROVINSI'), '')`

func scanCabang(scan func(...any) error) (cabang, error) {
	var cb cabang
	err := scan(&cb.ID, &cb.Kode, &cb.Nama, &cb.Alamat, &cb.Telepon, &cb.Aktif, &cb.Pusat,
		&cb.JumlahPegawai, &cb.TotalPegawai,
		&cb.Desa, &cb.Kampung, &cb.RT, &cb.RW, &cb.Patokan, &cb.KodePos, &cb.Peta, &cb.Wilayah)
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
		"cabangPusat": cb.Pusat, "pusat": cb.Pusat,
		"jumlahPegawai": cb.JumlahPegawai, "jumlahPegawaiAktif": cb.JumlahPegawai,
		"totalPegawai": cb.TotalPegawai,
		"desaKode":     desa, "wilayah": cb.Wilayah,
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
	CabangPusat  *bool   `json:"cabangPusat"`
	Pusat        *bool   `json:"pusat"`
}

func (r permintaanCabang) mintaPusat() *bool {
	if r.CabangPusat != nil {
		return r.CabangPusat
	}
	return r.Pusat
}

func teks(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}

func ambilCabang(ctx context.Context, app *core.App, id int64) (cabang, error) {
	row := app.DB.QueryRowContext(ctx, `SELECT `+kolom+` FROM cabang c WHERE c.id=$1`, id)
	return scanCabang(row.Scan)
}

// jadikanPusat memindahkan penanda pusat ke cabang id dalam satu transaksi:
// pusat lama dilepas dulu agar indeks unik parsial tidak dilanggar.
func jadikanPusat(ctx context.Context, app *core.App, id int64) error {
	return app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var aktif bool
		err := tx.QueryRowContext(ctx, `SELECT aktif FROM cabang WHERE id=$1 FOR UPDATE`, id).Scan(&aktif)
		if err == sql.ErrNoRows {
			return core.TidakDitemukan("cabang")
		}
		if err != nil {
			return err
		}
		if !aktif {
			return core.Validasi("cabang nonaktif tidak dapat dijadikan cabang pusat, aktifkan dahulu")
		}
		if _, err := tx.ExecContext(ctx, `UPDATE cabang SET pusat=false WHERE pusat AND id<>$1`, id); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE cabang SET pusat=true WHERE id=$1`, id)
		return err
	})
}

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/branches", func(c echo.Context) error {
		ctx := c.Request().Context()
		q := strings.TrimSpace(c.QueryParam("q"))
		var statusAktif any
		if s := c.QueryParam("statusAktif"); s != "" {
			b, err := strconv.ParseBool(s)
			if err != nil {
				return core.TulisGalat(c, core.Validasi("statusAktif harus true atau false"))
			}
			statusAktif = b
		}
		rows, err := app.DB.QueryContext(ctx,
			`SELECT `+kolom+` FROM cabang c
			 WHERE ($1='' OR c.nama_cabang ILIKE '%'||$1||'%' OR c.kode_cabang ILIKE '%'||$1||'%'
			        OR c.alamat ILIKE '%'||$1||'%')
			   AND ($2::boolean IS NULL OR c.aktif=$2)
			 ORDER BY c.pusat DESC, c.nama_cabang`, q, statusAktif)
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
		if err := rows.Err(); err != nil {
			return core.TulisGalat(c, err)
		}
		var total, aktif, pegawai int64
		var pusatID sql.NullInt64
		var pusatNama sql.NullString
		_ = app.DB.QueryRowContext(ctx, `SELECT COUNT(*),
			COUNT(*) FILTER (WHERE aktif),
			(SELECT COUNT(*) FROM pegawai WHERE status_aktif AND cabang_id IS NOT NULL),
			(SELECT id FROM cabang WHERE pusat LIMIT 1),
			(SELECT nama_cabang FROM cabang WHERE pusat LIMIT 1)
			FROM cabang`).Scan(&total, &aktif, &pegawai, &pusatID, &pusatNama)
		var cabangPusat any
		if pusatID.Valid {
			cabangPusat = map[string]any{"idCabang": pusatID.Int64, "namaCabang": pusatNama.String}
		}
		return c.JSON(http.StatusOK, map[string]any{
			"data": daftar,
			"ringkasan": map[string]any{
				"totalCabang": total, "cabangAktif": aktif,
				"cabangNonaktif": total - aktif, "jumlahPegawai": pegawai,
				"cabangPusat": cabangPusat,
			},
		})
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
		aktif := true
		if req.StatusAktif != nil {
			aktif = *req.StatusAktif
		}
		var id int64
		err := app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
			err := tx.QueryRowContext(ctx, `INSERT INTO cabang
				(kode_cabang,nama_cabang,alamat,nomor_telepon,aktif,desa_kode,kampung,rt,rw,patokan,kode_pos,tautan_peta)
				VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
				strings.ToUpper(strings.TrimSpace(req.KodeCabang)), teks(req.NamaCabang),
				teks(req.Alamat), teks(req.NomorTelepon), aktif, desaAny, teks(req.Kampung),
				teks(req.RT), teks(req.RW), teks(req.Patokan), teks(req.KodePos), teks(req.TautanPeta)).Scan(&id)
			if err != nil {
				return err
			}
			if p := req.mintaPusat(); p != nil && *p {
				if !aktif {
					return core.Validasi("cabang nonaktif tidak dapat dijadikan cabang pusat")
				}
				if _, err := tx.ExecContext(ctx, `UPDATE cabang SET pusat=false WHERE pusat`); err != nil {
					return err
				}
				_, err = tx.ExecContext(ctx, `UPDATE cabang SET pusat=true WHERE id=$1`, id)
				return err
			}
			return nil
		})
		if err != nil {
			if strings.Contains(err.Error(), "cabang_kode_cabang_key") {
				return core.TulisGalat(c, core.Validasi("kode cabang sudah dipakai"))
			}
			return core.TulisGalat(c, err)
		}
		cb, err := ambilCabang(ctx, app, id)
		if err != nil {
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
		awal, err := ambilCabang(ctx, app, id)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		if req.DesaKode != nil && *req.DesaKode != "" {
			if err := app.ValidasiDesa(ctx, *req.DesaKode); err != nil {
				return core.TulisGalat(c, err)
			}
		}
		// Cabang pusat tidak boleh dinonaktifkan atau dilepas penandanya
		// begitu saja; jadikan cabang lain pusat lebih dahulu.
		if awal.Pusat && req.StatusAktif != nil && !*req.StatusAktif {
			return core.TulisGalat(c, core.Validasi(
				"cabang pusat tidak dapat dinonaktifkan, jadikan cabang lain sebagai pusat dahulu"))
		}
		if p := req.mintaPusat(); p != nil && !*p && awal.Pusat {
			return core.TulisGalat(c, core.Validasi(
				"penanda cabang pusat hanya berpindah dengan menjadikan cabang lain sebagai pusat"))
		}
		row := app.DB.QueryRowContext(ctx, `UPDATE cabang SET
			nama_cabang=COALESCE($2,nama_cabang),alamat=COALESCE($3,alamat),
			nomor_telepon=COALESCE($4,nomor_telepon),desa_kode=COALESCE(NULLIF($5,''),desa_kode),
			kampung=COALESCE($6,kampung),rt=COALESCE($7,rt),rw=COALESCE($8,rw),
			patokan=COALESCE($9,patokan),kode_pos=COALESCE($10,kode_pos),
			tautan_peta=COALESCE($11,tautan_peta),aktif=COALESCE($12,aktif)
			WHERE id=$1 RETURNING id`,
			id, req.NamaCabang, req.Alamat, req.NomorTelepon, teks(req.DesaKode),
			req.Kampung, req.RT, req.RW, req.Patokan, req.KodePos, req.TautanPeta, req.StatusAktif)
		var diubah int64
		if err := row.Scan(&diubah); err != nil {
			return core.TulisGalat(c, err)
		}
		if p := req.mintaPusat(); p != nil && *p && !awal.Pusat {
			if err := jadikanPusat(ctx, app, id); err != nil {
				return core.TulisGalat(c, err)
			}
		}
		cb, err := ambilCabang(ctx, app, id)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		app.Audit(ctx, core.PegawaiMasuk(c).ID, "UBAH", "cabang", fmt.Sprint(id), nil, cb.Kode)
		return c.JSON(http.StatusOK, cb.json(app, c))
	}, app.WajibPengelola, app.WajibMenu("cabang", "ubah"))
	masuk.POST("/api/branches/:id/center", func(c echo.Context) error {
		id, err := core.IDParam(c, "id")
		if err != nil {
			return core.TulisGalat(c, err)
		}
		ctx := c.Request().Context()
		if err := jadikanPusat(ctx, app, id); err != nil {
			return core.TulisGalat(c, err)
		}
		cb, err := ambilCabang(ctx, app, id)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		app.Audit(ctx, core.PegawaiMasuk(c).ID, "JADIKAN_PUSAT", "cabang",
			fmt.Sprint(id), nil, cb.Kode)
		return c.JSON(http.StatusOK, cb.json(app, c))
	}, app.WajibPengelola, app.WajibMenu("cabang", "ubah"))
}

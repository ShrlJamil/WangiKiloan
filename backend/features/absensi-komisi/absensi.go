// Package absensikomisi adalah modul fitur Absensi dan Komisi Pegawai
// (FR-ABS-01 sampai FR-ABS-03). Komisi dihitung sebagai persentase dari
// total transaksi yang ditangani pegawai, aturannya di pengaturan gerai.
package absensikomisi

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.POST("/api/attendance", func(c echo.Context) error { return catat(app, c) })
	masuk.PATCH("/api/attendance/:id", func(c echo.Context) error { return koreksi(app, c) }, app.WajibPengelola)
	masuk.GET("/api/commissions", func(c echo.Context) error { return komisi(app, c) }, app.WajibPengelola)
}

func catat(app *core.App, c echo.Context) error {
	var req struct {
		Jenis     string `json:"jenis"` // MASUK atau PULANG
		PegawaiID *int64 `json:"pegawaiId"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	if req.Jenis != "MASUK" && req.Jenis != "PULANG" {
		return core.TulisGalat(c, core.Validasi("jenis absensi harus MASUK atau PULANG"))
	}
	pegawai := core.PegawaiMasuk(c)
	pegawaiID := pegawai.ID
	if req.PegawaiID != nil && *req.PegawaiID != pegawai.ID {
		if !app.Pengelola(pegawai) {
			return core.TulisGalat(c, core.GalatBaru(http.StatusForbidden,
				"hanya pemilik yang dapat mencatat absensi pegawai lain"))
		}
		pegawaiID = *req.PegawaiID
	}
	sekarang := time.Now().In(core.WIB)
	tanggal := core.TanggalHariIniWIB()
	jam := sekarang.Format("15:04:05")
	ctx := c.Request().Context()

	var id int64
	var jamMasuk, jamKeluar sql.NullString
	var err error
	if req.Jenis == "MASUK" {
		err = app.DB.QueryRowContext(ctx, `
			INSERT INTO absensi (pegawai_id, tanggal, jam_masuk)
			VALUES ($1, $2, $3)
			ON CONFLICT (pegawai_id, tanggal) DO UPDATE
			SET jam_masuk = COALESCE(absensi.jam_masuk, EXCLUDED.jam_masuk)
			RETURNING id, jam_masuk::text, jam_keluar::text`,
			pegawaiID, tanggal, jam).Scan(&id, &jamMasuk, &jamKeluar)
	} else {
		err = app.DB.QueryRowContext(ctx, `
			INSERT INTO absensi (pegawai_id, tanggal, jam_keluar)
			VALUES ($1, $2, $3)
			ON CONFLICT (pegawai_id, tanggal) DO UPDATE
			SET jam_keluar = EXCLUDED.jam_keluar
			RETURNING id, jam_masuk::text, jam_keluar::text`,
			pegawaiID, tanggal, jam).Scan(&id, &jamMasuk, &jamKeluar)
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	hasil := map[string]any{
		"idAbsensi": id, "idPegawai": pegawaiID,
		"tanggal": tanggal.Format("2006-01-02"), "jenis": req.Jenis,
	}
	if jamMasuk.Valid {
		hasil["jamMasuk"] = jamMasuk.String
	}
	if jamKeluar.Valid {
		hasil["jamKeluar"] = jamKeluar.String
	}
	return c.JSON(http.StatusCreated, hasil)
}

func koreksi(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req struct {
		Tanggal   *string `json:"tanggal"`
		JamMasuk  *string `json:"jamMasuk"`
		JamKeluar *string `json:"jamKeluar"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	var tanggal any
	if req.Tanggal != nil {
		t, err := core.UraiTanggal(*req.Tanggal)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("tanggal harus format yyyy-MM-dd"))
		}
		tanggal = t
	}
	hasil, err := app.DB.ExecContext(c.Request().Context(), `
		UPDATE absensi SET
			tanggal = COALESCE($2, tanggal),
			jam_masuk = COALESCE($3::time, jam_masuk),
			jam_keluar = COALESCE($4::time, jam_keluar)
		WHERE id = $1`, id, tanggal, req.JamMasuk, req.JamKeluar)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if n, _ := hasil.RowsAffected(); n == 0 {
		return core.TulisGalat(c, core.TidakDitemukan("absensi"))
	}
	return c.JSON(http.StatusOK, map[string]any{"idAbsensi": id, "pesan": "absensi diperbarui"})
}

func komisi(app *core.App, c echo.Context) error {
	periode := c.QueryParam("periode")
	if periode == "" {
		periode = time.Now().In(core.WIB).Format("2006-01")
	}
	awal, err := time.ParseInLocation("2006-01", periode, core.WIB)
	if err != nil {
		return core.TulisGalat(c, core.Validasi("periode harus format yyyy-MM"))
	}
	akhir := awal.AddDate(0, 1, 0)
	ctx := c.Request().Context()

	persen := app.PengaturanAngka(ctx, "komisi.persen")

	rows, err := app.DB.QueryContext(ctx, `
		SELECT pg.id, pg.nama,
			(SELECT COUNT(*) FROM absensi ab
			 WHERE ab.pegawai_id = pg.id AND ab.tanggal >= $1 AND ab.tanggal < $2),
			(SELECT COUNT(*) FROM transaksi t
			 WHERE t.pegawai_id = pg.id AND t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
			   AND t.status_transaksi <> 'DIBATALKAN'),
			COALESCE((SELECT SUM(t.total_harga) FROM transaksi t
			 WHERE t.pegawai_id = pg.id AND t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
			   AND t.status_transaksi <> 'DIBATALKAN'), 0)
		FROM pegawai pg WHERE pg.status_aktif ORDER BY pg.nama`, awal, akhir)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	type baris struct {
		id, hariHadir, jumlahTransaksi, totalTransaksi int64
		nama                                           string
	}
	var daftar []baris
	for rows.Next() {
		var b baris
		if err := rows.Scan(&b.id, &b.nama, &b.hariHadir, &b.jumlahTransaksi, &b.totalTransaksi); err != nil {
			return core.TulisGalat(c, err)
		}
		daftar = append(daftar, b)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	hasil := []map[string]any{}
	for _, b := range daftar {
		totalKomisi := int64(float64(b.totalTransaksi) * persen / 100)
		if _, err := app.DB.ExecContext(ctx, `
			INSERT INTO komisi_pegawai (pegawai_id, jenis_aturan, nilai_aturan, periode, total_komisi)
			VALUES ($1, 'PERSEN_TRANSAKSI', $2, $3, $4)
			ON CONFLICT (pegawai_id, periode, jenis_aturan) DO UPDATE
			SET nilai_aturan = EXCLUDED.nilai_aturan, total_komisi = EXCLUDED.total_komisi`,
			b.id, int64(persen), periode, totalKomisi); err != nil {
			return core.TulisGalat(c, err)
		}
		hasil = append(hasil, map[string]any{
			"idPegawai": b.id, "namaPegawai": b.nama, "periode": periode,
			"hariHadir": b.hariHadir, "jumlahTransaksi": b.jumlahTransaksi,
			"totalTransaksi": b.totalTransaksi, "komisiPersen": persen,
			"totalKomisi": totalKomisi,
		})
	}
	return c.JSON(http.StatusOK, map[string]any{"periode": periode, "data": hasil})
}

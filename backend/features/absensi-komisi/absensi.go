// Package absensikomisi adalah modul fitur Absensi dan Komisi Pegawai
// (FR-ABS-01 sampai FR-ABS-03). Komisi dihitung sebagai persentase dari
// total transaksi yang ditangani pegawai, aturannya di pengaturan gerai.
// Daftar absensi menampilkan semua pegawai aktif pada tanggal terpilih
// beserta status turunannya, termasuk yang belum absen.
package absensikomisi

import (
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
	masuk.GET("/api/attendance", func(c echo.Context) error { return daftar(app, c) },
		app.WajibMenu("absensi-komisi", "baca"))
	masuk.POST("/api/attendance", func(c echo.Context) error { return catat(app, c) },
		app.WajibMenu("absensi-komisi", "buat"))
	masuk.PATCH("/api/attendance/:id", func(c echo.Context) error { return koreksi(app, c) },
		app.WajibPengelola, app.WajibMenu("absensi-komisi", "ubah"))
	masuk.GET("/api/commissions", func(c echo.Context) error { return komisi(app, c) },
		app.WajibPengelola, app.WajibMenu("absensi-komisi", "baca"))
}

// cabangFilter membaca query cabangId; pegawai terbatas cabang selalu
// dikunci ke cabangnya sendiri apa pun isi query.
func cabangFilter(app *core.App, c echo.Context) (int64, error) {
	if batas := app.CabangTerbatas(core.PegawaiMasuk(c)); batas != 0 {
		return batas, nil
	}
	s := strings.TrimSpace(c.QueryParam("cabangId"))
	if s == "" {
		return 0, nil
	}
	id, err := strconv.ParseInt(s, 10, 64)
	if err != nil || id <= 0 {
		return 0, core.Validasi("cabangId tidak valid")
	}
	return id, nil
}

// statusTurunan menurunkan status kehadiran dari jam masuk dan pulang.
func statusTurunan(jamMasuk, jamKeluar sql.NullString) string {
	switch {
	case jamMasuk.Valid && jamKeluar.Valid:
		return "SUDAH_PULANG"
	case jamMasuk.Valid:
		return "HADIR"
	case jamKeluar.Valid:
		return "SUDAH_PULANG"
	default:
		return "BELUM_ABSEN"
	}
}

// daftar adalah GET /api/attendance?tanggal=yyyy-MM-dd&cabangId=.
// Semua pegawai aktif tampil, yang belum punya baris absensi pada
// tanggal itu berstatus BELUM_ABSEN dengan idAbsensi null.
func daftar(app *core.App, c echo.Context) error {
	tanggal := core.TanggalHariIniWIB()
	if s := strings.TrimSpace(c.QueryParam("tanggal")); s != "" {
		t, err := core.UraiTanggal(s)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("tanggal harus format yyyy-MM-dd"))
		}
		tanggal = t
	}
	cabangID, err := cabangFilter(app, c)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	rows, err := app.DB.QueryContext(ctx, `
		SELECT pg.id, pg.nama, pg.username, pg.jabatan, pg.nomor_telepon,
		       pg.cabang_id, COALESCE(cb.nama_cabang, ''),
		       COALESCE((SELECT string_agg(pp.peran_kode, ',' ORDER BY pr.urutan)
		                 FROM peran_pegawai pp JOIN peran pr ON pr.kode = pp.peran_kode
		                 WHERE pp.pegawai_id = pg.id), ''),
		       ab.id, ab.jam_masuk::text, ab.jam_keluar::text, COALESCE(ab.catatan, '')
		FROM pegawai pg
		LEFT JOIN cabang cb ON cb.id = pg.cabang_id
		LEFT JOIN absensi ab ON ab.pegawai_id = pg.id AND ab.tanggal = $1
		WHERE pg.status_aktif AND ($2 = 0 OR pg.cabang_id = $2)
		ORDER BY pg.nama`, tanggal.Format("2006-01-02"), cabangID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	data := []map[string]any{}
	var hadir, masihHadir, sudahPulang, belumAbsen int64
	for rows.Next() {
		var pegawaiID int64
		var nama, username, jabatan, telepon, namaCabang, daftarPeran, catatan string
		var pegawaiCabang sql.NullInt64
		var absensiID sql.NullInt64
		var jamMasuk, jamKeluar sql.NullString
		if err := rows.Scan(&pegawaiID, &nama, &username, &jabatan, &telepon,
			&pegawaiCabang, &namaCabang, &daftarPeran, &absensiID,
			&jamMasuk, &jamKeluar, &catatan); err != nil {
			return core.TulisGalat(c, err)
		}
		status := statusTurunan(jamMasuk, jamKeluar)
		switch status {
		case "HADIR":
			hadir++
			masihHadir++
		case "SUDAH_PULANG":
			hadir++
			sudahPulang++
		default:
			belumAbsen++
		}
		item := map[string]any{
			"idPegawai": pegawaiID, "namaPegawai": nama, "username": username,
			"jabatan": jabatan, "nomorTelepon": telepon, "namaCabang": namaCabang,
			"tanggal": tanggal.Format("2006-01-02"), "status": status,
			"catatan": catatan,
		}
		if daftarPeran != "" {
			item["daftarPeran"] = strings.Split(daftarPeran, ",")
		} else {
			item["daftarPeran"] = []string{}
		}
		if pegawaiCabang.Valid {
			item["cabangId"] = pegawaiCabang.Int64
		} else {
			item["cabangId"] = nil
		}
		if absensiID.Valid {
			item["idAbsensi"] = absensiID.Int64
		} else {
			item["idAbsensi"] = nil
		}
		if jamMasuk.Valid {
			item["jamMasuk"] = jamMasuk.String
		} else {
			item["jamMasuk"] = nil
		}
		if jamKeluar.Valid {
			item["jamKeluar"] = jamKeluar.String
		} else {
			item["jamKeluar"] = nil
		}
		data = append(data, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}

	// Kartu komisi bulan ini mengikuti bulan tanggal terpilih dan
	// lingkup cabang yang sama, dihitung per pegawai seperti
	// GET /api/commissions lalu dijumlahkan.
	persen := app.PengaturanAngka(ctx, "komisi.persen")
	awalBulan := time.Date(tanggal.Year(), tanggal.Month(), 1, 0, 0, 0, 0, core.WIB)
	akhirBulan := awalBulan.AddDate(0, 1, 0)
	var totalKomisiBulanIni int64
	err = app.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(FLOOR(total_transaksi * $4 / 100)), 0)::bigint FROM (
			SELECT COALESCE(SUM(t.total_harga), 0) AS total_transaksi
			FROM pegawai pg
			LEFT JOIN transaksi t ON t.pegawai_id = pg.id
				AND t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
				AND t.status_transaksi <> 'DIBATALKAN'
				AND ($3 = 0 OR t.cabang_id = $3)
			WHERE pg.status_aktif AND ($3 = 0 OR pg.cabang_id = $3)
			GROUP BY pg.id
		) per_pegawai`, awalBulan, akhirBulan, cabangID, persen).Scan(&totalKomisiBulanIni)
	if err != nil {
		return core.TulisGalat(c, err)
	}

	hasil := map[string]any{
		"tanggal": tanggal.Format("2006-01-02"),
		"data":    data,
		"ringkasan": map[string]any{
			"totalPegawai": int64(len(data)), "hadir": hadir,
			"masihHadir": masihHadir, "sudahPulang": sudahPulang,
			"belumAbsen": belumAbsen, "komisiPersen": persen,
			"totalKomisiBulanIni": totalKomisiBulanIni,
			"periodeKomisi":       awalBulan.Format("2006-01"),
		},
	}
	if cabangID != 0 {
		hasil["cabangId"] = cabangID
	}
	return c.JSON(http.StatusOK, hasil)
}

func catat(app *core.App, c echo.Context) error {
	var req struct {
		Jenis     string `json:"jenis"` // MASUK atau PULANG
		PegawaiID *int64 `json:"pegawaiId"`
		Catatan   string `json:"catatan"`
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
	ctx := c.Request().Context()
	// Pegawai tujuan wajib ada, aktif, dan di dalam batas cabang pencatat.
	var namaPegawai string
	var cabangPegawai sql.NullInt64
	err := app.DB.QueryRowContext(ctx, `
		SELECT nama, cabang_id FROM pegawai WHERE id = $1 AND status_aktif`,
		pegawaiID).Scan(&namaPegawai, &cabangPegawai)
	if errors.Is(err, sql.ErrNoRows) {
		return core.TulisGalat(c, core.TidakDitemukan("pegawai"))
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if batas := app.CabangTerbatas(pegawai); batas != 0 &&
		cabangPegawai.Valid && cabangPegawai.Int64 != batas {
		return core.TulisGalat(c, core.GalatBaru(http.StatusForbidden,
			"pegawai ini milik cabang lain"))
	}
	sekarang := time.Now().In(core.WIB)
	tanggal := core.TanggalHariIniWIB()
	jam := sekarang.Format("15:04:05")
	catatan := strings.TrimSpace(req.Catatan)

	var id int64
	var jamMasuk, jamKeluar sql.NullString
	var catatanTersimpan string
	if req.Jenis == "MASUK" {
		err = app.DB.QueryRowContext(ctx, `
			INSERT INTO absensi (pegawai_id, tanggal, jam_masuk, catatan)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (pegawai_id, tanggal) DO UPDATE
			SET jam_masuk = COALESCE(absensi.jam_masuk, EXCLUDED.jam_masuk),
			    catatan = CASE WHEN EXCLUDED.catatan <> '' THEN EXCLUDED.catatan
			                   ELSE absensi.catatan END
			RETURNING id, jam_masuk::text, jam_keluar::text, catatan`,
			pegawaiID, tanggal.Format("2006-01-02"), jam, catatan).Scan(&id, &jamMasuk, &jamKeluar, &catatanTersimpan)
	} else {
		err = app.DB.QueryRowContext(ctx, `
			INSERT INTO absensi (pegawai_id, tanggal, jam_keluar, catatan)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (pegawai_id, tanggal) DO UPDATE
			SET jam_keluar = EXCLUDED.jam_keluar,
			    catatan = CASE WHEN EXCLUDED.catatan <> '' THEN EXCLUDED.catatan
			                   ELSE absensi.catatan END
			RETURNING id, jam_masuk::text, jam_keluar::text, catatan`,
			pegawaiID, tanggal.Format("2006-01-02"), jam, catatan).Scan(&id, &jamMasuk, &jamKeluar, &catatanTersimpan)
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	hasil := map[string]any{
		"idAbsensi": id, "idPegawai": pegawaiID, "namaPegawai": namaPegawai,
		"tanggal": tanggal.Format("2006-01-02"), "jenis": req.Jenis,
		"status": statusTurunan(jamMasuk, jamKeluar), "catatan": catatanTersimpan,
	}
	if jamMasuk.Valid {
		hasil["jamMasuk"] = jamMasuk.String
	} else {
		hasil["jamMasuk"] = nil
	}
	if jamKeluar.Valid {
		hasil["jamKeluar"] = jamKeluar.String
	} else {
		hasil["jamKeluar"] = nil
	}
	return c.JSON(http.StatusCreated, hasil)
}

// uraiJam menerima HH:MM atau HH:MM:SS dan mengembalikan bentuk HH:MM:SS.
func uraiJam(s string) (string, error) {
	s = strings.TrimSpace(s)
	for _, format := range []string{"15:04:05", "15:04"} {
		if t, err := time.Parse(format, s); err == nil {
			return t.Format("15:04:05"), nil
		}
	}
	return "", core.Validasi("jam harus format HH:MM atau HH:MM:SS")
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
		Catatan   *string `json:"catatan"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var hasil map[string]any
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var pegawaiID int64
		var namaPegawai, catatan string
		var cabangPegawai sql.NullInt64
		var tanggal time.Time
		var jamMasuk, jamKeluar sql.NullString
		err := tx.QueryRowContext(ctx, `
			SELECT ab.pegawai_id, pg.nama, pg.cabang_id, ab.tanggal,
			       ab.jam_masuk::text, ab.jam_keluar::text, COALESCE(ab.catatan, '')
			FROM absensi ab JOIN pegawai pg ON pg.id = ab.pegawai_id
			WHERE ab.id = $1 FOR UPDATE OF ab`, id).
			Scan(&pegawaiID, &namaPegawai, &cabangPegawai, &tanggal,
				&jamMasuk, &jamKeluar, &catatan)
		if errors.Is(err, sql.ErrNoRows) {
			return core.TidakDitemukan("absensi")
		}
		if err != nil {
			return err
		}
		if batas := app.CabangTerbatas(core.PegawaiMasuk(c)); batas != 0 &&
			cabangPegawai.Valid && cabangPegawai.Int64 != batas {
			return core.GalatBaru(http.StatusForbidden, "absensi ini milik cabang lain")
		}
		if req.Tanggal != nil {
			t, err := core.UraiTanggal(strings.TrimSpace(*req.Tanggal))
			if err != nil {
				return core.Validasi("tanggal harus format yyyy-MM-dd")
			}
			tanggal = t
		}
		// Jam kosong mengosongkan kolomnya, misalnya koreksi salah catat.
		if req.JamMasuk != nil {
			if strings.TrimSpace(*req.JamMasuk) == "" {
				jamMasuk = sql.NullString{}
			} else {
				jam, err := uraiJam(*req.JamMasuk)
				if err != nil {
					return err
				}
				jamMasuk = sql.NullString{String: jam, Valid: true}
			}
		}
		if req.JamKeluar != nil {
			if strings.TrimSpace(*req.JamKeluar) == "" {
				jamKeluar = sql.NullString{}
			} else {
				jam, err := uraiJam(*req.JamKeluar)
				if err != nil {
					return err
				}
				jamKeluar = sql.NullString{String: jam, Valid: true}
			}
		}
		if jamMasuk.Valid && jamKeluar.Valid && jamKeluar.String < jamMasuk.String {
			return core.Validasi("jamKeluar tidak boleh sebelum jamMasuk")
		}
		if req.Catatan != nil {
			catatan = strings.TrimSpace(*req.Catatan)
		}
		var bentrok bool
		if err := tx.QueryRowContext(ctx, `
			SELECT EXISTS(SELECT 1 FROM absensi
			              WHERE pegawai_id = $1 AND tanggal = $2 AND id <> $3)`,
			pegawaiID, tanggal.Format("2006-01-02"), id).Scan(&bentrok); err != nil {
			return err
		}
		if bentrok {
			return core.Validasi("pegawai ini sudah punya absensi pada tanggal tersebut")
		}
		var jamMasukArg, jamKeluarArg any
		if jamMasuk.Valid {
			jamMasukArg = jamMasuk.String
		}
		if jamKeluar.Valid {
			jamKeluarArg = jamKeluar.String
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE absensi SET tanggal = $2, jam_masuk = $3::time,
				jam_keluar = $4::time, catatan = $5
			WHERE id = $1`, id, tanggal.Format("2006-01-02"), jamMasukArg, jamKeluarArg, catatan); err != nil {
			return err
		}
		hasil = map[string]any{
			"idAbsensi": id, "idPegawai": pegawaiID, "namaPegawai": namaPegawai,
			"tanggal": tanggal.Format("2006-01-02"),
			"status":  statusTurunan(jamMasuk, jamKeluar),
			"catatan": catatan, "pesan": "absensi diperbarui",
		}
		if jamMasuk.Valid {
			hasil["jamMasuk"] = jamMasuk.String
		} else {
			hasil["jamMasuk"] = nil
		}
		if jamKeluar.Valid {
			hasil["jamKeluar"] = jamKeluar.String
		} else {
			hasil["jamKeluar"] = nil
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, hasil)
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
	cabangID, err := cabangFilter(app, c)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	akhir := awal.AddDate(0, 1, 0)
	ctx := c.Request().Context()

	persen := app.PengaturanAngka(ctx, "komisi.persen")

	rows, err := app.DB.QueryContext(ctx, `
		SELECT pg.id, pg.nama, pg.cabang_id, COALESCE(cb.nama_cabang, ''),
			(SELECT COUNT(*) FROM absensi ab
			 WHERE ab.pegawai_id = pg.id AND ab.tanggal >= $4::date AND ab.tanggal < $5::date
			   AND ab.jam_masuk IS NOT NULL),
			(SELECT COUNT(*) FROM transaksi t
			 WHERE t.pegawai_id = pg.id AND t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
			   AND t.status_transaksi <> 'DIBATALKAN'
			   AND ($3 = 0 OR t.cabang_id = $3)),
			COALESCE((SELECT SUM(t.total_harga) FROM transaksi t
			 WHERE t.pegawai_id = pg.id AND t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
			   AND t.status_transaksi <> 'DIBATALKAN'
			   AND ($3 = 0 OR t.cabang_id = $3)), 0)
		FROM pegawai pg LEFT JOIN cabang cb ON cb.id = pg.cabang_id
		WHERE pg.status_aktif AND ($3 = 0 OR pg.cabang_id = $3)
		ORDER BY pg.nama`, awal, akhir, cabangID,
		awal.Format("2006-01-02"), akhir.Format("2006-01-02"))
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	type baris struct {
		id, hariHadir, jumlahTransaksi, totalTransaksi int64
		nama, namaCabang                               string
		cabangID                                       sql.NullInt64
	}
	var daftar []baris
	for rows.Next() {
		var b baris
		if err := rows.Scan(&b.id, &b.nama, &b.cabangID, &b.namaCabang,
			&b.hariHadir, &b.jumlahTransaksi, &b.totalTransaksi); err != nil {
			return core.TulisGalat(c, err)
		}
		daftar = append(daftar, b)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	hasil := []map[string]any{}
	var totalKomisi, totalTransaksi, jumlahTransaksi, hariHadir int64
	for _, b := range daftar {
		komisiPegawai := int64(float64(b.totalTransaksi) * persen / 100)
		if _, err := app.DB.ExecContext(ctx, `
			INSERT INTO komisi_pegawai (pegawai_id, jenis_aturan, nilai_aturan, periode, total_komisi)
			VALUES ($1, 'PERSEN_TRANSAKSI', $2, $3, $4)
			ON CONFLICT (pegawai_id, periode, jenis_aturan) DO UPDATE
			SET nilai_aturan = EXCLUDED.nilai_aturan, total_komisi = EXCLUDED.total_komisi`,
			b.id, int64(persen), periode, komisiPegawai); err != nil {
			return core.TulisGalat(c, err)
		}
		totalKomisi += komisiPegawai
		totalTransaksi += b.totalTransaksi
		jumlahTransaksi += b.jumlahTransaksi
		hariHadir += b.hariHadir
		item := map[string]any{
			"idPegawai": b.id, "namaPegawai": b.nama, "periode": periode,
			"namaCabang": b.namaCabang, "hariHadir": b.hariHadir,
			"jumlahTransaksi": b.jumlahTransaksi,
			"totalTransaksi":  b.totalTransaksi, "komisiPersen": persen,
			"totalKomisi": komisiPegawai,
		}
		if b.cabangID.Valid {
			item["cabangId"] = b.cabangID.Int64
		} else {
			item["cabangId"] = nil
		}
		hasil = append(hasil, item)
	}
	respons := map[string]any{
		"periode": periode, "data": hasil, "totalKomisi": totalKomisi,
		"ringkasan": map[string]any{
			"totalPegawai": int64(len(hasil)), "hariHadir": hariHadir,
			"jumlahTransaksi": jumlahTransaksi, "totalTransaksi": totalTransaksi,
			"komisiPersen": persen, "totalKomisi": totalKomisi,
		},
	}
	if cabangID != 0 {
		respons["cabangId"] = cabangID
	}
	return c.JSON(http.StatusOK, respons)
}

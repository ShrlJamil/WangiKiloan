package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	configloader "wangikiloan/backend/config-loader"

	"github.com/labstack/echo/v4"
)

// DaftarkanAuth memasang endpoint login, logout, profil, dan akun pegawai
// (fitur wajib Login Pegawai, FR-USR-01 sampai FR-USR-03).
func (a *App) DaftarkanAuth(e *echo.Echo) {
	e.POST("/api/auth/login", a.login)
	masuk := e.Group("", a.WajibMasuk)
	masuk.POST("/api/auth/logout", a.logout)
	masuk.GET("/api/auth/me", a.profilSaya)
	masuk.GET("/api/users", a.daftarPegawai, a.WajibPengelola, a.WajibMenu("pegawai", "baca"))
	masuk.POST("/api/users", a.buatPegawai, a.WajibPengelola, a.WajibMenu("pegawai", "buat"))
	masuk.PATCH("/api/users/:id", a.ubahPegawai, a.WajibPengelola, a.WajibMenu("pegawai", "ubah"))
}

func daftarPeranJSON(p Pegawai) []string {
	if p.Peran == nil {
		return []string{}
	}
	return p.Peran
}
func pegawaiJSON(p Pegawai) map[string]any {
	var cabangID any
	if p.CabangID.Valid {
		cabangID = p.CabangID.Int64
	}
	return map[string]any{
		"idPegawai":    p.ID,
		"cabangId":     cabangID,
		"username":     p.Username,
		"nama":         p.Nama,
		"nomorTelepon": p.Telepon,
		"jabatan":      p.Jabatan,
		"peran":        p.PeranUtama(),
		"daftarPeran":  daftarPeranJSON(p),
		"statusAktif":  p.Aktif,
	}
}

type permintaanLogin struct {
	Username  string `json:"username"`
	KataSandi string `json:"kataSandi"`
	Password  string `json:"password"`
	Perangkat string `json:"perangkat"`
}

func (a *App) login(c echo.Context) error {
	var req permintaanLogin
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	kataSandi := req.KataSandi
	if kataSandi == "" {
		kataSandi = req.Password
	}
	if strings.TrimSpace(req.Username) == "" || kataSandi == "" {
		return TulisGalat(c, Validasi("nama pengguna dan kata sandi wajib diisi"))
	}
	var p Pegawai
	var hash string
	var daftarPeran string
	err := a.DB.QueryRowContext(c.Request().Context(), `
		SELECT pg.id, pg.cabang_id, pg.username, pg.nama, pg.nomor_telepon, pg.jabatan,
		       pg.status_aktif, pg.kata_sandi_hash,
		       COALESCE((SELECT string_agg(pp.peran_kode, ',' ORDER BY pr.urutan)
		                 FROM peran_pegawai pp JOIN peran pr ON pr.kode=pp.peran_kode
		                 WHERE pp.pegawai_id=pg.id), '')
		FROM pegawai pg WHERE pg.username = $1`, strings.TrimSpace(req.Username)).
		Scan(&p.ID, &p.CabangID, &p.Username, &p.Nama, &p.Telepon, &p.Jabatan,
			&p.Aktif, &hash, &daftarPeran)
	if daftarPeran != "" {
		p.Peran = strings.Split(daftarPeran, ",")
	}
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !VerifikasiKataSandi(kataSandi, hash)) {
		return c.JSON(http.StatusUnauthorized, map[string]string{"pesan": "nama pengguna atau kata sandi salah"})
	}
	if err != nil {
		return TulisGalat(c, err)
	}
	if !p.Aktif {
		return c.JSON(http.StatusUnauthorized, map[string]string{"pesan": "akun pegawai tidak aktif"})
	}
	token, err := TokenAcak(32)
	if err != nil {
		return TulisGalat(c, err)
	}
	kedaluwarsa := time.Now().Add(MasaSesi)
	if _, err := a.DB.ExecContext(c.Request().Context(), `
		INSERT INTO sesi_pegawai (pegawai_id, token_hash, kedaluwarsa_pada, nama_perangkat, alamat_ip)
		VALUES ($1, $2, $3, $4, $5)`, p.ID, HashToken(token), kedaluwarsa, req.Perangkat, c.RealIP()); err != nil {
		return TulisGalat(c, err)
	}
	// Audit dan pembersihan sesi tidak menahan respons login.
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		a.Audit(ctx, p.ID, "LOGIN", "pegawai", fmt.Sprint(p.ID), nil, p.Username)
		_, _ = a.DB.ExecContext(ctx,
			`DELETE FROM sesi_pegawai WHERE pegawai_id = $1 AND kedaluwarsa_pada <= now()`, p.ID)
	}()
	return c.JSON(http.StatusOK, map[string]any{
		"token":           token,
		"kedaluwarsaPada": WaktuJSON(kedaluwarsa),
		"pegawai":         pegawaiJSON(p),
		"tujuan":          a.tujuanSetelahLogin(c.Request().Context(), p),
	})
}

func (a *App) logout(c echo.Context) error {
	header := c.Request().Header.Get("Authorization")
	token := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
	if _, err := a.DB.ExecContext(c.Request().Context(),
		`DELETE FROM sesi_pegawai WHERE token_hash = $1`, HashToken(token)); err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]string{"pesan": "berhasil keluar"})
}

func (a *App) profilSaya(c echo.Context) error {
	return c.JSON(http.StatusOK, pegawaiJSON(PegawaiMasuk(c)))
}

// daftarPegawai menyaring menurut q (nama, username, telepon, jabatan),
// peran, cabangId, dan statusAktif. Ringkasan kartu dihitung dari seluruh
// pegawai pada cakupan cabang yang sama, tidak ikut menyempit oleh q.
func (a *App) daftarPegawai(c echo.Context) error {
	ctx := c.Request().Context()
	q := strings.TrimSpace(c.QueryParam("q"))
	peran := strings.ToUpper(strings.TrimSpace(c.QueryParam("peran")))
	if peran != "" && !peranValid(peran) {
		return TulisGalat(c, Validasi("peran harus PEMILIK, ADMIN_CABANG, atau KASIR"))
	}
	var cabangID int64
	if s := c.QueryParam("cabangId"); s != "" {
		id, err := strconv.ParseInt(s, 10, 64)
		if err != nil || id <= 0 {
			return TulisGalat(c, Validasi("cabangId tidak valid"))
		}
		cabangID = id
	}
	var statusAktif any
	if s := c.QueryParam("statusAktif"); s != "" {
		b, err := strconv.ParseBool(s)
		if err != nil {
			return TulisGalat(c, Validasi("statusAktif harus true atau false"))
		}
		statusAktif = b
	}
	rows, err := a.DB.QueryContext(ctx, `
		SELECT pg.id, pg.cabang_id, pg.username, pg.nama, pg.nomor_telepon,
		       pg.jabatan, pg.status_aktif, COALESCE(cb.nama_cabang, ''),
		       COALESCE((SELECT string_agg(pp.peran_kode, ',' ORDER BY pr.urutan)
		                 FROM peran_pegawai pp JOIN peran pr ON pr.kode=pp.peran_kode
		                 WHERE pp.pegawai_id=pg.id), '')
		FROM pegawai pg LEFT JOIN cabang cb ON cb.id = pg.cabang_id
		WHERE ($1='' OR pg.nama ILIKE '%'||$1||'%' OR pg.username ILIKE '%'||$1||'%'
		       OR pg.nomor_telepon ILIKE '%'||$1||'%' OR pg.jabatan ILIKE '%'||$1||'%')
		  AND ($2='' OR EXISTS (SELECT 1 FROM peran_pegawai pp
			WHERE pp.pegawai_id=pg.id AND pp.peran_kode=$2))
		  AND ($3=0 OR pg.cabang_id=$3)
		  AND ($4::boolean IS NULL OR pg.status_aktif=$4)
		ORDER BY pg.nama`, q, peran, cabangID, statusAktif)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var p Pegawai
		var namaCabang, daftarPeran string
		if err := rows.Scan(&p.ID, &p.CabangID, &p.Username, &p.Nama, &p.Telepon,
			&p.Jabatan, &p.Aktif, &namaCabang, &daftarPeran); err != nil {
			return TulisGalat(c, err)
		}
		if daftarPeran != "" {
			p.Peran = strings.Split(daftarPeran, ",")
		}
		item := pegawaiJSON(p)
		item["namaCabang"] = namaCabang
		daftar = append(daftar, item)
	}
	if err := rows.Err(); err != nil {
		return TulisGalat(c, err)
	}
	var total, aktif, pemilik, admin, kasir, tanpaPeran int64
	_ = a.DB.QueryRowContext(ctx, `
		SELECT COUNT(*),
		  COUNT(*) FILTER (WHERE pg.status_aktif),
		  COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM peran_pegawai pp
			WHERE pp.pegawai_id=pg.id AND pp.peran_kode='PEMILIK')),
		  COUNT(*) FILTER (WHERE pg.status_aktif AND EXISTS (SELECT 1 FROM peran_pegawai pp
			WHERE pp.pegawai_id=pg.id AND pp.peran_kode='ADMIN_CABANG')),
		  COUNT(*) FILTER (WHERE pg.status_aktif AND EXISTS (SELECT 1 FROM peran_pegawai pp
			WHERE pp.pegawai_id=pg.id AND pp.peran_kode='KASIR')),
		  COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM peran_pegawai pp
			WHERE pp.pegawai_id=pg.id))
		FROM pegawai pg WHERE ($1=0 OR pg.cabang_id=$1)`, cabangID).
		Scan(&total, &aktif, &pemilik, &admin, &kasir, &tanpaPeran)
	return c.JSON(http.StatusOK, map[string]any{
		"data": daftar, "totalTersaring": len(daftar),
		"ringkasan": map[string]any{
			"totalPegawai": total, "pegawaiAktif": aktif,
			"pegawaiNonaktif": total - aktif, "pemilik": pemilik,
			"adminCabang": admin, "kasir": kasir, "tanpaPeran": tanpaPeran,
		},
	})
}

// peranPegawai mengambil daftar peran satu pegawai.
func (a *App) peranPegawai(ctx context.Context, id int64) ([]string, error) {
	var daftar string
	err := a.DB.QueryRowContext(ctx, `
		SELECT COALESCE((SELECT string_agg(pp.peran_kode, ',' ORDER BY pr.urutan)
			FROM peran_pegawai pp JOIN peran pr ON pr.kode=pp.peran_kode
			WHERE pp.pegawai_id=$1), '')`, id).Scan(&daftar)
	if err != nil || daftar == "" {
		return []string{}, err
	}
	return strings.Split(daftar, ","), nil
}

func punyaPeranDaftar(daftar []string, kode string) bool {
	for _, r := range daftar {
		if r == kode {
			return true
		}
	}
	return false
}

// jumlahPemilikAktif menghitung pemilik aktif selain pegawai tertentu.
func (a *App) jumlahPemilikAktif(ctx context.Context, selainID int64) int64 {
	var n int64
	_ = a.DB.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM pegawai pg
		JOIN peran_pegawai pp ON pp.pegawai_id=pg.id AND pp.peran_kode='PEMILIK'
		WHERE pg.status_aktif AND pg.id<>$1`, selainID).Scan(&n)
	return n
}

type permintaanPegawai struct {
	Username     *string  `json:"username"`
	Nama         *string  `json:"nama"`
	NomorTelepon *string  `json:"nomorTelepon"`
	Jabatan      *string  `json:"jabatan"`
	Peran        *string  `json:"peran"`
	DaftarPeran  []string `json:"daftarPeran"`
	CabangID     *int64   `json:"cabangId"`
	StatusAktif  *bool    `json:"statusAktif"`
	KataSandi    *string  `json:"kataSandi"`
}

func peranValid(peran string) bool {
	return peran == "PEMILIK" || peran == "ADMIN_CABANG" || peran == "KASIR"
}
func daftarPeranPermintaan(req permintaanPegawai, bawaan string) ([]string, error) {
	daftar := req.DaftarPeran
	if len(daftar) == 0 && req.Peran != nil {
		daftar = []string{*req.Peran}
	}
	if len(daftar) == 0 && bawaan != "" {
		daftar = []string{bawaan}
	}
	for _, r := range daftar {
		if !peranValid(r) {
			return nil, Validasi("peran harus PEMILIK, ADMIN_CABANG, atau KASIR; kurir tidak bisa masuk sebagai pengguna")
		}
	}
	return daftar, nil
}

func (a *App) buatPegawai(c echo.Context) error {
	var req permintaanPegawai
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	if req.Username == nil || strings.TrimSpace(*req.Username) == "" ||
		req.Nama == nil || strings.TrimSpace(*req.Nama) == "" ||
		req.KataSandi == nil || len(*req.KataSandi) < 6 {
		return TulisGalat(c, Validasi("username, nama, dan kata sandi minimal 6 karakter wajib diisi"))
	}
	daftarPeran, err := daftarPeranPermintaan(req, "KASIR")
	if err != nil {
		return TulisGalat(c, err)
	}
	if punyaPeranDaftar(daftarPeran, "PEMILIK") &&
		a.Config.Aktif(configloader.FiturHakAkses) && !PegawaiMasuk(c).PunyaPeran("PEMILIK") {
		return c.JSON(http.StatusForbidden, map[string]string{
			"pesan": "hanya pemilik yang dapat membuat pegawai berperan PEMILIK"})
	}
	hash, err := HashKataSandi(*req.KataSandi)
	if err != nil {
		return TulisGalat(c, err)
	}
	var cabangID any
	if req.CabangID != nil {
		cabangID = *req.CabangID
	}
	telepon, jabatan := "", ""
	if req.NomorTelepon != nil {
		telepon = *req.NomorTelepon
	}
	if req.Jabatan != nil {
		jabatan = *req.Jabatan
	}
	var id int64
	err = a.DB.QueryRowContext(c.Request().Context(), `
		INSERT INTO pegawai (cabang_id, username, nama, nomor_telepon, jabatan, kata_sandi_hash)
		VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
		cabangID, strings.TrimSpace(*req.Username), strings.TrimSpace(*req.Nama),
		telepon, jabatan, hash).Scan(&id)
	if err == nil {
		for _, r := range daftarPeran {
			_, err = a.DB.ExecContext(c.Request().Context(),
				`INSERT INTO peran_pegawai(pegawai_id,peran_kode) VALUES($1,$2) ON CONFLICT DO NOTHING`, id, r)
			if err != nil {
				break
			}
		}
	}
	if err != nil {
		if strings.Contains(err.Error(), "pegawai_username_key") {
			return TulisGalat(c, Validasi("nama pengguna sudah dipakai pegawai lain"))
		}
		return TulisGalat(c, err)
	}
	a.Audit(c.Request().Context(), PegawaiMasuk(c).ID, "BUAT", "pegawai", fmt.Sprint(id), nil, daftarPeran)
	utama := ""
	if len(daftarPeran) > 0 {
		utama = daftarPeran[0]
	}
	return c.JSON(http.StatusCreated, map[string]any{"idPegawai": id, "username": *req.Username, "peran": utama, "daftarPeran": daftarPeran})
}

func (a *App) ubahPegawai(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req permintaanPegawai
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	daftarPeran, err := daftarPeranPermintaan(req, "")
	if err != nil {
		return TulisGalat(c, err)
	}
	if req.StatusAktif != nil && !*req.StatusAktif && id == PegawaiMasuk(c).ID {
		return TulisGalat(c, Validasi("tidak dapat menonaktifkan akun sendiri"))
	}
	// Perlindungan pemilik: baris pemilik hanya diubah pemilik lain atau
	// dirinya, peran PEMILIK tidak dicabut sembarangan, dan sistem tidak
	// boleh kehilangan pemilik aktif terakhirnya.
	ctx := c.Request().Context()
	peranTarget, err := a.peranPegawai(ctx, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	targetPemilik := punyaPeranDaftar(peranTarget, "PEMILIK")
	aktor := PegawaiMasuk(c)
	if a.Config.Aktif(configloader.FiturHakAkses) {
		if targetPemilik && id != aktor.ID && !aktor.PunyaPeran("PEMILIK") {
			return c.JSON(http.StatusForbidden, map[string]string{
				"pesan": "data pemilik hanya dapat diubah oleh pemilik"})
		}
		if punyaPeranDaftar(daftarPeran, "PEMILIK") && !aktor.PunyaPeran("PEMILIK") {
			return c.JSON(http.StatusForbidden, map[string]string{
				"pesan": "hanya pemilik yang dapat memberi peran PEMILIK"})
		}
	}
	if targetPemilik {
		kehilanganPeran := len(daftarPeran) > 0 && !punyaPeranDaftar(daftarPeran, "PEMILIK")
		dinonaktifkan := req.StatusAktif != nil && !*req.StatusAktif
		if kehilanganPeran && a.jumlahPemilikAktif(ctx, id) == 0 {
			return TulisGalat(c, Validasi(
				"peran PEMILIK tidak dapat dicabut dari pemilik aktif terakhir"))
		}
		if dinonaktifkan && a.jumlahPemilikAktif(ctx, id) == 0 {
			return TulisGalat(c, Validasi(
				"pemilik aktif terakhir tidak dapat dinonaktifkan"))
		}
	}
	var hash any
	if req.KataSandi != nil {
		if len(*req.KataSandi) < 6 {
			return TulisGalat(c, Validasi("kata sandi minimal 6 karakter"))
		}
		h, err := HashKataSandi(*req.KataSandi)
		if err != nil {
			return TulisGalat(c, err)
		}
		hash = h
	}
	var cabangID any
	if req.CabangID != nil {
		cabangID = *req.CabangID
	}
	hasil, err := a.DB.ExecContext(c.Request().Context(), `
		UPDATE pegawai SET
			nama = COALESCE($2, nama),
			nomor_telepon = COALESCE($3, nomor_telepon),
			jabatan = COALESCE($4, jabatan),
			cabang_id = COALESCE($5, cabang_id),
			status_aktif = COALESCE($6, status_aktif),
			kata_sandi_hash = COALESCE($7, kata_sandi_hash)
		WHERE id = $1`,
		id, req.Nama, req.NomorTelepon, req.Jabatan, cabangID, req.StatusAktif, hash)
	if err != nil {
		return TulisGalat(c, err)
	}
	if n, _ := hasil.RowsAffected(); n == 0 {
		return TulisGalat(c, TidakDitemukan("pegawai"))
	}
	if len(daftarPeran) > 0 {
		_, _ = a.DB.ExecContext(c.Request().Context(), `DELETE FROM peran_pegawai WHERE pegawai_id=$1`, id)
		for _, r := range daftarPeran {
			_, _ = a.DB.ExecContext(c.Request().Context(),
				`INSERT INTO peran_pegawai(pegawai_id,peran_kode) VALUES($1,$2) ON CONFLICT DO NOTHING`, id, r)
		}
	}
	a.Audit(c.Request().Context(), PegawaiMasuk(c).ID, "UBAH", "pegawai", fmt.Sprint(id), nil, daftarPeran)
	if req.StatusAktif != nil && !*req.StatusAktif {
		_, _ = a.DB.ExecContext(c.Request().Context(),
			`DELETE FROM sesi_pegawai WHERE pegawai_id = $1`, id)
	}
	return c.JSON(http.StatusOK, map[string]any{"idPegawai": id, "pesan": "data pegawai diperbarui"})
}

// tujuanSetelahLogin memilih halaman pertama yang boleh dibaca pegawai,
// supaya frontend tidak perlu mengambil menu sekali lagi sesudah login.
func (a *App) tujuanSetelahLogin(ctx context.Context, p Pegawai) string {
	rows, err := a.DB.QueryContext(ctx, `
		SELECT m.path, COALESCE(m.kode_fitur,''),
		       COALESCE(bool_or(pm.bisa_baca),false)
		FROM menu m LEFT JOIN peran_menu pm ON pm.menu_kode=m.kode
		  AND pm.peran_kode IN (SELECT peran_kode FROM peran_pegawai WHERE pegawai_id=$1)
		WHERE m.aktif AND m.path <> '' GROUP BY m.kode, m.path, m.kode_fitur, m.urutan
		ORDER BY m.urutan`, p.ID)
	if err != nil {
		return "/transaksi"
	}
	defer rows.Close()
	pemilik := p.PunyaPeran("PEMILIK")
	cekPeran := a.Config.Aktif(configloader.FiturHakAkses)
	for rows.Next() {
		var path, fitur string
		var bisaBaca bool
		if rows.Scan(&path, &fitur, &bisaBaca) != nil {
			continue
		}
		if !a.FeatureEnabled(fitur) {
			continue
		}
		if pemilik || !cekPeran || bisaBaca {
			return path
		}
	}
	return "/transaksi"
}

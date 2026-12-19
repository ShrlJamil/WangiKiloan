package core

import (
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

// DaftarkanMaster memasang endpoint pelanggan dan layanan (fitur wajib
// Pengelolaan Data Pelanggan dan Pengelolaan Layanan dan Tarif).
func (a *App) DaftarkanMaster(e *echo.Echo) {
	masuk := e.Group("", a.WajibMasuk)
	masuk.GET("/api/customers", a.daftarPelanggan)
	masuk.POST("/api/customers", a.buatPelanggan)
	masuk.PATCH("/api/customers/:id", a.ubahPelanggan)
	masuk.GET("/api/customers/:id/transactions", a.riwayatPelanggan)
	masuk.GET("/api/services", a.daftarLayanan)
	masuk.POST("/api/services", a.buatLayanan, a.WajibPengelola)
	masuk.PATCH("/api/services/:id", a.ubahLayanan, a.WajibPengelola)
}

// --- Pelanggan (FR-CUS-01 sampai FR-CUS-03) ---

type pelanggan struct {
	ID            int64
	Nama          string
	NomorTelepon  string
	Alamat        string
	Catatan       string
	TanggalDaftar time.Time
}

func (p pelanggan) json() map[string]any {
	return map[string]any{
		"idPelanggan":   p.ID,
		"nama":          p.Nama,
		"nomorTelepon":  p.NomorTelepon,
		"alamat":        p.Alamat,
		"catatan":       p.Catatan,
		"tanggalDaftar": p.TanggalDaftar.In(WIB).Format("2006-01-02"),
	}
}

func (a *App) daftarPelanggan(c echo.Context) error {
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	rows, err := a.DB.QueryContext(c.Request().Context(), `
		SELECT id, nama, nomor_telepon, alamat, catatan, tanggal_daftar
		FROM pelanggan
		WHERE nama ILIKE $1 OR nomor_telepon ILIKE $1
		ORDER BY nama LIMIT 200`, q)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var p pelanggan
		if err := rows.Scan(&p.ID, &p.Nama, &p.NomorTelepon, &p.Alamat, &p.Catatan, &p.TanggalDaftar); err != nil {
			return TulisGalat(c, err)
		}
		daftar = append(daftar, p.json())
	}
	return c.JSON(http.StatusOK, map[string]any{"data": daftar})
}

type permintaanPelanggan struct {
	Nama         *string `json:"nama"`
	NomorTelepon *string `json:"nomorTelepon"`
	Alamat       *string `json:"alamat"`
	Catatan      *string `json:"catatan"`
}

func (a *App) buatPelanggan(c echo.Context) error {
	var req permintaanPelanggan
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	if req.Nama == nil || strings.TrimSpace(*req.Nama) == "" ||
		req.NomorTelepon == nil || strings.TrimSpace(*req.NomorTelepon) == "" {
		return TulisGalat(c, Validasi("nama dan nomor telepon pelanggan wajib diisi"))
	}
	alamat, catatan := "", ""
	if req.Alamat != nil {
		alamat = *req.Alamat
	}
	if req.Catatan != nil {
		catatan = *req.Catatan
	}
	var p pelanggan
	err := a.DB.QueryRowContext(c.Request().Context(), `
		INSERT INTO pelanggan (nama, nomor_telepon, alamat, catatan)
		VALUES ($1, $2, $3, $4)
		RETURNING id, nama, nomor_telepon, alamat, catatan, tanggal_daftar`,
		strings.TrimSpace(*req.Nama), strings.TrimSpace(*req.NomorTelepon), alamat, catatan).
		Scan(&p.ID, &p.Nama, &p.NomorTelepon, &p.Alamat, &p.Catatan, &p.TanggalDaftar)
	if err != nil {
		if strings.Contains(err.Error(), "pelanggan_nama_nomor_telepon_key") {
			return TulisGalat(c, Validasi("pelanggan dengan nama dan nomor telepon tersebut sudah terdaftar"))
		}
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, p.json())
}

func (a *App) ubahPelanggan(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req permintaanPelanggan
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	var p pelanggan
	err = a.DB.QueryRowContext(c.Request().Context(), `
		UPDATE pelanggan SET
			nama = COALESCE($2, nama),
			nomor_telepon = COALESCE($3, nomor_telepon),
			alamat = COALESCE($4, alamat),
			catatan = COALESCE($5, catatan)
		WHERE id = $1
		RETURNING id, nama, nomor_telepon, alamat, catatan, tanggal_daftar`,
		id, req.Nama, req.NomorTelepon, req.Alamat, req.Catatan).
		Scan(&p.ID, &p.Nama, &p.NomorTelepon, &p.Alamat, &p.Catatan, &p.TanggalDaftar)
	if err != nil {
		if strings.Contains(err.Error(), "pelanggan_nama_nomor_telepon_key") {
			return TulisGalat(c, Validasi("pelanggan dengan nama dan nomor telepon tersebut sudah terdaftar"))
		}
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, p.json())
}

func (a *App) riwayatPelanggan(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var ada bool
	if err := a.DB.QueryRowContext(c.Request().Context(),
		`SELECT EXISTS(SELECT 1 FROM pelanggan WHERE id = $1)`, id).Scan(&ada); err != nil {
		return TulisGalat(c, err)
	}
	if !ada {
		return TulisGalat(c, TidakDitemukan("pelanggan"))
	}
	daftar, err := a.daftarTransaksiQuery(c, "t.pelanggan_id = $1", id)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{"data": daftar})
}

// --- Layanan (FR-SVC-01 sampai FR-SVC-03) ---

type layanan struct {
	ID           int64
	Kode         string
	Nama         string
	Jenis        string
	TarifPerKg   int64
	TarifPerItem int64
	DurasiJam    int
	Aktif        bool
}

func (l layanan) json() map[string]any {
	tarif := l.TarifPerKg
	if l.Jenis == "SATUAN" {
		tarif = l.TarifPerItem
	}
	return map[string]any{
		"idLayanan":    l.ID,
		"kodeLayanan":  l.Kode,
		"namaLayanan":  l.Nama,
		"jenisLayanan": l.Jenis,
		"tarifPerKg":   l.TarifPerKg,
		"tarifPerItem": l.TarifPerItem,
		"tarif":        tarif,
		"durasiJam":    l.DurasiJam,
		"statusAktif":  l.Aktif,
	}
}

func (a *App) daftarLayanan(c echo.Context) error {
	hanyaAktif := c.QueryParam("aktif") == "true"
	rows, err := a.DB.QueryContext(c.Request().Context(), `
		SELECT id, kode_layanan, nama_layanan, jenis_layanan, tarif_per_kg,
		       tarif_per_item, durasi_jam, status_aktif
		FROM layanan
		WHERE (NOT $1 OR status_aktif)
		ORDER BY jenis_layanan, nama_layanan`, hanyaAktif)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var l layanan
		if err := rows.Scan(&l.ID, &l.Kode, &l.Nama, &l.Jenis, &l.TarifPerKg,
			&l.TarifPerItem, &l.DurasiJam, &l.Aktif); err != nil {
			return TulisGalat(c, err)
		}
		daftar = append(daftar, l.json())
	}
	return c.JSON(http.StatusOK, map[string]any{"data": daftar})
}

type permintaanLayanan struct {
	KodeLayanan  *string `json:"kodeLayanan"`
	NamaLayanan  *string `json:"namaLayanan"`
	JenisLayanan *string `json:"jenisLayanan"`
	TarifPerKg   *int64  `json:"tarifPerKg"`
	TarifPerItem *int64  `json:"tarifPerItem"`
	Tarif        *int64  `json:"tarif"`
	DurasiJam    *int    `json:"durasiJam"`
	StatusAktif  *bool   `json:"statusAktif"`
}

func kodeDariNama(nama string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(nama) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		} else if b.Len() > 0 {
			b.WriteByte('-')
		}
	}
	return strings.Trim(b.String(), "-")
}

func (a *App) buatLayanan(c echo.Context) error {
	var req permintaanLayanan
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	if req.NamaLayanan == nil || strings.TrimSpace(*req.NamaLayanan) == "" ||
		req.JenisLayanan == nil || (*req.JenisLayanan != "KILOAN" && *req.JenisLayanan != "SATUAN") ||
		req.DurasiJam == nil || *req.DurasiJam <= 0 {
		return TulisGalat(c, Validasi("namaLayanan, jenisLayanan (KILOAN/SATUAN), dan durasiJam positif wajib diisi"))
	}
	tarifPerKg, tarifPerItem := int64(0), int64(0)
	if req.TarifPerKg != nil {
		tarifPerKg = *req.TarifPerKg
	}
	if req.TarifPerItem != nil {
		tarifPerItem = *req.TarifPerItem
	}
	if req.Tarif != nil {
		if *req.JenisLayanan == "KILOAN" {
			tarifPerKg = *req.Tarif
		} else {
			tarifPerItem = *req.Tarif
		}
	}
	if (*req.JenisLayanan == "KILOAN" && tarifPerKg <= 0) ||
		(*req.JenisLayanan == "SATUAN" && tarifPerItem <= 0) {
		return TulisGalat(c, Validasi("tarif layanan harus lebih dari 0"))
	}
	kode := kodeDariNama(*req.NamaLayanan)
	if req.KodeLayanan != nil && strings.TrimSpace(*req.KodeLayanan) != "" {
		kode = strings.ToUpper(strings.TrimSpace(*req.KodeLayanan))
	}
	var l layanan
	err := a.DB.QueryRowContext(c.Request().Context(), `
		INSERT INTO layanan (kode_layanan, nama_layanan, jenis_layanan, tarif_per_kg, tarif_per_item, durasi_jam)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, kode_layanan, nama_layanan, jenis_layanan, tarif_per_kg, tarif_per_item, durasi_jam, status_aktif`,
		kode, strings.TrimSpace(*req.NamaLayanan), *req.JenisLayanan, tarifPerKg, tarifPerItem, *req.DurasiJam).
		Scan(&l.ID, &l.Kode, &l.Nama, &l.Jenis, &l.TarifPerKg, &l.TarifPerItem, &l.DurasiJam, &l.Aktif)
	if err != nil {
		if strings.Contains(err.Error(), "layanan_kode_layanan_key") {
			return TulisGalat(c, Validasi("kode layanan sudah dipakai"))
		}
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, l.json())
}

func (a *App) ubahLayanan(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req permintaanLayanan
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	// Tarif generik diarahkan ke kolom sesuai jenis layanan tersimpan.
	if req.Tarif != nil {
		var jenis string
		if err := a.DB.QueryRowContext(c.Request().Context(),
			`SELECT jenis_layanan FROM layanan WHERE id = $1`, id).Scan(&jenis); err != nil {
			return TulisGalat(c, err)
		}
		if jenis == "KILOAN" {
			req.TarifPerKg = req.Tarif
		} else {
			req.TarifPerItem = req.Tarif
		}
	}
	var l layanan
	err = a.DB.QueryRowContext(c.Request().Context(), `
		UPDATE layanan SET
			nama_layanan = COALESCE($2, nama_layanan),
			tarif_per_kg = COALESCE($3, tarif_per_kg),
			tarif_per_item = COALESCE($4, tarif_per_item),
			durasi_jam = COALESCE($5, durasi_jam),
			status_aktif = COALESCE($6, status_aktif)
		WHERE id = $1
		RETURNING id, kode_layanan, nama_layanan, jenis_layanan, tarif_per_kg, tarif_per_item, durasi_jam, status_aktif`,
		id, req.NamaLayanan, req.TarifPerKg, req.TarifPerItem, req.DurasiJam, req.StatusAktif).
		Scan(&l.ID, &l.Kode, &l.Nama, &l.Jenis, &l.TarifPerKg, &l.TarifPerItem, &l.DurasiJam, &l.Aktif)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, l.json())
}

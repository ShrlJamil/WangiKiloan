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
	// Daftar pelanggan dan layanan juga dipakai pemilih di halaman
	// Transaksi, jadi izin baca menu transaksi ikut diterima. Pelanggan
	// baru boleh dibuat dari halaman Pelanggan maupun Transaksi.
	masuk.GET("/api/customers", a.daftarPelanggan,
		a.WajibMenuAny("baca", "pelanggan", "transaksi"))
	masuk.POST("/api/customers", a.buatPelanggan,
		a.WajibMenuAny("buat", "pelanggan", "transaksi"))
	masuk.PATCH("/api/customers/:id", a.ubahPelanggan, a.WajibMenu("pelanggan", "ubah"))
	masuk.GET("/api/customers/:id/transactions", a.riwayatPelanggan,
		a.WajibMenuAny("baca", "pelanggan", "transaksi"))
	masuk.GET("/api/services", a.daftarLayanan,
		a.WajibMenuAny("baca", "layanan", "transaksi"))
	masuk.POST("/api/services", a.buatLayanan, a.WajibPengelola, a.WajibMenu("layanan", "buat"))
	masuk.PATCH("/api/services/:id", a.ubahLayanan, a.WajibPengelola, a.WajibMenu("layanan", "ubah"))
}

// --- Pelanggan (FR-CUS-01 sampai FR-CUS-03) ---

type pelanggan struct {
	ID             int64
	Nama           string
	NomorTelepon   string
	Alamat         string
	Catatan        string
	TanggalDaftar  time.Time
	AlamatUtama    string
	NamaPaketAktif string
	SisaSaldo      int64
	SisaKuotaKg    float64
	SaldoPoin      int64
	JumlahPesanan  int64
}

func (p pelanggan) json() map[string]any {
	return map[string]any{
		"idPelanggan":    p.ID,
		"nama":           p.Nama,
		"nomorTelepon":   p.NomorTelepon,
		"alamat":         p.Alamat,
		"catatan":        p.Catatan,
		"tanggalDaftar":  p.TanggalDaftar.In(WIB).Format("2006-01-02"),
		"alamatUtama":    p.AlamatUtama,
		"namaPaketAktif": p.NamaPaketAktif,
		"sisaSaldo":      p.SisaSaldo,
		"sisaKuotaKg":    p.SisaKuotaKg,
		"saldoPoin":      p.SaldoPoin,
		"jumlahPesanan":  p.JumlahPesanan,
	}
}

// kolomPelanggan memuat kolom dasar pelanggan (alias p) ditambah field
// turunan daftar: alamat utama teks lengkap dari alamat_pelanggan aktif
// (utama lebih dulu, lalu terbaru) beserta rantai wilayahnya, nama paket
// langganan aktif terakhir, sisa saldo dan kuota seluruh saldo aktif,
// saldo poin, dan jumlah pesanan selain yang dibatalkan. Saldo aktif
// adalah saldo yang tanggal berakhirnya belum lewat menurut WIB.
const kolomPelanggan = `
	p.id, p.nama, p.nomor_telepon, p.alamat, p.catatan, p.tanggal_daftar,
	COALESCE(NULLIF(concat_ws(', ',
		NULLIF(ap.jalan, ''),
		CASE WHEN COALESCE(ap.kampung, '') <> '' THEN 'Kampung ' || ap.kampung END,
		CASE WHEN COALESCE(ap.rt, '') <> '' OR COALESCE(ap.rw, '') <> ''
			THEN 'RT ' || ap.rt || '/RW ' || ap.rw END,
		w1.nama, w2.nama, w3.nama, w4.nama,
		NULLIF(ap.kode_pos, ''),
		CASE WHEN COALESCE(ap.patokan, '') <> '' THEN 'Patokan: ' || ap.patokan END
	), ''), p.alamat),
	COALESCE((SELECT pk.nama_paket
		FROM saldo_pelanggan s JOIN paket_langganan pk ON pk.id = s.paket_langganan_id
		WHERE s.pelanggan_id = p.id
		  AND s.tanggal_berakhir >= (now() AT TIME ZONE 'Asia/Jakarta')::date
		ORDER BY s.tanggal_berakhir DESC, s.id DESC LIMIT 1), ''),
	COALESCE((SELECT SUM(sisa_saldo) FROM saldo_pelanggan
		WHERE pelanggan_id = p.id
		  AND tanggal_berakhir >= (now() AT TIME ZONE 'Asia/Jakarta')::date), 0),
	COALESCE((SELECT SUM(sisa_kuota_kg) FROM saldo_pelanggan
		WHERE pelanggan_id = p.id
		  AND tanggal_berakhir >= (now() AT TIME ZONE 'Asia/Jakarta')::date), 0)::float8,
	COALESCE((SELECT SUM(CASE WHEN jenis = 'PEROLEHAN' THEN jumlah_poin ELSE -jumlah_poin END)
		FROM poin_loyalitas WHERE pelanggan_id = p.id), 0),
	(SELECT COUNT(*) FROM transaksi
		WHERE pelanggan_id = p.id AND status_transaksi <> 'DIBATALKAN')`

const dariPelanggan = `
	FROM pelanggan p
	LEFT JOIN LATERAL (
		SELECT * FROM alamat_pelanggan
		WHERE pelanggan_id = p.id AND aktif
		ORDER BY utama DESC, diperbarui_pada DESC, id DESC LIMIT 1
	) ap ON true
	LEFT JOIN wilayah w1 ON w1.kode = ap.desa_kode
	LEFT JOIN wilayah w2 ON w2.kode = w1.kode_induk
	LEFT JOIN wilayah w3 ON w3.kode = w2.kode_induk
	LEFT JOIN wilayah w4 ON w4.kode = w3.kode_induk`

func pindaiPelanggan(scan func(...any) error) (pelanggan, error) {
	var p pelanggan
	err := scan(&p.ID, &p.Nama, &p.NomorTelepon, &p.Alamat, &p.Catatan,
		&p.TanggalDaftar, &p.AlamatUtama, &p.NamaPaketAktif, &p.SisaSaldo,
		&p.SisaKuotaKg, &p.SaldoPoin, &p.JumlahPesanan)
	return p, err
}

// ambilPelanggan membaca satu pelanggan beserta field turunannya, dipakai
// jawaban buat dan ubah supaya tidak menampilkan angka turunan nol palsu.
func (a *App) ambilPelanggan(c echo.Context, id int64) (pelanggan, error) {
	row := a.DB.QueryRowContext(c.Request().Context(),
		`SELECT `+kolomPelanggan+dariPelanggan+` WHERE p.id = $1`, id)
	return pindaiPelanggan(row.Scan)
}

func (a *App) daftarPelanggan(c echo.Context) error {
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	rows, err := a.DB.QueryContext(c.Request().Context(), `
		SELECT `+kolomPelanggan+dariPelanggan+`
		WHERE p.nama ILIKE $1 OR p.nomor_telepon ILIKE $1
		ORDER BY p.nama LIMIT 200`, q)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		p, err := pindaiPelanggan(rows.Scan)
		if err != nil {
			return TulisGalat(c, err)
		}
		daftar = append(daftar, p.json())
	}
	if err := rows.Err(); err != nil {
		return TulisGalat(c, err)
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
	p, err = a.ambilPelanggan(c, p.ID)
	if err != nil {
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
	p, err = a.ambilPelanggan(c, p.ID)
	if err != nil {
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
	// Riwayat menghormati batas cabang pegawai seperti daftar transaksi.
	syarat := "t.pelanggan_id = $1"
	args := []any{id}
	if batas := a.CabangTerbatas(PegawaiMasuk(c)); batas != 0 {
		syarat += " AND t.cabang_id = $2"
		args = append(args, batas)
	}
	daftar, err := a.daftarTransaksiQuery(c, syarat, args...)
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

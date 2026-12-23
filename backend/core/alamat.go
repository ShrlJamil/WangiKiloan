package core

import (
	"context"
	"database/sql"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
)

type Alamat struct {
	ID           int64
	PelangganID  int64
	Label        string
	Jalan        string
	Kampung      string
	RT, RW       string
	Patokan      string
	KodePos      string
	DesaKode     sql.NullString
	LuarWilayah  bool
	TautanPeta   string
	Utama, Aktif bool
}

func (a *App) alamatJSON(ctx context.Context, al Alamat) map[string]any {
	var desa any
	if al.DesaKode.Valid {
		desa = al.DesaKode.String
	}
	return map[string]any{"idAlamat": al.ID, "pelangganId": al.PelangganID, "label": al.Label,
		"jalan": al.Jalan, "kampung": al.Kampung, "rt": al.RT, "rw": al.RW, "patokan": al.Patokan,
		"kodePos": al.KodePos, "desaKode": desa, "wilayah": a.TeksWilayah(ctx, al.DesaKode.String),
		"luarWilayah": al.LuarWilayah, "tautanPeta": al.TautanPeta, "utama": al.Utama, "aktif": al.Aktif,
		"teksLengkap": a.TeksAlamat(ctx, al)}
}

func (a *App) TeksAlamat(ctx context.Context, al Alamat) string {
	bagian := []string{}
	if al.Jalan != "" {
		bagian = append(bagian, al.Jalan)
	}
	if al.Kampung != "" {
		bagian = append(bagian, "Kampung "+al.Kampung)
	}
	if al.RT != "" || al.RW != "" {
		bagian = append(bagian, "RT "+al.RT+"/RW "+al.RW)
	}
	if w := a.TeksWilayah(ctx, al.DesaKode.String); w != "" {
		bagian = append(bagian, w)
	}
	if al.KodePos != "" {
		bagian = append(bagian, al.KodePos)
	}
	if al.Patokan != "" {
		bagian = append(bagian, "Patokan: "+al.Patokan)
	}
	return strings.Join(bagian, ", ")
}

// AlamatUtamaTeksSQL menurunkan teks alamat pelanggan dari baris alamat
// utama aktif. Alias pelanggan pada query pemanggil harus p.
const AlamatUtamaTeksSQL = `COALESCE((
    SELECT concat_ws(', ',
        NULLIF(ap.jalan, ''),
        CASE WHEN COALESCE(ap.kampung, '') <> '' THEN 'Kampung ' || ap.kampung END,
        CASE WHEN COALESCE(ap.rt, '') <> '' OR COALESCE(ap.rw, '') <> ''
            THEN 'RT ' || ap.rt || '/RW ' || ap.rw END,
        w1.nama, w2.nama, w3.nama, w4.nama,
        NULLIF(ap.kode_pos, ''),
        CASE WHEN COALESCE(ap.patokan, '') <> '' THEN 'Patokan: ' || ap.patokan END)
    FROM alamat_pelanggan ap
    LEFT JOIN wilayah w1 ON w1.kode = ap.desa_kode
    LEFT JOIN wilayah w2 ON w2.kode = w1.kode_induk
    LEFT JOIN wilayah w3 ON w3.kode = w2.kode_induk
    LEFT JOIN wilayah w4 ON w4.kode = w3.kode_induk
    WHERE ap.pelanggan_id = p.id AND ap.aktif
    ORDER BY ap.utama DESC, ap.diperbarui_pada DESC, ap.id DESC
    LIMIT 1
), '')`

const kolomAlamat = `id,pelanggan_id,label,jalan,kampung,rt,rw,patokan,kode_pos,desa_kode,luar_wilayah,tautan_peta,utama,aktif`

func scanAlamat(scan func(...any) error) (Alamat, error) {
	var al Alamat
	err := scan(&al.ID, &al.PelangganID, &al.Label, &al.Jalan, &al.Kampung, &al.RT, &al.RW,
		&al.Patokan, &al.KodePos, &al.DesaKode, &al.LuarWilayah, &al.TautanPeta, &al.Utama, &al.Aktif)
	return al, err
}

type permintaanAlamat struct {
	Label       *string `json:"label"`
	Jalan       *string `json:"jalan"`
	Kampung     *string `json:"kampung"`
	RT          *string `json:"rt"`
	RW          *string `json:"rw"`
	Patokan     *string `json:"patokan"`
	KodePos     *string `json:"kodePos"`
	DesaKode    *string `json:"desaKode"`
	LuarWilayah *bool   `json:"luarWilayah"`
	TautanPeta  *string `json:"tautanPeta"`
	Utama       *bool   `json:"utama"`
	Aktif       *bool   `json:"aktif"`
}

// DaftarkanAlamat dipanggil modul antar jemput, jadi CRUD alamat hanya hidup
// bila fitur Antar Jemput aktif.
func (a *App) DaftarkanAlamat(e *echo.Echo) {
	masuk := e.Group("", a.WajibMasuk)
	masuk.GET("/api/customers/:id/addresses", a.daftarAlamat, a.WajibMenu("pelanggan", "baca"))
	masuk.POST("/api/customers/:id/addresses", a.buatAlamat, a.WajibMenu("pelanggan", "buat"))
	masuk.PATCH("/api/customers/:id/addresses/:alamatId", a.ubahAlamat, a.WajibMenu("pelanggan", "ubah"))
	masuk.DELETE("/api/customers/:id/addresses/:alamatId", a.hapusAlamat, a.WajibMenu("pelanggan", "hapus"))
}

func (a *App) daftarAlamat(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	rows, err := a.DB.QueryContext(c.Request().Context(),
		`SELECT `+kolomAlamat+` FROM alamat_pelanggan WHERE pelanggan_id=$1 AND aktif ORDER BY utama DESC,id`, id)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	data := []map[string]any{}
	for rows.Next() {
		al, err := scanAlamat(rows.Scan)
		if err != nil {
			return TulisGalat(c, err)
		}
		data = append(data, a.alamatJSON(c.Request().Context(), al))
	}
	return c.JSON(http.StatusOK, map[string]any{"data": data})
}

func teksPtr(s *string, bawaan string) string {
	if s == nil {
		return bawaan
	}
	return strings.TrimSpace(*s)
}

func (a *App) buatAlamat(c echo.Context) error {
	pelangganID, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req permintaanAlamat
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	desa := teksPtr(req.DesaKode, "")
	luar := req.LuarWilayah != nil && *req.LuarWilayah
	if desa != "" {
		if err := a.ValidasiDesa(ctx, desa); err != nil {
			return TulisGalat(c, err)
		}
		luar = false
	} else if !luar {
		return TulisGalat(c, Validasi("desaKode wajib dipilih, atau tandai luarWilayah untuk alamat bebas"))
	}
	utama := req.Utama != nil && *req.Utama
	var al Alamat
	err = a.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		if utama {
			if _, err := tx.ExecContext(ctx, `UPDATE alamat_pelanggan SET utama=false WHERE pelanggan_id=$1`, pelangganID); err != nil {
				return err
			}
		}
		var desaAny any
		if desa != "" {
			desaAny = desa
		}
		row := tx.QueryRowContext(ctx, `INSERT INTO alamat_pelanggan
			(pelanggan_id,label,jalan,kampung,rt,rw,patokan,kode_pos,desa_kode,luar_wilayah,tautan_peta,utama)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING `+kolomAlamat,
			pelangganID, teksPtr(req.Label, "Rumah"), teksPtr(req.Jalan, ""), teksPtr(req.Kampung, ""),
			teksPtr(req.RT, ""), teksPtr(req.RW, ""), teksPtr(req.Patokan, ""), teksPtr(req.KodePos, ""),
			desaAny, luar, teksPtr(req.TautanPeta, ""), utama)
		var err error
		al, err = scanAlamat(row.Scan)
		return err
	})
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, a.alamatJSON(ctx, al))
}

func (a *App) ubahAlamat(c echo.Context) error {
	pelangganID, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	alamatID, err := IDParam(c, "alamatId")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req permintaanAlamat
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	if req.DesaKode != nil && *req.DesaKode != "" {
		if err := a.ValidasiDesa(ctx, *req.DesaKode); err != nil {
			return TulisGalat(c, err)
		}
	}
	var al Alamat
	err = a.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		if req.Utama != nil && *req.Utama {
			if _, err := tx.ExecContext(ctx, `UPDATE alamat_pelanggan SET utama=false WHERE pelanggan_id=$1`, pelangganID); err != nil {
				return err
			}
		}
		row := tx.QueryRowContext(ctx, `UPDATE alamat_pelanggan SET
			label=COALESCE($3,label),jalan=COALESCE($4,jalan),kampung=COALESCE($5,kampung),
			rt=COALESCE($6,rt),rw=COALESCE($7,rw),patokan=COALESCE($8,patokan),
			kode_pos=COALESCE($9,kode_pos),desa_kode=COALESCE(NULLIF($10,''),desa_kode),
			luar_wilayah=COALESCE($11,luar_wilayah),tautan_peta=COALESCE($12,tautan_peta),
			utama=COALESCE($13,utama),aktif=COALESCE($14,aktif),diperbarui_pada=now()
			WHERE id=$1 AND pelanggan_id=$2 RETURNING `+kolomAlamat,
			alamatID, pelangganID, req.Label, req.Jalan, req.Kampung, req.RT, req.RW, req.Patokan,
			req.KodePos, teksPtr(req.DesaKode, ""), req.LuarWilayah, req.TautanPeta, req.Utama, req.Aktif)
		var err error
		al, err = scanAlamat(row.Scan)
		return err
	})
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, a.alamatJSON(ctx, al))
}

func (a *App) hapusAlamat(c echo.Context) error {
	pelangganID, _ := IDParam(c, "id")
	alamatID, err := IDParam(c, "alamatId")
	if err != nil {
		return TulisGalat(c, err)
	}
	hasil, err := a.DB.ExecContext(c.Request().Context(),
		`UPDATE alamat_pelanggan SET aktif=false,utama=false WHERE id=$1 AND pelanggan_id=$2`, alamatID, pelangganID)
	if err != nil {
		return TulisGalat(c, err)
	}
	if n, _ := hasil.RowsAffected(); n == 0 {
		return TulisGalat(c, TidakDitemukan("alamat pelanggan"))
	}
	return c.JSON(http.StatusOK, map[string]any{"idAlamat": alamatID, "pesan": "alamat dinonaktifkan"})
}

// SnapshotAlamat mengembalikan teks lengkap dan kode desa alamat pelanggan.
func (a *App) SnapshotAlamat(ctx context.Context, alamatID int64) (string, string, error) {
	row := a.DB.QueryRowContext(ctx, `SELECT `+kolomAlamat+` FROM alamat_pelanggan WHERE id=$1 AND aktif`, alamatID)
	al, err := scanAlamat(row.Scan)
	if err != nil {
		return "", "", err
	}
	return a.TeksAlamat(ctx, al), al.DesaKode.String, nil
}

// SnapshotCabang mengembalikan teks alamat cabang dan kode desanya.
func (a *App) SnapshotCabang(ctx context.Context, cabangID int64) (string, string) {
	var alamat, kampung, rt, rw, patokan, kodePos string
	var desa sql.NullString
	err := a.DB.QueryRowContext(ctx, `SELECT alamat,kampung,rt,rw,patokan,kode_pos,desa_kode
		FROM cabang WHERE id=$1`, cabangID).Scan(&alamat, &kampung, &rt, &rw, &patokan, &kodePos, &desa)
	if err != nil {
		return "", ""
	}
	al := Alamat{Jalan: alamat, Kampung: kampung, RT: rt, RW: rw, Patokan: patokan, KodePos: kodePos, DesaKode: desa}
	return a.TeksAlamat(ctx, al), desa.String
}

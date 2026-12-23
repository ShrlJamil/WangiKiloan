// Package programloyalitas adalah modul fitur Program Loyalitas
// (FR-LOY-01 dan FR-LOY-02): 1 poin per Rp10.000 pembayaran lunas,
// 1 poin ditukar Rp100 paling banyak 50% total.
package programloyalitas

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
	baca := app.WajibMenu("program-loyalitas", "baca")
	masuk.GET("/api/loyalty", func(c echo.Context) error { return daftarSemua(app, c) }, baca)
	masuk.GET("/api/loyalty/history", func(c echo.Context) error { return riwayatGlobal(app, c) }, baca)
	masuk.GET("/api/loyalty/:customerId", func(c echo.Context) error { return saldo(app, c) }, baca)
	// Penukaran poin adalah operasi transaksi kasir; menu loyalitas bawaan
	// kasir hanya baca, jadi redeem tidak digerbangi bisaUbah menu ini.
	masuk.POST("/api/loyalty/redeem", func(c echo.Context) error { return tukar(app, c) })
}

// daftarSemua mengembalikan seluruh pelanggan beserta agregasi poinnya,
// termasuk yang saldonya nol. Filter: q (nama/telepon), punyaPoin
// (true/false), saldoMinimum. Urutan: urut=saldo|nama|perolehan|
// penukaran|riwayatTerakhir, arah=asc|desc (bawaan saldo terbesar).
func daftarSemua(app *core.App, c echo.Context) error {
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	var punyaPoin *bool
	if s := strings.TrimSpace(c.QueryParam("punyaPoin")); s != "" {
		b, err := strconv.ParseBool(s)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("punyaPoin harus true atau false"))
		}
		punyaPoin = &b
	}
	saldoMinimum := 0
	if s := strings.TrimSpace(c.QueryParam("saldoMinimum")); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 0 {
			return core.TulisGalat(c, core.Validasi("saldoMinimum harus bilangan tidak negatif"))
		}
		saldoMinimum = n
	}
	urutan := map[string]string{
		"saldo":           "saldo_poin",
		"nama":            "p.nama",
		"perolehan":       "total_perolehan",
		"penukaran":       "total_penukaran",
		"riwayatTerakhir": "riwayat_terakhir",
		"tanggalDaftar":   "p.tanggal_daftar",
	}[strings.TrimSpace(c.QueryParam("urut"))]
	if urutan == "" {
		if s := strings.TrimSpace(c.QueryParam("urut")); s != "" {
			return core.TulisGalat(c, core.Validasi("urut harus saldo, nama, perolehan, penukaran, riwayatTerakhir, atau tanggalDaftar"))
		}
		urutan = "saldo_poin"
	}
	arah := "DESC"
	if strings.EqualFold(c.QueryParam("arah"), "asc") {
		arah = "ASC"
	} else if s := strings.TrimSpace(c.QueryParam("arah")); s != "" && !strings.EqualFold(s, "desc") {
		return core.TulisGalat(c, core.Validasi("arah harus asc atau desc"))
	}
	if urutan == "p.nama" && strings.TrimSpace(c.QueryParam("arah")) == "" {
		arah = "ASC"
	}
	var punyaPoinArg any
	if punyaPoin != nil {
		punyaPoinArg = *punyaPoin
	}
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT p.id, p.nama, p.nomor_telepon, `+core.AlamatUtamaTeksSQL+` AS alamat, p.tanggal_daftar,
		       COALESCE(SUM(CASE WHEN pl.jenis = 'PEROLEHAN' THEN pl.jumlah_poin ELSE 0 END), 0) AS total_perolehan,
		       COALESCE(SUM(CASE WHEN pl.jenis = 'PENUKARAN' THEN pl.jumlah_poin ELSE 0 END), 0) AS total_penukaran,
		       COALESCE(SUM(CASE WHEN pl.jenis = 'PEROLEHAN' THEN pl.jumlah_poin
		                         WHEN pl.jenis = 'PENUKARAN' THEN -pl.jumlah_poin ELSE 0 END), 0) AS saldo_poin,
		       COUNT(pl.id), COUNT(DISTINCT pl.transaksi_id),
		       MAX(pl.tanggal_perolehan) AS riwayat_terakhir
		FROM pelanggan p
		LEFT JOIN poin_loyalitas pl ON pl.pelanggan_id = p.id
		WHERE ($1 = '%%' OR p.nama ILIKE $1 OR p.nomor_telepon ILIKE $1)
		GROUP BY p.id, p.nama, p.nomor_telepon, p.tanggal_daftar
		HAVING ($2::boolean IS NULL
		        OR ($2 AND COALESCE(SUM(CASE WHEN pl.jenis = 'PEROLEHAN' THEN pl.jumlah_poin
		                                     WHEN pl.jenis = 'PENUKARAN' THEN -pl.jumlah_poin ELSE 0 END), 0) > 0)
		        OR (NOT $2 AND COALESCE(SUM(CASE WHEN pl.jenis = 'PEROLEHAN' THEN pl.jumlah_poin
		                                         WHEN pl.jenis = 'PENUKARAN' THEN -pl.jumlah_poin ELSE 0 END), 0) <= 0))
		   AND COALESCE(SUM(CASE WHEN pl.jenis = 'PEROLEHAN' THEN pl.jumlah_poin
		                         WHEN pl.jenis = 'PENUKARAN' THEN -pl.jumlah_poin ELSE 0 END), 0) >= $3
		ORDER BY `+urutan+` `+arah+` NULLS LAST, p.nama ASC, p.id ASC`,
		q, punyaPoinArg, saldoMinimum)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	var totalSaldo, totalPerolehan, totalPenukaran, berpoin int64
	for rows.Next() {
		var id, perolehan, penukaran, saldoPoin, jumlahRiwayat, jumlahTransaksi int64
		var nama, telepon, alamat string
		var tanggalDaftar time.Time
		var terakhir sql.NullTime
		if err := rows.Scan(&id, &nama, &telepon, &alamat, &tanggalDaftar,
			&perolehan, &penukaran, &saldoPoin, &jumlahRiwayat,
			&jumlahTransaksi, &terakhir); err != nil {
			return core.TulisGalat(c, err)
		}
		item := map[string]any{
			"idPelanggan": id, "namaPelanggan": nama, "nama": nama,
			"nomorTelepon": telepon, "alamat": alamat,
			"tanggalDaftar":  tanggalDaftar.In(core.WIB).Format("2006-01-02"),
			"saldoPoin":      saldoPoin,
			"nilaiTukar":     core.NilaiTukarPoin(int(saldoPoin)),
			"totalPerolehan": perolehan, "totalPenukaran": penukaran,
			"jumlahRiwayat": jumlahRiwayat, "jumlahTransaksi": jumlahTransaksi,
		}
		if terakhir.Valid {
			item["riwayatTerakhirPada"] = terakhir.Time.In(core.WIB).Format("2006-01-02")
		} else {
			item["riwayatTerakhirPada"] = nil
		}
		daftar = append(daftar, item)
		totalSaldo += saldoPoin
		totalPerolehan += perolehan
		totalPenukaran += penukaran
		if saldoPoin > 0 {
			berpoin++
		}
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": daftar,
		"ringkasan": map[string]any{
			"totalPelanggan": int64(len(daftar)), "pelangganBerpoin": berpoin,
			"totalSaldoPoin": totalSaldo, "totalPerolehan": totalPerolehan,
			"totalPenukaran":  totalPenukaran,
			"nilaiTukarTotal": core.NilaiTukarPoin(int(totalSaldo)),
		},
	})
}

// riwayatGlobal mengembalikan riwayat poin semua pelanggan dengan relasi
// pelanggan dan transaksi. Filter: q (nama/telepon/nomor nota), jenis
// (PEROLEHAN/PENUKARAN), pelangganId/customerId, dari, sampai
// (yyyy-MM-dd). Urutan: urut=terbaru|terlama|jumlahTerbesar|jumlahTerkecil.
func riwayatGlobal(app *core.App, c echo.Context) error {
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	jenis := strings.ToUpper(strings.TrimSpace(c.QueryParam("jenis")))
	if jenis != "" && jenis != "PEROLEHAN" && jenis != "PENUKARAN" {
		return core.TulisGalat(c, core.Validasi("jenis harus PEROLEHAN atau PENUKARAN"))
	}
	var pelangganID int64
	for _, nama := range []string{"pelangganId", "customerId"} {
		if s := strings.TrimSpace(c.QueryParam(nama)); s != "" {
			n, err := strconv.ParseInt(s, 10, 64)
			if err != nil || n <= 0 {
				return core.TulisGalat(c, core.Validasi("%s tidak valid", nama))
			}
			pelangganID = n
		}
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
		sampai = t
	}
	urutan := map[string]string{
		"":               "pl.tanggal_perolehan DESC, pl.id DESC",
		"terbaru":        "pl.tanggal_perolehan DESC, pl.id DESC",
		"terlama":        "pl.tanggal_perolehan ASC, pl.id ASC",
		"jumlahTerbesar": "pl.jumlah_poin DESC, pl.id DESC",
		"jumlahTerkecil": "pl.jumlah_poin ASC, pl.id ASC",
		"namaPelanggan":  "p.nama ASC, pl.tanggal_perolehan DESC, pl.id DESC",
	}[strings.TrimSpace(c.QueryParam("urut"))]
	if urutan == "" {
		return core.TulisGalat(c, core.Validasi("urut harus terbaru, terlama, jumlahTerbesar, jumlahTerkecil, atau namaPelanggan"))
	}
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT pl.id, pl.pelanggan_id, p.nama, p.nomor_telepon,
		       pl.transaksi_id, COALESCE(t.nomor_nota, ''),
		       COALESCE(t.status_transaksi, ''), COALESCE(t.status_pembayaran, ''),
		       pl.jenis, pl.jumlah_poin, pl.tanggal_perolehan
		FROM poin_loyalitas pl
		JOIN pelanggan p ON p.id = pl.pelanggan_id
		LEFT JOIN transaksi t ON t.id = pl.transaksi_id
		WHERE ($1 = '%%' OR p.nama ILIKE $1 OR p.nomor_telepon ILIKE $1
		       OR COALESCE(t.nomor_nota, '') ILIKE $1)
		  AND ($2 = '' OR pl.jenis = $2)
		  AND ($3 = 0 OR pl.pelanggan_id = $3)
		  AND ($4::date IS NULL OR pl.tanggal_perolehan >= $4)
		  AND ($5::date IS NULL OR pl.tanggal_perolehan <= $5)
		ORDER BY `+urutan, q, jenis, pelangganID, dari, sampai)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	var totalPerolehan, totalPenukaran int64
	for rows.Next() {
		var id, pemilik int64
		var transaksiID sql.NullInt64
		var nama, telepon, nomorNota, statusTransaksi, statusPembayaran, jenisBaris string
		var jumlah int64
		var tanggal time.Time
		if err := rows.Scan(&id, &pemilik, &nama, &telepon, &transaksiID,
			&nomorNota, &statusTransaksi, &statusPembayaran, &jenisBaris,
			&jumlah, &tanggal); err != nil {
			return core.TulisGalat(c, err)
		}
		bertanda := jumlah
		if jenisBaris == "PENUKARAN" {
			bertanda = -jumlah
			totalPenukaran += jumlah
		} else {
			totalPerolehan += jumlah
		}
		item := map[string]any{
			"idPoin": id, "idPelanggan": pemilik, "namaPelanggan": nama,
			"nomorTelepon": telepon, "jenis": jenisBaris,
			"jumlahPoin": jumlah, "poinBertanda": bertanda,
			"nilaiPoin":        core.NilaiTukarPoin(int(jumlah)),
			"tanggal":          tanggal.In(core.WIB).Format("2006-01-02"),
			"tanggalPerolehan": tanggal.In(core.WIB).Format("2006-01-02"),
		}
		if transaksiID.Valid {
			item["idTransaksi"] = transaksiID.Int64
			item["nomorNota"] = nomorNota
			item["statusTransaksi"] = statusTransaksi
			item["statusPembayaran"] = statusPembayaran
		} else {
			item["idTransaksi"] = nil
			item["nomorNota"] = nil
		}
		daftar = append(daftar, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": daftar,
		"ringkasan": map[string]any{
			"totalRiwayat":   int64(len(daftar)),
			"totalPerolehan": totalPerolehan, "totalPenukaran": totalPenukaran,
			"selisihPoin": totalPerolehan - totalPenukaran,
		},
	})
}

func saldo(app *core.App, c echo.Context) error {
	pelangganID, err := core.IDParam(c, "customerId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var nama, telepon string
	err = app.DB.QueryRowContext(ctx,
		`SELECT nama, nomor_telepon FROM pelanggan WHERE id = $1`, pelangganID).
		Scan(&nama, &telepon)
	if errors.Is(err, sql.ErrNoRows) {
		return core.TulisGalat(c, core.TidakDitemukan("pelanggan"))
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	saldoPoin, err := core.SaldoPoin(ctx, app.DB, pelangganID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var totalPerolehan, totalPenukaran int64
	if err := app.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(CASE WHEN jenis = 'PEROLEHAN' THEN jumlah_poin ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN jenis = 'PENUKARAN' THEN jumlah_poin ELSE 0 END), 0)
		FROM poin_loyalitas WHERE pelanggan_id = $1`, pelangganID).
		Scan(&totalPerolehan, &totalPenukaran); err != nil {
		return core.TulisGalat(c, err)
	}
	rows, err := app.DB.QueryContext(ctx, `
		SELECT pl.id, pl.transaksi_id, COALESCE(t.nomor_nota, ''),
		       pl.jenis, pl.jumlah_poin, pl.tanggal_perolehan
		FROM poin_loyalitas pl
		LEFT JOIN transaksi t ON t.id = pl.transaksi_id
		WHERE pl.pelanggan_id = $1
		ORDER BY pl.tanggal_perolehan DESC, pl.id DESC LIMIT 100`, pelangganID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	riwayat := []map[string]any{}
	for rows.Next() {
		var id int64
		var transaksiID sql.NullInt64
		var nomorNota, jenis string
		var jumlah int
		var tanggal time.Time
		if err := rows.Scan(&id, &transaksiID, &nomorNota, &jenis, &jumlah, &tanggal); err != nil {
			return core.TulisGalat(c, err)
		}
		bertanda := jumlah
		if jenis == "PENUKARAN" {
			bertanda = -jumlah
		}
		item := map[string]any{
			"idPoin": id, "idPelanggan": pelangganID, "namaPelanggan": nama,
			"jenis": jenis, "jumlahPoin": jumlah, "poinBertanda": bertanda,
			"tanggal":          tanggal.In(core.WIB).Format("2006-01-02"),
			"tanggalPerolehan": tanggal.In(core.WIB).Format("2006-01-02"),
		}
		if transaksiID.Valid {
			item["idTransaksi"] = transaksiID.Int64
			item["nomorNota"] = nomorNota
		} else {
			item["idTransaksi"] = nil
			item["nomorNota"] = nil
		}
		riwayat = append(riwayat, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"idPelanggan": pelangganID, "namaPelanggan": nama, "nama": nama,
		"nomorTelepon": telepon, "saldoPoin": saldoPoin,
		"nilaiTukar":     core.NilaiTukarPoin(saldoPoin),
		"totalPerolehan": totalPerolehan, "totalPenukaran": totalPenukaran,
		"riwayat": riwayat,
	})
}

// tukar menukar poin menjadi potongan pada transaksi yang belum lunas dan
// belum memakai potongan poin. Penukaran saat membuat transaksi juga bisa
// lewat field tukarPoin pada POST /api/transactions.
func tukar(app *core.App, c echo.Context) error {
	var req struct {
		CustomerID    int64 `json:"customerId"`
		PelangganID   int64 `json:"pelangganId"`
		TransactionID int64 `json:"transactionId"`
		TransaksiID   int64 `json:"transaksiId"`
		Points        int   `json:"points"`
		Poin          int   `json:"poin"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	pelangganID := req.CustomerID
	if pelangganID == 0 {
		pelangganID = req.PelangganID
	}
	transaksiID := req.TransactionID
	if transaksiID == 0 {
		transaksiID = req.TransaksiID
	}
	poin := req.Points
	if poin == 0 {
		poin = req.Poin
	}
	if pelangganID <= 0 || transaksiID <= 0 || poin <= 0 {
		return core.TulisGalat(c, core.Validasi("customerId, transactionId, dan points positif wajib diisi"))
	}
	ctx := c.Request().Context()
	var hasil map[string]any
	err := app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var pemilik int64
		var subtotal, diskon, potonganPoin, ongkos, total, terbayar int64
		var status string
		err := tx.QueryRowContext(ctx, `
			SELECT pelanggan_id, subtotal, nilai_diskon, potongan_poin,
			       ongkos_antar_jemput, total_harga, status_transaksi,
			       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = transaksi.id), 0)
			FROM transaksi WHERE id = $1 FOR UPDATE`, transaksiID).
			Scan(&pemilik, &subtotal, &diskon, &potonganPoin, &ongkos, &total, &status, &terbayar)
		if err == sql.ErrNoRows {
			return core.TidakDitemukan("transaksi")
		}
		if err != nil {
			return err
		}
		if pemilik != pelangganID {
			return core.Validasi("transaksi bukan milik pelanggan tersebut")
		}
		if status == "DIBATALKAN" || terbayar >= total {
			return core.Validasi("poin hanya dapat ditukar pada transaksi yang belum lunas")
		}
		if potonganPoin > 0 {
			return core.Validasi("transaksi sudah memakai potongan poin")
		}
		saldoPoin, err := core.SaldoPoin(ctx, tx, pelangganID)
		if err != nil {
			return err
		}
		if poin > saldoPoin {
			return core.Validasi("poin pelanggan hanya %d", saldoPoin)
		}
		potongan := core.NilaiTukarPoin(poin)
		batas := (subtotal - diskon + ongkos) / 2
		if potongan > batas {
			potongan = batas
		}
		poinTerpakai := int(potongan / 100)
		if poinTerpakai <= 0 {
			return core.Validasi("potongan poin terlalu kecil untuk transaksi ini")
		}
		totalBaru := total - potongan
		if terbayar > totalBaru {
			return core.Validasi("potongan poin membuat total lebih kecil dari yang sudah terbayar")
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO poin_loyalitas (pelanggan_id, transaksi_id, jenis, jumlah_poin)
			VALUES ($1, $2, 'PENUKARAN', $3)`, pelangganID, transaksiID, poinTerpakai); err != nil {
			return err
		}
		statusPembayaran := "BELUM_LUNAS"
		if terbayar > 0 {
			statusPembayaran = "DP"
		}
		if terbayar >= totalBaru {
			statusPembayaran = "LUNAS"
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE transaksi SET potongan_poin = $2, total_harga = $3,
				status_pembayaran = $4, diperbarui_pada = now()
			WHERE id = $1`, transaksiID, potongan, totalBaru, statusPembayaran); err != nil {
			return err
		}
		hasil = map[string]any{
			"idPelanggan": pelangganID, "idTransaksi": transaksiID,
			"poinDitukar": poinTerpakai, "potonganPoin": potongan,
			"totalHarga": totalBaru, "sisaTagihan": totalBaru - terbayar,
			"saldoPoin": saldoPoin - poinTerpakai,
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, hasil)
}

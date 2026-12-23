// Package paketlangganan adalah modul fitur Paket Langganan dan Saldo
// Pelanggan (FR-SAL-01 sampai FR-SAL-03). Endpoint Bab 7 hanya topup,
// jadi definisi paket dapat dikirim sekalian di badan topup atau lewat
// endpoint tambahan daftar dan buat paket untuk kebutuhan frontend.
// Pembelian paket mencatat metode dan jumlah bayar pada mutasi saldo
// supaya uang top up tidak hilang dari pencatatan.
package paketlangganan

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

type paket struct {
	ID              int64
	Nama            string
	Harga           int64
	NilaiSaldo      int64
	KuotaKg         float64
	MasaBerlakuHari int
	Aktif           bool
}

func (p paket) json() map[string]any {
	return map[string]any{
		"idPaket": p.ID, "namaPaket": p.Nama, "hargaPaket": p.Harga,
		"nilaiSaldo": p.NilaiSaldo, "kuotaKg": p.KuotaKg,
		"masaBerlakuHari": p.MasaBerlakuHari, "statusAktif": p.Aktif,
	}
}

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	// Daftar saldo semua pelanggan teragregasi untuk tabel halaman
	// langganan; pelanggan dan saldo tidak terikat cabang, jadi
	// daftar ini tidak disaring cabang.
	masuk.GET("/api/subscriptions", func(c echo.Context) error { return daftarSaldo(app, c) },
		app.WajibMenu("paket-langganan", "baca"))
	masuk.POST("/api/subscriptions/topup", func(c echo.Context) error { return topup(app, c) },
		app.WajibMenu("paket-langganan", "buat"))
	// Tambahan di luar Tabel 7.2 untuk layar manajemen paket.
	masuk.GET("/api/subscriptions/packages", func(c echo.Context) error { return daftarPaket(app, c) },
		app.WajibMenu("paket-langganan", "baca"))
	masuk.POST("/api/subscriptions/packages", func(c echo.Context) error { return buatPaket(app, c) },
		app.WajibPengelola, app.WajibMenu("paket-langganan", "buat"))
	masuk.PATCH("/api/subscriptions/packages/:id", func(c echo.Context) error { return suntingPaket(app, c) },
		app.WajibPengelola, app.WajibMenu("paket-langganan", "ubah"))
	masuk.GET("/api/subscriptions/:customerId", func(c echo.Context) error { return saldoPelanggan(app, c) },
		app.WajibMenu("paket-langganan", "baca"))
}

// daftarSaldo adalah GET /api/subscriptions?q=&status=. Satu baris per
// pelanggan yang pernah membeli paket, saldo dan kuota dijumlahkan dari
// paket yang masih berlaku. Ringkasan kartu dihitung global, tidak
// mengikuti pencarian.
func daftarSaldo(app *core.App, c echo.Context) error {
	status := strings.TrimSpace(c.QueryParam("status"))
	switch status {
	case "", "AKTIF", "HABIS", "KEDALUWARSA":
	default:
		return core.TulisGalat(c, core.Validasi("status harus AKTIF, HABIS, atau KEDALUWARSA"))
	}
	ctx := c.Request().Context()
	hariIni := core.TanggalHariIniWIB().Format("2006-01-02")

	var paketAktif, totalPaket, pelangganBerlangganan, totalPelanggan int64
	var sisaSaldoSemua int64
	var sisaKuotaSemua float64
	err := app.DB.QueryRowContext(ctx, `
		SELECT
			(SELECT COUNT(*) FROM paket_langganan WHERE aktif),
			(SELECT COUNT(*) FROM paket_langganan),
			(SELECT COUNT(DISTINCT pelanggan_id) FROM saldo_pelanggan
			 WHERE tanggal_berakhir >= $1::date),
			(SELECT COUNT(DISTINCT pelanggan_id) FROM saldo_pelanggan),
			COALESCE((SELECT SUM(sisa_saldo) FROM saldo_pelanggan
			          WHERE tanggal_berakhir >= $1::date), 0),
			COALESCE((SELECT SUM(sisa_kuota_kg) FROM saldo_pelanggan
			          WHERE tanggal_berakhir >= $1::date), 0)`, hariIni).
		Scan(&paketAktif, &totalPaket, &pelangganBerlangganan, &totalPelanggan,
			&sisaSaldoSemua, &sisaKuotaSemua)
	if err != nil {
		return core.TulisGalat(c, err)
	}

	syarat := []string{"true"}
	args := []any{hariIni}
	if q := strings.TrimSpace(c.QueryParam("q")); q != "" {
		pola := "%" + q + "%"
		awal := len(args) + 1
		args = append(args, pola, pola, pola)
		syarat = append(syarat, fmt.Sprintf(
			"(p.nama ILIKE $%d OR p.nomor_telepon ILIKE $%d OR EXISTS ("+
				"SELECT 1 FROM saldo_pelanggan sx JOIN paket_langganan px "+
				"ON px.id = sx.paket_langganan_id "+
				"WHERE sx.pelanggan_id = p.id AND px.nama_paket ILIKE $%d))",
			awal, awal+1, awal+2))
	}
	rows, err := app.DB.QueryContext(ctx, `
		SELECT p.id, p.nama, p.nomor_telepon, `+core.AlamatUtamaTeksSQL+` AS alamat,
			COUNT(s.id),
			COUNT(s.id) FILTER (WHERE s.tanggal_berakhir >= $1::date),
			COALESCE(SUM(s.sisa_saldo) FILTER (WHERE s.tanggal_berakhir >= $1::date), 0),
			COALESCE(SUM(s.sisa_kuota_kg) FILTER (WHERE s.tanggal_berakhir >= $1::date), 0),
			COALESCE(SUM(s.sisa_saldo), 0),
			COALESCE(SUM(s.sisa_kuota_kg), 0),
			COALESCE(string_agg(DISTINCT pk.nama_paket, ', ')
			         FILTER (WHERE s.tanggal_berakhir >= $1::date), ''),
			MIN(s.tanggal_berakhir) FILTER (WHERE s.tanggal_berakhir >= $1::date),
			MAX(s.tanggal_berakhir)
		FROM pelanggan p
		JOIN saldo_pelanggan s ON s.pelanggan_id = p.id
		JOIN paket_langganan pk ON pk.id = s.paket_langganan_id
		WHERE `+strings.Join(syarat, " AND ")+`
		GROUP BY p.id, p.nama, p.nomor_telepon
		ORDER BY p.nama
		LIMIT 500`, args...)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	data := []map[string]any{}
	for rows.Next() {
		var pelangganID, jumlahSaldo, jumlahAktif int64
		var sisaSaldo, totalSaldo int64
		var nama, telepon, alamat, namaPaket string
		var sisaKuota, totalKuota float64
		var berakhirTerdekat, berakhirTerakhir sql.NullTime
		if err := rows.Scan(&pelangganID, &nama, &telepon, &alamat,
			&jumlahSaldo, &jumlahAktif, &sisaSaldo, &sisaKuota,
			&totalSaldo, &totalKuota, &namaPaket,
			&berakhirTerdekat, &berakhirTerakhir); err != nil {
			return core.TulisGalat(c, err)
		}
		statusBaris := "KEDALUWARSA"
		if jumlahAktif > 0 {
			if sisaSaldo > 0 || sisaKuota > 0 {
				statusBaris = "AKTIF"
			} else {
				statusBaris = "HABIS"
			}
		}
		if status != "" && statusBaris != status {
			continue
		}
		item := map[string]any{
			"idPelanggan": pelangganID, "namaPelanggan": nama,
			"nomorTelepon": telepon, "alamat": alamat,
			"namaPaket": namaPaket, "jumlahSaldo": jumlahSaldo,
			"jumlahPaketAktif": jumlahAktif, "sisaSaldo": sisaSaldo,
			"sisaKuotaKg": sisaKuota, "totalSisaSaldo": totalSaldo,
			"totalSisaKuotaKg": totalKuota, "status": statusBaris,
		}
		if berakhirTerdekat.Valid {
			item["tanggalBerakhirTerdekat"] = berakhirTerdekat.Time.In(core.WIB).Format("2006-01-02")
		} else {
			item["tanggalBerakhirTerdekat"] = nil
		}
		if berakhirTerakhir.Valid {
			item["tanggalBerakhirTerakhir"] = berakhirTerakhir.Time.In(core.WIB).Format("2006-01-02")
		} else {
			item["tanggalBerakhirTerakhir"] = nil
		}
		data = append(data, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": data,
		"ringkasan": map[string]any{
			"paketAktif": paketAktif, "totalPaket": totalPaket,
			"pelangganBerlangganan": pelangganBerlangganan,
			"totalPelanggan":        totalPelanggan,
			"sisaSaldoSemua":        sisaSaldoSemua,
			"sisaKuotaKgSemua":      sisaKuotaSemua,
		},
	})
}

func daftarPaket(app *core.App, c echo.Context) error {
	hariIni := core.TanggalHariIniWIB().Format("2006-01-02")
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT p.id, p.nama_paket, p.harga_paket, p.nilai_saldo, p.kuota_kg,
		       p.masa_berlaku_hari, p.aktif,
		       (SELECT COUNT(DISTINCT s.pelanggan_id) FROM saldo_pelanggan s
		        WHERE s.paket_langganan_id = p.id AND s.tanggal_berakhir >= $1::date),
		       COALESCE((SELECT SUM(s.sisa_saldo) FROM saldo_pelanggan s
		                 WHERE s.paket_langganan_id = p.id
		                   AND s.tanggal_berakhir >= $1::date), 0)
		FROM paket_langganan p ORDER BY p.harga_paket`, hariIni)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var p paket
		var pelangganAktif, saldoBeredar int64
		if err := rows.Scan(&p.ID, &p.Nama, &p.Harga, &p.NilaiSaldo, &p.KuotaKg,
			&p.MasaBerlakuHari, &p.Aktif, &pelangganAktif, &saldoBeredar); err != nil {
			return core.TulisGalat(c, err)
		}
		item := p.json()
		item["pelangganAktif"] = pelangganAktif
		item["saldoBeredar"] = saldoBeredar
		daftar = append(daftar, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{"data": daftar})
}

type permintaanPaket struct {
	NamaPaket       string  `json:"namaPaket"`
	HargaPaket      int64   `json:"hargaPaket"`
	NilaiSaldo      int64   `json:"nilaiSaldo"`
	KuotaKg         float64 `json:"kuotaKg"`
	MasaBerlakuHari int     `json:"masaBerlakuHari"`
}

func simpanPaket(c echo.Context, tx *sql.Tx, req permintaanPaket) (paket, error) {
	if strings.TrimSpace(req.NamaPaket) == "" || req.HargaPaket <= 0 ||
		req.MasaBerlakuHari <= 0 || (req.NilaiSaldo <= 0 && req.KuotaKg <= 0) {
		return paket{}, core.Validasi("namaPaket, hargaPaket positif, masaBerlakuHari positif, dan nilaiSaldo atau kuotaKg wajib diisi")
	}
	var p paket
	err := tx.QueryRowContext(c.Request().Context(), `
		INSERT INTO paket_langganan (nama_paket, harga_paket, nilai_saldo, kuota_kg, masa_berlaku_hari)
		VALUES ($1,$2,$3,$4,$5)
		RETURNING id, nama_paket, harga_paket, nilai_saldo, kuota_kg, masa_berlaku_hari, aktif`,
		strings.TrimSpace(req.NamaPaket), req.HargaPaket, req.NilaiSaldo, req.KuotaKg, req.MasaBerlakuHari).
		Scan(&p.ID, &p.Nama, &p.Harga, &p.NilaiSaldo, &p.KuotaKg, &p.MasaBerlakuHari, &p.Aktif)
	return p, err
}

func buatPaket(app *core.App, c echo.Context) error {
	var req permintaanPaket
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	var p paket
	err := app.DalamTransaksi(c.Request().Context(), func(tx *sql.Tx) error {
		var err error
		p, err = simpanPaket(c, tx, req)
		return err
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, p.json())
}

// suntingPaket adalah PATCH /api/subscriptions/packages/:id, terutama
// untuk mengaktifkan dan menonaktifkan paket lewat statusAktif (alias
// aktif). Field definisi lain boleh ikut disunting; saldo pelanggan
// yang sudah terbeli tidak berubah.
func suntingPaket(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req struct {
		NamaPaket       *string  `json:"namaPaket"`
		HargaPaket      *int64   `json:"hargaPaket"`
		NilaiSaldo      *int64   `json:"nilaiSaldo"`
		KuotaKg         *float64 `json:"kuotaKg"`
		MasaBerlakuHari *int     `json:"masaBerlakuHari"`
		StatusAktif     *bool    `json:"statusAktif"`
		Aktif           *bool    `json:"aktif"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var p paket
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx, `
			SELECT id, nama_paket, harga_paket, nilai_saldo, kuota_kg,
			       masa_berlaku_hari, aktif
			FROM paket_langganan WHERE id = $1 FOR UPDATE`, id).
			Scan(&p.ID, &p.Nama, &p.Harga, &p.NilaiSaldo, &p.KuotaKg,
				&p.MasaBerlakuHari, &p.Aktif)
		if errors.Is(err, sql.ErrNoRows) {
			return core.TidakDitemukan("paket langganan")
		}
		if err != nil {
			return err
		}
		if req.NamaPaket != nil {
			p.Nama = strings.TrimSpace(*req.NamaPaket)
		}
		if req.HargaPaket != nil {
			p.Harga = *req.HargaPaket
		}
		if req.NilaiSaldo != nil {
			p.NilaiSaldo = *req.NilaiSaldo
		}
		if req.KuotaKg != nil {
			p.KuotaKg = *req.KuotaKg
		}
		if req.MasaBerlakuHari != nil {
			p.MasaBerlakuHari = *req.MasaBerlakuHari
		}
		if req.StatusAktif != nil {
			p.Aktif = *req.StatusAktif
		}
		if req.Aktif != nil {
			p.Aktif = *req.Aktif
		}
		if p.Nama == "" || p.Harga <= 0 || p.MasaBerlakuHari <= 0 ||
			p.NilaiSaldo < 0 || p.KuotaKg < 0 ||
			(p.NilaiSaldo <= 0 && p.KuotaKg <= 0) {
			return core.Validasi("namaPaket, hargaPaket positif, masaBerlakuHari positif, dan nilaiSaldo atau kuotaKg wajib diisi")
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE paket_langganan SET nama_paket = $2, harga_paket = $3,
				nilai_saldo = $4, kuota_kg = $5, masa_berlaku_hari = $6,
				aktif = $7
			WHERE id = $1`, id, p.Nama, p.Harga, p.NilaiSaldo, p.KuotaKg,
			p.MasaBerlakuHari, p.Aktif)
		return err
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, p.json())
}

func topup(app *core.App, c echo.Context) error {
	var req struct {
		CustomerID       int64            `json:"customerId"`
		PelangganID      int64            `json:"pelangganId"`
		PackageID        int64            `json:"packageId"`
		PaketID          int64            `json:"paketId"`
		Paket            *permintaanPaket `json:"paket"`
		MetodePembayaran string           `json:"metodePembayaran"`
		Metode           string           `json:"metode"`
		JumlahBayar      *int64           `json:"jumlahBayar"`
		NamaPengirim     string           `json:"namaPengirim"`
		BankPengirim     string           `json:"bankPengirim"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	pelangganID := req.CustomerID
	if pelangganID == 0 {
		pelangganID = req.PelangganID
	}
	paketID := req.PackageID
	if paketID == 0 {
		paketID = req.PaketID
	}
	if pelangganID <= 0 || (paketID <= 0 && req.Paket == nil) {
		return core.TulisGalat(c, core.Validasi("customerId dan packageId atau paket wajib diisi"))
	}
	metode := strings.ToUpper(strings.TrimSpace(req.MetodePembayaran))
	if metode == "" {
		metode = strings.ToUpper(strings.TrimSpace(req.Metode))
	}
	if metode == "" {
		metode = "TUNAI"
	}
	switch metode {
	case "TUNAI", "TRANSFER", "QRIS":
	default:
		return core.TulisGalat(c, core.Validasi(
			"metodePembayaran harus TUNAI, TRANSFER, atau QRIS"))
	}
	namaPengirim := strings.TrimSpace(req.NamaPengirim)
	bankPengirim := strings.TrimSpace(req.BankPengirim)
	if metode == "TRANSFER" && (namaPengirim == "" || bankPengirim == "") {
		return core.TulisGalat(c, core.Validasi(
			"namaPengirim dan bankPengirim wajib dicatat untuk transfer"))
	}
	if req.JumlahBayar != nil && *req.JumlahBayar <= 0 {
		return core.TulisGalat(c, core.Validasi("jumlahBayar harus lebih dari 0"))
	}
	ctx := c.Request().Context()
	pegawaiID := core.PegawaiMasuk(c).ID
	var hasil map[string]any
	err := app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var ada bool
		if err := tx.QueryRowContext(ctx,
			`SELECT EXISTS(SELECT 1 FROM pelanggan WHERE id = $1)`, pelangganID).Scan(&ada); err != nil {
			return err
		}
		if !ada {
			return core.TidakDitemukan("pelanggan")
		}
		var p paket
		if req.Paket != nil {
			var err error
			p, err = simpanPaket(c, tx, *req.Paket)
			if err != nil {
				return err
			}
		} else {
			err := tx.QueryRowContext(ctx, `
				SELECT id, nama_paket, harga_paket, nilai_saldo, kuota_kg, masa_berlaku_hari, aktif
				FROM paket_langganan WHERE id = $1`, paketID).
				Scan(&p.ID, &p.Nama, &p.Harga, &p.NilaiSaldo, &p.KuotaKg, &p.MasaBerlakuHari, &p.Aktif)
			if errors.Is(err, sql.ErrNoRows) {
				return core.TidakDitemukan("paket langganan")
			}
			if err != nil {
				return err
			}
			if !p.Aktif {
				return core.Validasi("paket langganan tidak aktif")
			}
		}
		jumlahBayar := p.Harga
		if req.JumlahBayar != nil {
			jumlahBayar = *req.JumlahBayar
		}
		mulai := core.TanggalHariIniWIB()
		berakhir := mulai.AddDate(0, 0, p.MasaBerlakuHari)
		var saldoID int64
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO saldo_pelanggan (pelanggan_id, paket_langganan_id, sisa_kuota_kg,
				sisa_saldo, tanggal_mulai, tanggal_berakhir)
			VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
			pelangganID, p.ID, p.KuotaKg, p.NilaiSaldo, mulai.Format("2006-01-02"),
			berakhir.Format("2006-01-02")).Scan(&saldoID); err != nil {
			return err
		}
		keterangan := "Pembelian " + p.Nama + " via " + metode
		if namaPengirim != "" {
			keterangan += " dari " + namaPengirim
			if bankPengirim != "" {
				keterangan += " (" + bankPengirim + ")"
			}
		}
		var mutasiID int64
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis, perubahan_saldo,
				perubahan_kuota_kg, keterangan, metode_pembayaran, jumlah_bayar,
				pegawai_id)
			VALUES ($1, 'PEMBELIAN', $2, $3, $4, $5, $6, $7)
			RETURNING id`,
			saldoID, p.NilaiSaldo, p.KuotaKg, keterangan, metode, jumlahBayar,
			pegawaiID).Scan(&mutasiID); err != nil {
			return err
		}
		hasil = map[string]any{
			"idSaldo": saldoID, "idMutasi": mutasiID, "idPelanggan": pelangganID,
			"paket": p.json(), "sisaSaldo": p.NilaiSaldo, "sisaKuotaKg": p.KuotaKg,
			"tanggalMulai":     mulai.Format("2006-01-02"),
			"tanggalBerakhir":  berakhir.Format("2006-01-02"),
			"metodePembayaran": metode, "jumlahBayar": jumlahBayar,
			"namaPengirim": namaPengirim, "bankPengirim": bankPengirim,
			"idPegawai": pegawaiID,
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, hasil)
}

func saldoPelanggan(app *core.App, c echo.Context) error {
	pelangganID, err := core.IDParam(c, "customerId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var namaPelanggan, telepon string
	err = app.DB.QueryRowContext(ctx,
		`SELECT nama, nomor_telepon FROM pelanggan WHERE id = $1`, pelangganID).
		Scan(&namaPelanggan, &telepon)
	if errors.Is(err, sql.ErrNoRows) {
		return core.TulisGalat(c, core.TidakDitemukan("pelanggan"))
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	rows, err := app.DB.QueryContext(ctx, `
		SELECT s.id, s.paket_langganan_id, p.nama_paket, s.sisa_saldo, s.sisa_kuota_kg,
		       s.tanggal_mulai, s.tanggal_berakhir
		FROM saldo_pelanggan s JOIN paket_langganan p ON p.id = s.paket_langganan_id
		WHERE s.pelanggan_id = $1 ORDER BY s.tanggal_berakhir`, pelangganID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	var totalSaldo int64
	var totalKuota float64
	for rows.Next() {
		var id, paketID, sisaSaldo int64
		var nama string
		var kuota float64
		var mulai, berakhir time.Time
		if err := rows.Scan(&id, &paketID, &nama, &sisaSaldo, &kuota, &mulai, &berakhir); err != nil {
			return core.TulisGalat(c, err)
		}
		berlaku := !core.TanggalHariIniWIB().After(core.TanggalSaja(berakhir))
		if berlaku {
			totalSaldo += sisaSaldo
			totalKuota += kuota
		}
		daftar = append(daftar, map[string]any{
			"idSaldo": id, "idPaket": paketID, "namaPaket": nama,
			"sisaSaldo": sisaSaldo, "sisaKuotaKg": kuota,
			"tanggalMulai":    mulai.In(core.WIB).Format("2006-01-02"),
			"tanggalBerakhir": berakhir.In(core.WIB).Format("2006-01-02"),
			"masihBerlaku":    berlaku,
		})
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	mutasiRows, err := app.DB.QueryContext(ctx, `
		SELECT m.id, m.saldo_pelanggan_id, m.jenis, m.perubahan_saldo,
		       m.perubahan_kuota_kg, m.keterangan, m.dibuat_pada,
		       COALESCE(m.metode_pembayaran, ''), COALESCE(m.jumlah_bayar, 0),
		       m.pegawai_id, COALESCE(pg.nama, '')
		FROM mutasi_saldo m
		JOIN saldo_pelanggan s ON s.id = m.saldo_pelanggan_id
		LEFT JOIN pegawai pg ON pg.id = m.pegawai_id
		WHERE s.pelanggan_id = $1 ORDER BY m.dibuat_pada DESC, m.id DESC LIMIT 100`,
		pelangganID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer mutasiRows.Close()
	mutasi := []map[string]any{}
	for mutasiRows.Next() {
		var id, saldoID, perubahanSaldo, jumlahBayar int64
		var jenis, keterangan, metode, namaPegawai string
		var perubahanKuota float64
		var dibuat time.Time
		var pegawaiID sql.NullInt64
		if err := mutasiRows.Scan(&id, &saldoID, &jenis, &perubahanSaldo,
			&perubahanKuota, &keterangan, &dibuat, &metode, &jumlahBayar,
			&pegawaiID, &namaPegawai); err != nil {
			return core.TulisGalat(c, err)
		}
		item := map[string]any{
			"idMutasi": id, "idSaldo": saldoID, "jenis": jenis,
			"perubahanSaldo": perubahanSaldo, "perubahanKuotaKg": perubahanKuota,
			"keterangan": keterangan, "dibuatPada": core.WaktuJSON(dibuat),
			"metodePembayaran": metode, "jumlahBayar": jumlahBayar,
			"namaPegawai": namaPegawai,
		}
		if pegawaiID.Valid {
			item["idPegawai"] = pegawaiID.Int64
		} else {
			item["idPegawai"] = nil
		}
		mutasi = append(mutasi, item)
	}
	if err := mutasiRows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"idPelanggan": pelangganID, "namaPelanggan": namaPelanggan,
		"nomorTelepon": telepon, "totalSisaSaldo": totalSaldo,
		"totalSisaKuotaKg": totalKuota, "data": daftar, "mutasi": mutasi,
	})
}

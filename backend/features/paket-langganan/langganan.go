// Package paketlangganan adalah modul fitur Paket Langganan dan Saldo
// Pelanggan (FR-SAL-01 sampai FR-SAL-03). Endpoint Bab 7 hanya topup,
// jadi definisi paket dapat dikirim sekalian di badan topup atau lewat
// endpoint tambahan daftar dan buat paket untuk kebutuhan frontend.
package paketlangganan

import (
	"database/sql"
	"errors"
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
	masuk.POST("/api/subscriptions/topup", func(c echo.Context) error { return topup(app, c) })
	// Tambahan di luar Tabel 7.2 untuk layar manajemen paket.
	masuk.GET("/api/subscriptions/packages", func(c echo.Context) error { return daftarPaket(app, c) })
	masuk.POST("/api/subscriptions/packages", func(c echo.Context) error { return buatPaket(app, c) }, app.WajibPengelola)
	masuk.GET("/api/subscriptions/:customerId", func(c echo.Context) error { return saldoPelanggan(app, c) })
}

func daftarPaket(app *core.App, c echo.Context) error {
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT id, nama_paket, harga_paket, nilai_saldo, kuota_kg, masa_berlaku_hari, aktif
		FROM paket_langganan ORDER BY harga_paket`)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var p paket
		if err := rows.Scan(&p.ID, &p.Nama, &p.Harga, &p.NilaiSaldo, &p.KuotaKg, &p.MasaBerlakuHari, &p.Aktif); err != nil {
			return core.TulisGalat(c, err)
		}
		daftar = append(daftar, p.json())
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

func topup(app *core.App, c echo.Context) error {
	var req struct {
		CustomerID  int64            `json:"customerId"`
		PelangganID int64            `json:"pelangganId"`
		PackageID   int64            `json:"packageId"`
		PaketID     int64            `json:"paketId"`
		Paket       *permintaanPaket `json:"paket"`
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
	ctx := c.Request().Context()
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
		mulai := core.TanggalHariIniWIB()
		berakhir := mulai.AddDate(0, 0, p.MasaBerlakuHari)
		var saldoID int64
		if err := tx.QueryRowContext(ctx, `
			INSERT INTO saldo_pelanggan (pelanggan_id, paket_langganan_id, sisa_kuota_kg,
				sisa_saldo, tanggal_mulai, tanggal_berakhir)
			VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
			pelangganID, p.ID, p.KuotaKg, p.NilaiSaldo, mulai, berakhir).Scan(&saldoID); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis, perubahan_saldo,
				perubahan_kuota_kg, keterangan)
			VALUES ($1, 'PEMBELIAN', $2, $3, $4)`,
			saldoID, p.NilaiSaldo, p.KuotaKg, "Pembelian "+p.Nama); err != nil {
			return err
		}
		hasil = map[string]any{
			"idSaldo": saldoID, "idPelanggan": pelangganID,
			"paket": p.json(), "sisaSaldo": p.NilaiSaldo, "sisaKuotaKg": p.KuotaKg,
			"tanggalMulai":    mulai.Format("2006-01-02"),
			"tanggalBerakhir": berakhir.Format("2006-01-02"),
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
	rows, err := app.DB.QueryContext(ctx, `
		SELECT s.id, p.nama_paket, s.sisa_saldo, s.sisa_kuota_kg,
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
		var id, sisaSaldo int64
		var nama string
		var kuota float64
		var mulai, berakhir time.Time
		if err := rows.Scan(&id, &nama, &sisaSaldo, &kuota, &mulai, &berakhir); err != nil {
			return core.TulisGalat(c, err)
		}
		berlaku := !core.TanggalHariIniWIB().After(core.TanggalSaja(berakhir))
		if berlaku {
			totalSaldo += sisaSaldo
			totalKuota += kuota
		}
		daftar = append(daftar, map[string]any{
			"idSaldo": id, "namaPaket": nama, "sisaSaldo": sisaSaldo,
			"sisaKuotaKg": kuota, "tanggalMulai": mulai.In(core.WIB).Format("2006-01-02"),
			"tanggalBerakhir": berakhir.In(core.WIB).Format("2006-01-02"),
			"masihBerlaku":    berlaku,
		})
	}
	mutasiRows, err := app.DB.QueryContext(ctx, `
		SELECT m.id, m.jenis, m.perubahan_saldo, m.perubahan_kuota_kg, m.keterangan, m.dibuat_pada
		FROM mutasi_saldo m JOIN saldo_pelanggan s ON s.id = m.saldo_pelanggan_id
		WHERE s.pelanggan_id = $1 ORDER BY m.dibuat_pada DESC LIMIT 100`, pelangganID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer mutasiRows.Close()
	mutasi := []map[string]any{}
	for mutasiRows.Next() {
		var id, perubahanSaldo int64
		var jenis, keterangan string
		var perubahanKuota float64
		var dibuat time.Time
		if err := mutasiRows.Scan(&id, &jenis, &perubahanSaldo, &perubahanKuota, &keterangan, &dibuat); err != nil {
			return core.TulisGalat(c, err)
		}
		mutasi = append(mutasi, map[string]any{
			"idMutasi": id, "jenis": jenis, "perubahanSaldo": perubahanSaldo,
			"perubahanKuotaKg": perubahanKuota, "keterangan": keterangan,
			"dibuatPada": core.WaktuJSON(dibuat),
		})
	}
	return c.JSON(http.StatusOK, map[string]any{
		"idPelanggan": pelangganID, "totalSisaSaldo": totalSaldo,
		"totalSisaKuotaKg": totalKuota, "data": daftar, "mutasi": mutasi,
	})
}

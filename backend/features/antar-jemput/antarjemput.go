// Package antarjemput adalah modul fitur Antar Jemput (FR-DLV-01 dan
// FR-DLV-02). Ongkos ditambahkan ke total transaksi yang belum lunas,
// pembaruan status menyiapkan pesan WhatsApp (batasan C2).
package antarjemput

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
	notifikasiwhatsapp "wangikiloan/backend/features/notifikasi-whatsapp"
)

type permintaanJadwal struct {
	Jenis       string `json:"jenis"`
	Alamat      string `json:"alamat"`
	AlamatID    *int64 `json:"alamatId"`
	WaktuJadwal string `json:"waktuJadwal"`
	Ongkos      int64  `json:"ongkos"`
	KurirID     *int64 `json:"kurirId"`
}

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.POST("/api/transactions/:id/delivery", func(c echo.Context) error { return buat(app, c) })
	masuk.PATCH("/api/transactions/:id/delivery/status", func(c echo.Context) error { return ubahStatus(app, c) })
	app.DaftarkanAlamat(e)
}

func buat(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req permintaanJadwal
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	if req.Ongkos < 0 {
		return core.TulisGalat(c, core.Validasi("ongkos tidak boleh negatif"))
	}
	ctx := c.Request().Context()
	var hasil map[string]any
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var total, terbayar int64
		var status string
		err := tx.QueryRowContext(ctx, `
			SELECT total_harga, status_transaksi,
			       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = transaksi.id), 0)
			FROM transaksi WHERE id = $1 FOR UPDATE`, id).Scan(&total, &status, &terbayar)
		if err == sql.ErrNoRows {
			return core.TidakDitemukan("transaksi")
		}
		if err != nil {
			return err
		}
		if status == "DIBATALKAN" || status == "SUDAH_DIAMBIL" {
			return core.Validasi("transaksi berstatus %s tidak dapat dijadwalkan antar jemput", status)
		}
		if terbayar >= total && req.Ongkos > 0 {
			return core.Validasi("transaksi sudah lunas, ongkos antar jemput tidak dapat ditambahkan")
		}
		// Pakai penyimpan bersama dari core lewat struktur yang sama.
		if err := simpan(app, ctx, tx, id, req); err != nil {
			return err
		}
		totalBaru := total + req.Ongkos
		statusPembayaran := "BELUM_LUNAS"
		if terbayar > 0 {
			statusPembayaran = "DP"
		}
		if terbayar >= totalBaru {
			statusPembayaran = "LUNAS"
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE transaksi SET ongkos_antar_jemput = ongkos_antar_jemput + $2,
				total_harga = $3, status_pembayaran = $4, diperbarui_pada = now()
			WHERE id = $1`, id, req.Ongkos, totalBaru, statusPembayaran); err != nil {
			return err
		}
		hasil = map[string]any{
			"idTransaksi": id, "jenis": req.Jenis, "alamat": req.Alamat,
			"waktuJadwal": req.WaktuJadwal, "ongkos": req.Ongkos,
			"statusJadwal": "TERJADWAL", "totalHarga": totalBaru,
			"sisaTagihan": totalBaru - terbayar, "alamatId": req.AlamatID,
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, hasil)
}

func simpan(app *core.App, ctx context.Context, tx *sql.Tx, transaksiID int64, req permintaanJadwal) error {
	if req.Jenis != "PENJEMPUTAN" && req.Jenis != "PENGANTARAN" {
		return core.Validasi("jenis antar jemput harus PENJEMPUTAN atau PENGANTARAN")
	}
	waktu, err := time.Parse(time.RFC3339, req.WaktuJadwal)
	if err != nil {
		return core.Validasi("waktuJadwal harus format RFC3339, misalnya 2026-12-20T09:00:00+07:00")
	}
	var kurirID any
	if req.KurirID != nil {
		kurirID = *req.KurirID
	}
	var cabangID sql.NullInt64
	_ = tx.QueryRowContext(ctx, `SELECT cabang_id FROM transaksi WHERE id=$1`, transaksiID).Scan(&cabangID)
	asal, desaAsal := "", ""
	if cabangID.Valid {
		asal, desaAsal = app.SnapshotCabang(ctx, cabangID.Int64)
	}
	tujuan, desaTujuan := req.Alamat, ""
	if req.AlamatID != nil {
		teks, desa, err := app.SnapshotAlamat(ctx, *req.AlamatID)
		if err != nil {
			return core.Validasi("alamatId tidak ditemukan")
		}
		tujuan, desaTujuan = teks, desa
	}
	if req.Jenis == "PENJEMPUTAN" {
		asal, tujuan = tujuan, asal
		desaAsal, desaTujuan = desaTujuan, desaAsal
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO jadwal_antar_jemput (transaksi_id, kurir_id, jenis, alamat, waktu_jadwal, ongkos,
			alamat_pelanggan_id, alamat_asal, desa_asal_kode, alamat_tujuan, desa_tujuan_kode)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,''),$10,NULLIF($11,''))`,
		transaksiID, kurirID, req.Jenis, req.Alamat, waktu, req.Ongkos,
		req.AlamatID, asal, desaAsal, tujuan, desaTujuan)
	return err
}

func ubahStatus(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req struct {
		JadwalID     *int64 `json:"jadwalId"`
		StatusJadwal string `json:"statusJadwal"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	switch req.StatusJadwal {
	case "TERJADWAL", "DALAM_PERJALANAN", "SELESAI", "DIBATALKAN":
	default:
		return core.TulisGalat(c, core.Validasi("statusJadwal tidak dikenal: %s", req.StatusJadwal))
	}
	ctx := c.Request().Context()
	var jadwalID int64
	if req.JadwalID != nil {
		err = app.DB.QueryRowContext(ctx, `
			UPDATE jadwal_antar_jemput SET status_jadwal = $3
			WHERE id = $1 AND transaksi_id = $2 RETURNING id`,
			*req.JadwalID, id, req.StatusJadwal).Scan(&jadwalID)
	} else {
		// Tanpa jadwalId, yang diperbarui jadwal terakhir transaksi ini.
		err = app.DB.QueryRowContext(ctx, `
			UPDATE jadwal_antar_jemput SET status_jadwal = $2
			WHERE id = (SELECT id FROM jadwal_antar_jemput
			            WHERE transaksi_id = $1 ORDER BY id DESC LIMIT 1)
			RETURNING id`, id, req.StatusJadwal).Scan(&jadwalID)
	}
	if err == sql.ErrNoRows {
		return core.TulisGalat(c, core.TidakDitemukan("jadwal antar jemput"))
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	hasil := map[string]any{
		"idTransaksi": id, "idJadwal": jadwalID, "statusJadwal": req.StatusJadwal,
	}
	// C2: siapkan pesan WhatsApp untuk pelanggan.
	if pesan, err := notifikasiwhatsapp.SiapkanPesan(app, c, id); err == nil {
		hasil["whatsapp"] = pesan
	}
	return c.JSON(http.StatusOK, hasil)
}

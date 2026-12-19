// Package programloyalitas adalah modul fitur Program Loyalitas
// (FR-LOY-01 dan FR-LOY-02): 1 poin per Rp10.000 pembayaran lunas,
// 1 poin ditukar Rp100 paling banyak 50% total.
package programloyalitas

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/loyalty/:customerId", func(c echo.Context) error { return saldo(app, c) })
	masuk.POST("/api/loyalty/redeem", func(c echo.Context) error { return tukar(app, c) })
}

func saldo(app *core.App, c echo.Context) error {
	pelangganID, err := core.IDParam(c, "customerId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var ada bool
	if err := app.DB.QueryRowContext(ctx,
		`SELECT EXISTS(SELECT 1 FROM pelanggan WHERE id = $1)`, pelangganID).Scan(&ada); err != nil {
		return core.TulisGalat(c, err)
	}
	if !ada {
		return core.TulisGalat(c, core.TidakDitemukan("pelanggan"))
	}
	saldoPoin, err := core.SaldoPoin(ctx, app.DB, pelangganID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	rows, err := app.DB.QueryContext(ctx, `
		SELECT id, transaksi_id, jenis, jumlah_poin, tanggal_perolehan
		FROM poin_loyalitas WHERE pelanggan_id = $1
		ORDER BY tanggal_perolehan DESC, id DESC LIMIT 100`, pelangganID)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	riwayat := []map[string]any{}
	for rows.Next() {
		var id int64
		var transaksiID sql.NullInt64
		var jenis string
		var jumlah int
		var tanggal time.Time
		if err := rows.Scan(&id, &transaksiID, &jenis, &jumlah, &tanggal); err != nil {
			return core.TulisGalat(c, err)
		}
		item := map[string]any{
			"idPoin": id, "jenis": jenis, "jumlahPoin": jumlah,
			"tanggal": tanggal.In(core.WIB).Format("2006-01-02"),
		}
		if transaksiID.Valid {
			item["idTransaksi"] = transaksiID.Int64
		}
		riwayat = append(riwayat, item)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"idPelanggan": pelangganID, "saldoPoin": saldoPoin,
		"nilaiTukar": core.NilaiTukarPoin(saldoPoin), "riwayat": riwayat,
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

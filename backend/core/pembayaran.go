package core

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	configloader "wangikiloan/backend/config-loader"
)

// DaftarkanPembayaran memasang endpoint pencatatan pembayaran. Metode dan
// skema yang diterima mengikuti konfigurasi produk: tunai selalu aktif,
// transfer dan QRIS mengikuti fiturnya, potong saldo mengikuti fitur paket
// langganan, dan skema utama mengikuti grup XOR.
func (a *App) DaftarkanPembayaran(e *echo.Echo) {
	masuk := e.Group("", a.WajibMasuk)
	masuk.POST("/api/transactions/:id/payments", a.catatPembayaran, a.WajibMenuAny("ubah", "transaksi", "pengambilan"))
}

type permintaanPembayaran struct {
	Metode       string `json:"metode"`
	Skema        string `json:"skema"`
	JumlahBayar  int64  `json:"jumlahBayar"`
	UangDiterima *int64 `json:"uangDiterima"`
	NamaPengirim string `json:"namaPengirim"`
	BankPengirim string `json:"bankPengirim"`
	SaldoID      *int64 `json:"saldoId"`
	LampiranID   *int64 `json:"lampiranId"`
}

func (a *App) daftarPembayaran(ctx context.Context, transaksiID int64) ([]map[string]any, error) {
	rows, err := a.DB.QueryContext(ctx, `
		SELECT id, tanggal_bayar, jumlah_bayar, uang_diterima, kembalian,
		       nama_pengirim, bank_pengirim, metode, skema, status_pembayaran, lampiran_id
		FROM pembayaran WHERE transaksi_id = $1 ORDER BY tanggal_bayar, id`, transaksiID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		var id, jumlah int64
		var tanggal time.Time
		var diterima, kembalian sql.NullInt64
		var namaPengirim, bank, metode, skema, status string
		var lampiranID sql.NullInt64
		if err := rows.Scan(&id, &tanggal, &jumlah, &diterima, &kembalian,
			&namaPengirim, &bank, &metode, &skema, &status, &lampiranID); err != nil {
			return nil, err
		}
		item := map[string]any{
			"idPembayaran": id, "tanggalBayar": WaktuJSON(tanggal),
			"jumlahBayar": jumlah, "metode": metode, "skema": skema,
			"statusPembayaran": status,
		}
		if diterima.Valid {
			item["uangDiterima"] = diterima.Int64
		}
		if kembalian.Valid {
			item["kembalian"] = kembalian.Int64
		}
		if namaPengirim != "" {
			item["namaPengirim"] = namaPengirim
		}
		if bank != "" {
			item["bankPengirim"] = bank
		}
		if lampiranID.Valid {
			item["lampiranId"] = lampiranID.Int64
		} else {
			item["lampiranId"] = nil
		}
		daftar = append(daftar, item)
	}
	return daftar, rows.Err()
}

func (a *App) catatPembayaran(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var req permintaanPembayaran
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	if req.Metode == "" {
		req.Metode = "TUNAI"
	}
	// Gating metode pembayaran menurut konfigurasi.
	switch req.Metode {
	case "TUNAI":
	case "TRANSFER":
		if !a.Config.Aktif(configloader.FiturTransfer) {
			return TulisGalat(c, Validasi("pembayaran transfer tidak aktif pada konfigurasi ini"))
		}
	case "QRIS":
		if !a.Config.Aktif(configloader.FiturQris) {
			return TulisGalat(c, Validasi("pembayaran QRIS tidak aktif pada konfigurasi ini"))
		}
	case "SALDO":
		if !a.Config.Aktif(configloader.FiturPaketLangganan) {
			return TulisGalat(c, Validasi("potong saldo tidak aktif pada konfigurasi ini"))
		}
		req.Skema = configloader.SkemaPotongSaldo
	default:
		return TulisGalat(c, Validasi("metode pembayaran tidak dikenal: %s", req.Metode))
	}
	if req.Skema == "" {
		req.Skema = a.Config.SkemaPembayaran()
	}
	if req.Skema == configloader.SkemaPotongSaldo && req.Metode != "SALDO" {
		return TulisGalat(c, Validasi("skema POTONG_SALDO hanya untuk metode SALDO"))
	}
	// Di produk DP dan pelunasan, pelanggan yang belum pernah membayar
	// tetap boleh melunasi penuh sekali bayar, misalnya saat pengambilan.
	// Skema BAYAR_LUNAS diterima sebagai pelunasan penuh, bukan DP.
	pelunasanPenuh := req.Skema == configloader.SkemaBayarLunas &&
		a.Config.SkemaPembayaran() == configloader.SkemaDPDanPelunasan
	if req.Skema != configloader.SkemaPotongSaldo && req.Skema != a.Config.SkemaPembayaran() && !pelunasanPenuh {
		return TulisGalat(c, Validasi("skema pembayaran produk ini adalah %s", a.Config.SkemaPembayaran()))
	}
	if req.Metode == "TRANSFER" && (req.NamaPengirim == "" || req.BankPengirim == "") {
		return TulisGalat(c, Validasi("nama pengirim dan bank pengirim wajib dicatat untuk transfer"))
	}

	pegawai := PegawaiMasuk(c)
	ctx := c.Request().Context()
	var hasil map[string]any
	err = a.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		t, err := a.ambilTransaksi(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := a.PeriksaCabangTransaksi(c, t); err != nil {
			return err
		}
		if t.StatusTransaksi == "DIBATALKAN" {
			return Validasi("transaksi yang dibatalkan tidak dapat dibayar")
		}
		sisa := t.sisaTagihan()
		if sisa <= 0 {
			return Validasi("tagihan transaksi ini sudah lunas")
		}
		jumlah := req.JumlahBayar
		if jumlah == 0 && req.Skema == configloader.SkemaBayarLunas {
			jumlah = sisa
		}
		if jumlah <= 0 {
			return Validasi("jumlahBayar harus lebih dari 0")
		}

		// Aturan skema (Bab 3.3, FR-PAY-02, FR-DP-01, FR-SAL-03).
		switch req.Skema {
		case configloader.SkemaBayarLunas:
			if jumlah < sisa {
				return Validasi("pembayaran lunas harus mencakup seluruh sisa tagihan %s", FormatRupiah(sisa))
			}
			jumlah = sisa
		case configloader.SkemaDPDanPelunasan:
			// Pembayaran pertama yang menutup seluruh sisa adalah
			// pelunasan penuh sekali bayar, bukan DP, jadi diterima.
			// DP sebagian tetap harus kurang dari total karena jumlah
			// di bawah sisa tidak menutup tagihan.
			if jumlah > sisa {
				jumlah = sisa
			}
		case configloader.SkemaPotongSaldo:
			if jumlah > sisa {
				jumlah = sisa
			}
		}

		var uangDiterima, kembalian any
		if req.Metode == "TUNAI" {
			diterima := jumlah
			if req.UangDiterima != nil {
				diterima = *req.UangDiterima
			}
			if diterima < jumlah {
				return Validasi("uang yang diterima kurang dari jumlah pembayaran")
			}
			uangDiterima = diterima
			kembalian = diterima - jumlah
		}

		// Potong saldo atau kuota pelanggan (FR-SAL-03).
		var saldoID any
		if req.Metode == "SALDO" {
			sid, err := a.potongSaldo(ctx, tx, t, jumlah, req.SaldoID)
			if err != nil {
				return err
			}
			saldoID = sid
		}

		terbayarBaru := t.TotalTerbayar + jumlah
		statusBaru := "DP"
		if terbayarBaru >= t.TotalHarga {
			statusBaru = "LUNAS"
		}
		var pembayaranID int64
		var tanggalBayar time.Time
		err = tx.QueryRowContext(ctx, `
			INSERT INTO pembayaran (transaksi_id, pegawai_id, saldo_pelanggan_id,
				jumlah_bayar, uang_diterima, kembalian, nama_pengirim, bank_pengirim,
				metode, skema, status_pembayaran, lampiran_id)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
			RETURNING id, tanggal_bayar`,
			id, pegawai.ID, saldoID, jumlah, uangDiterima, kembalian,
			req.NamaPengirim, req.BankPengirim, req.Metode, req.Skema, statusBaru, req.LampiranID).
			Scan(&pembayaranID, &tanggalBayar)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE transaksi SET status_pembayaran = $2, diperbarui_pada = now()
			WHERE id = $1`, id, statusBaru); err != nil {
			return err
		}

		// Perolehan poin saat tagihan lunas (FR-LOY-01), sekali per transaksi.
		if statusBaru == "LUNAS" && a.Config.Aktif(configloader.FiturLoyalitas) {
			var sudahAda bool
			if err := tx.QueryRowContext(ctx, `
				SELECT EXISTS(SELECT 1 FROM poin_loyalitas
					WHERE transaksi_id = $1 AND jenis = 'PEROLEHAN')`, id).Scan(&sudahAda); err != nil {
				return err
			}
			if !sudahAda {
				if poin := PoinPerolehan(t.TotalHarga); poin > 0 {
					if _, err := tx.ExecContext(ctx, `
						INSERT INTO poin_loyalitas (pelanggan_id, transaksi_id, jenis, jumlah_poin)
						VALUES ($1, $2, 'PEROLEHAN', $3)`, t.PelangganID, id, poin); err != nil {
						return err
					}
				}
			}
		}

		sisaBaru := t.TotalHarga - terbayarBaru
		if sisaBaru < 0 {
			sisaBaru = 0
		}
		hasil = map[string]any{
			"idPembayaran":     pembayaranID,
			"idTransaksi":      id,
			"tanggalBayar":     WaktuJSON(tanggalBayar),
			"jumlahBayar":      jumlah,
			"metode":           req.Metode,
			"skema":            req.Skema,
			"totalTerbayar":    terbayarBaru,
			"sisaTagihan":      sisaBaru,
			"statusPembayaran": statusBaru,
		}
		if req.LampiranID != nil {
			hasil["lampiranId"] = *req.LampiranID
			_, _ = tx.ExecContext(ctx, `UPDATE lampiran SET pembayaran_id=$1 WHERE id=$2 AND jenis='BUKTI_BAYAR'`, pembayaranID, *req.LampiranID)
		} else {
			hasil["lampiranId"] = nil
		}
		if kembalian != nil {
			hasil["uangDiterima"] = uangDiterima
			hasil["kembalian"] = kembalian
		}
		return nil
	})
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, hasil)
}

// potongSaldo mengurangi saldo rupiah pelanggan, atau kuota kg bila paketnya
// berbasis kuota dan jumlah pembayaran menutup seluruh sisa tagihan.
func (a *App) potongSaldo(ctx context.Context, tx *sql.Tx, t transaksi, jumlah int64, saldoIDPilihan *int64) (int64, error) {
	syarat := "pelanggan_id = $1 AND tanggal_berakhir >= CURRENT_DATE"
	args := []any{t.PelangganID}
	if saldoIDPilihan != nil {
		syarat += " AND id = $2"
		args = append(args, *saldoIDPilihan)
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT id, sisa_saldo, sisa_kuota_kg FROM saldo_pelanggan
		WHERE `+syarat+`
		ORDER BY tanggal_berakhir, id FOR UPDATE`, args...)
	if err != nil {
		return 0, err
	}
	type calon struct {
		id    int64
		saldo int64
		kuota float64
	}
	var daftar []calon
	for rows.Next() {
		var cl calon
		if err := rows.Scan(&cl.id, &cl.saldo, &cl.kuota); err != nil {
			rows.Close()
			return 0, err
		}
		daftar = append(daftar, cl)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	if len(daftar) == 0 {
		return 0, Validasi("pelanggan tidak memiliki saldo langganan yang masih berlaku")
	}
	for _, cl := range daftar {
		if cl.saldo >= jumlah {
			if _, err := tx.ExecContext(ctx, `
				UPDATE saldo_pelanggan SET sisa_saldo = sisa_saldo - $2 WHERE id = $1`,
				cl.id, jumlah); err != nil {
				return 0, err
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis, perubahan_saldo, keterangan)
				VALUES ($1, 'PEMOTONGAN', $2, $3)`,
				cl.id, -jumlah, "Pembayaran transaksi "+t.NomorNota); err != nil {
				return 0, err
			}
			return cl.id, nil
		}
	}
	// Paket kuota: potong kg bila pembayaran menutup sisa tagihan.
	if jumlah == t.sisaTagihan() {
		var totalKg float64
		err := tx.QueryRowContext(ctx, `
			SELECT COALESCE(SUM(jumlah_kg), 0) FROM detail_transaksi
			WHERE transaksi_id = $1`, t.ID).Scan(&totalKg)
		if err != nil {
			return 0, err
		}
		for _, cl := range daftar {
			if totalKg > 0 && cl.kuota >= totalKg {
				if _, err := tx.ExecContext(ctx, `
					UPDATE saldo_pelanggan SET sisa_kuota_kg = sisa_kuota_kg - $2 WHERE id = $1`,
					cl.id, totalKg); err != nil {
					return 0, err
				}
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO mutasi_saldo (saldo_pelanggan_id, jenis, perubahan_kuota_kg, keterangan)
					VALUES ($1, 'PEMOTONGAN', $2, $3)`,
					cl.id, -totalKg, "Pembayaran kuota transaksi "+t.NomorNota); err != nil {
					return 0, err
				}
				return cl.id, nil
			}
		}
	}
	return 0, Validasi("saldo pelanggan tidak mencukupi untuk potongan %s", FormatRupiah(jumlah))
}

var _ = errors.Is

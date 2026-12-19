// Package notifikasiwhatsapp adalah modul fitur Notifikasi WhatsApp
// (FR-WA-01 dan FR-WA-02). Sesuai SRS sistem hanya menyiapkan draf pesan
// dan mencatat waktu kirim oleh pegawai, tidak mengirim otomatis dan
// tidak memakai kredensial WhatsApp apa pun. Pegawai mengirim satu klik
// lewat tautan wa.me yang dikembalikan endpoint ini.
package notifikasiwhatsapp

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

// SiapkanPesan membangun isi pesan dari templat pengaturan gerai.
func SiapkanPesan(app *core.App, c echo.Context, transaksiID int64) (map[string]any, error) {
	ctx := c.Request().Context()
	var nama, telepon, nomorNota, status string
	var token *string
	var totalHarga, terbayar int64
	var pelangganID int64
	err := app.DB.QueryRowContext(ctx, `
		SELECT p.id, p.nama, p.nomor_telepon, t.nomor_nota, t.status_transaksi,
		       t.token_pelacakan, t.total_harga,
		       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = t.id), 0)
		FROM transaksi t JOIN pelanggan p ON p.id = t.pelanggan_id
		WHERE t.id = $1`, transaksiID).
		Scan(&pelangganID, &nama, &telepon, &nomorNota, &status, &token, &totalHarga, &terbayar)
	if err != nil {
		return nil, core.TidakDitemukan("transaksi")
	}
	sisa := totalHarga - terbayar
	if sisa < 0 {
		sisa = 0
	}
	templat := app.PengaturanTeks(ctx, "whatsapp.templatSiapDiambil")
	batasHari := int(app.PengaturanAngka(ctx, "pengingat.batasHari"))
	if templat == "" {
		templat = "Halo {nama}, cucian Anda dengan nomor nota {nomorNota} sudah siap diambil. Sisa tagihan {sisaTagihan}. Lacak status cucian Anda di {tautanPelacakan}"
	}
	tautan := ""
	if token != nil && *token != "" {
		tautan = "/lacak/" + *token
	}
	pesan := strings.NewReplacer(
		"{nama}", nama,
		"{nomorNota}", nomorNota,
		"{sisaTagihan}", core.FormatRupiah(sisa),
		"{tautanPelacakan}", tautan,
		"{status}", status,
	).Replace(templat)

	// Catat pengiriman oleh pegawai (FR-WA-02, FR-RMD-02).
	sekarang := time.Now()
	if _, err := app.DB.ExecContext(ctx, `
		INSERT INTO pengingat_pelanggan (pelanggan_id, transaksi_id, batas_hari,
			tanggal_kirim, isi_pesan, status_kirim)
		VALUES ($1, $2, $3, $4, $5, true)`,
		pelangganID, transaksiID, batasHari, sekarang, pesan); err != nil {
		return nil, err
	}
	var pesanID int64
	_ = app.DB.QueryRowContext(ctx, `INSERT INTO pesan_whatsapp
		(transaksi_id,pelanggan_id,jenis,nomor_tujuan,isi,status,pegawai_id,terkirim_pada)
		VALUES($1,$2,'SIAP_DIAMBIL',$3,$4,'TERKIRIM',$5,$6) RETURNING id`,
		transaksiID, pelangganID, telepon, pesan, core.PegawaiMasuk(c).ID, sekarang).Scan(&pesanID)

	nomorWA := telepon
	if strings.HasPrefix(nomorWA, "0") {
		nomorWA = "62" + nomorWA[1:]
	}
	return map[string]any{
		"idPesan":         pesanID,
		"idTransaksi":     transaksiID,
		"namaPelanggan":   nama,
		"nomorTelepon":    telepon,
		"nomorNota":       nomorNota,
		"statusTransaksi": status,
		"sisaTagihan":     sisa,
		"tautanPelacakan": tautan,
		"pesan":           pesan,
		"tautanKirim":     fmt.Sprintf("https://wa.me/%s?text=%s", nomorWA, url.QueryEscape(pesan)),
		"waktuKirim":      core.WaktuJSON(sekarang),
		"catatan":         "Pesan disiapkan sistem dan dikirim pegawai satu klik, bukan kirim otomatis.",
	}, nil
}

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/notifications/whatsapp", func(c echo.Context) error {
		rows, err := app.DB.QueryContext(c.Request().Context(), `SELECT id,transaksi_id,pelanggan_id,jenis,
			nomor_tujuan,isi,status,dibuat_pada,terkirim_pada FROM pesan_whatsapp ORDER BY id DESC LIMIT 100`)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		defer rows.Close()
		data := []map[string]any{}
		for rows.Next() {
			var id int64
			var trx, plg *int64
			var jenis, tujuan, isi, status string
			var dibuat time.Time
			var terkirim *time.Time
			if err := rows.Scan(&id, &trx, &plg, &jenis, &tujuan, &isi, &status, &dibuat, &terkirim); err != nil {
				return core.TulisGalat(c, err)
			}
			var terkirimAny any
			if terkirim != nil {
				terkirimAny = core.WaktuJSON(*terkirim)
			}
			data = append(data, map[string]any{"idPesan": id, "idTransaksi": trx, "idPelanggan": plg,
				"jenis": jenis, "nomorTujuan": tujuan, "isi": isi, "status": status,
				"dibuatPada": core.WaktuJSON(dibuat), "terkirimPada": terkirimAny})
		}
		return c.JSON(http.StatusOK, map[string]any{"data": data})
	})
	masuk.POST("/api/notifications/whatsapp/prepare", func(c echo.Context) error {
		var req struct {
			TransaksiID   int64 `json:"transaksiId"`
			TransactionID int64 `json:"transactionId"`
		}
		if err := core.BindJSON(c, &req); err != nil {
			return core.TulisGalat(c, err)
		}
		id := req.TransaksiID
		if id == 0 {
			id = req.TransactionID
		}
		if id <= 0 {
			return core.TulisGalat(c, core.Validasi("transaksiId wajib diisi"))
		}
		hasil, err := SiapkanPesan(app, c, id)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		return c.JSON(http.StatusOK, hasil)
	})
}

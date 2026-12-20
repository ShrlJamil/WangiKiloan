// Package pengingatpelanggan adalah modul fitur Pengingat Pelanggan
// (FR-RMD-01 dan FR-RMD-02): daftar cucian SIAP_DIAMBIL yang belum diambil
// melewati batas hari, bawaan 3 hari dari pengaturan gerai.
package pengingatpelanggan

import (
	"database/sql"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/reminders", func(c echo.Context) error { return daftar(app, c) },
		app.WajibMenu("pengingat", "baca"))
}

// daftar berisi tagihan dan status pembayaran tiap transaksi beserta
// ringkasan agregat. Filter: batasHari, q (nama/telepon/nomor nota),
// statusPembayaran, sudahDiingatkan (true/false), cabangId.
func daftar(app *core.App, c echo.Context) error {
	ctx := c.Request().Context()
	batasHari := int(app.PengaturanAngka(ctx, "pengingat.batasHari"))
	if batasHari <= 0 {
		batasHari = 3
	}
	if s := c.QueryParam("batasHari"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n <= 0 {
			return core.TulisGalat(c, core.Validasi("batasHari harus bilangan positif"))
		}
		batasHari = n
	}
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	statusPembayaran := strings.ToUpper(strings.TrimSpace(c.QueryParam("statusPembayaran")))
	if statusPembayaran != "" && statusPembayaran != "BELUM_LUNAS" &&
		statusPembayaran != "DP" && statusPembayaran != "LUNAS" {
		return core.TulisGalat(c, core.Validasi("statusPembayaran harus BELUM_LUNAS, DP, atau LUNAS"))
	}
	var sudahDiingatkan *bool
	for _, nama := range []string{"sudahDiingatkan", "sudahDiingatkanHariIni"} {
		if s := strings.TrimSpace(c.QueryParam(nama)); s != "" {
			b, err := strconv.ParseBool(s)
			if err != nil {
				return core.TulisGalat(c, core.Validasi("sudahDiingatkan harus true atau false"))
			}
			sudahDiingatkan = &b
		}
	}
	pegawai := core.PegawaiMasuk(c)
	batasCabang := app.CabangTerbatas(pegawai)
	var cabangFilter int64
	if s := strings.TrimSpace(c.QueryParam("cabangId")); s != "" {
		n, err := strconv.ParseInt(s, 10, 64)
		if err != nil || n <= 0 {
			return core.TulisGalat(c, core.Validasi("cabangId tidak valid"))
		}
		if batasCabang != 0 && n != batasCabang {
			return core.TulisGalat(c, core.GalatBaru(http.StatusForbidden,
				"pengingat cabang lain tidak dapat diakses pegawai cabang ini"))
		}
		cabangFilter = n
	}
	var sudahDiingatkanArg any
	if sudahDiingatkan != nil {
		sudahDiingatkanArg = *sudahDiingatkan
	}
	rows, err := app.DB.QueryContext(ctx, `
		SELECT t.id, t.nomor_nota, t.pelanggan_id, p.nama, p.nomor_telepon,
		       t.cabang_id, COALESCE(cb.nama_cabang, ''),
		       t.tanggal_masuk, t.estimasi_selesai,
		       COALESCE(t.waktu_siap_diambil, t.diperbarui_pada),
		       t.status_transaksi, t.status_pembayaran,
		       t.subtotal, t.nilai_diskon, t.potongan_poin,
		       t.ongkos_antar_jemput, t.total_harga,
		       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran
		                 WHERE transaksi_id = t.id), 0),
		       COALESCE((SELECT string_agg(DISTINCT l.nama_layanan, ', ')
		                 FROM detail_transaksi d
		                 JOIN layanan l ON l.id = d.layanan_id
		                 WHERE d.transaksi_id = t.id), ''),
		       EXISTS(SELECT 1 FROM pengingat_pelanggan pg
		          WHERE pg.transaksi_id = t.id AND pg.status_kirim
		            AND pg.tanggal_kirim >= CURRENT_DATE),
		       (SELECT COUNT(*) FROM pengingat_pelanggan pg
		        WHERE pg.transaksi_id = t.id AND pg.status_kirim),
		       (SELECT MAX(pg.tanggal_kirim) FROM pengingat_pelanggan pg
		        WHERE pg.transaksi_id = t.id AND pg.status_kirim)
		FROM transaksi t
		JOIN pelanggan p ON p.id = t.pelanggan_id
		LEFT JOIN cabang cb ON cb.id = t.cabang_id
		WHERE t.status_transaksi = 'SIAP_DIAMBIL'
		  AND COALESCE(t.waktu_siap_diambil, t.diperbarui_pada) < now() - make_interval(days => $1)
		  AND ($2 = 0 OR t.cabang_id = $2)
		  AND ($3 = 0 OR t.cabang_id = $3)
		  AND ($4 = '%%' OR p.nama ILIKE $4 OR p.nomor_telepon ILIKE $4
		       OR t.nomor_nota ILIKE $4)
		  AND ($5 = '' OR t.status_pembayaran = $5)
		  AND ($6::boolean IS NULL OR EXISTS(
		        SELECT 1 FROM pengingat_pelanggan pg
		        WHERE pg.transaksi_id = t.id AND pg.status_kirim
		          AND pg.tanggal_kirim >= CURRENT_DATE) = $6)
		ORDER BY COALESCE(t.waktu_siap_diambil, t.diperbarui_pada) ASC, t.id ASC`,
		batasHari, batasCabang, cabangFilter, q, statusPembayaran, sudahDiingatkanArg)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	var totalSisa, totalTagihan, belumLunas, lunas int64
	var sudahHariIniCount, hariTerlama, totalHari int64
	for rows.Next() {
		var id, pelangganID int64
		var cabangID sql.NullInt64
		var nomorNota, nama, telepon, namaCabang, namaLayanan string
		var statusTransaksi, statusBayar string
		var masukPada, estimasi, siapPada time.Time
		var subtotal, diskon, potonganPoin, ongkos, total, terbayar int64
		var sudahHariIni bool
		var jumlahPengingat int64
		var pengingatTerakhir sql.NullTime
		if err := rows.Scan(&id, &nomorNota, &pelangganID, &nama, &telepon,
			&cabangID, &namaCabang, &masukPada, &estimasi, &siapPada,
			&statusTransaksi, &statusBayar, &subtotal, &diskon, &potonganPoin,
			&ongkos, &total, &terbayar, &namaLayanan, &sudahHariIni,
			&jumlahPengingat, &pengingatTerakhir); err != nil {
			return core.TulisGalat(c, err)
		}
		sisa := total - terbayar
		if sisa < 0 {
			sisa = 0
		}
		hariMenunggu := int64(time.Since(siapPada).Hours() / 24)
		if hariMenunggu < 0 {
			hariMenunggu = 0
		}
		item := map[string]any{
			"idTransaksi": id, "nomorNota": nomorNota,
			"idPelanggan": pelangganID, "namaPelanggan": nama,
			"nomorTelepon": telepon, "namaCabang": namaCabang,
			"namaLayanan":      namaLayanan,
			"tanggalMasuk":     core.WaktuJSON(masukPada),
			"estimasiSelesai":  core.WaktuJSON(estimasi),
			"siapDiambilPada":  core.WaktuJSON(siapPada),
			"waktuSiapDiambil": core.WaktuJSON(siapPada),
			"hariMenunggu":     hariMenunggu, "batasHari": batasHari,
			"statusTransaksi":  statusTransaksi,
			"statusPembayaran": statusBayar,
			"subtotal":         subtotal, "nilaiDiskon": diskon,
			"potonganPoin": potonganPoin, "ongkosAntarJemput": ongkos,
			"totalHarga": total, "totalTagihan": total,
			"totalTerbayar": terbayar, "sisaTagihan": sisa, "sisa": sisa,
			"sudahDiingatkanHariIni": sudahHariIni,
			"jumlahPengingat":        jumlahPengingat,
		}
		if cabangID.Valid {
			item["cabangId"] = cabangID.Int64
		} else {
			item["cabangId"] = nil
		}
		if pengingatTerakhir.Valid {
			item["pengingatTerakhirPada"] = core.WaktuJSON(pengingatTerakhir.Time)
		} else {
			item["pengingatTerakhirPada"] = nil
		}
		daftar = append(daftar, item)
		totalSisa += sisa
		totalTagihan += total
		if sisa > 0 {
			belumLunas++
		} else {
			lunas++
		}
		if sudahHariIni {
			sudahHariIniCount++
		}
		if hariMenunggu > hariTerlama {
			hariTerlama = hariMenunggu
		}
		totalHari += hariMenunggu
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	rataRata := 0.0
	if len(daftar) > 0 {
		rataRata = float64(totalHari) / float64(len(daftar))
	}
	return c.JSON(http.StatusOK, map[string]any{
		"batasHari": batasHari, "data": daftar,
		"ringkasan": map[string]any{
			"totalPengingat": int64(len(daftar)),
			"totalTagihan":   totalTagihan, "totalSisaTagihan": totalSisa,
			"belumLunas": belumLunas, "sudahLunas": lunas,
			"sudahDiingatkanHariIni": sudahHariIniCount,
			"belumDiingatkanHariIni": int64(len(daftar)) - sudahHariIniCount,
			"hariMenungguTerlama":    hariTerlama,
			"rataRataHariMenunggu":   rataRata,
		},
	})
}

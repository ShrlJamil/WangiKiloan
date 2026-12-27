// Package notifikasiwhatsapp adalah modul fitur Notifikasi WhatsApp
// (FR-WA-01 dan FR-WA-02). Sesuai SRS sistem hanya menyiapkan draf pesan
// dan mencatat waktu kirim oleh pegawai, tidak mengirim otomatis dan
// tidak memakai kredensial WhatsApp apa pun. Pegawai mengirim satu klik
// lewat tautan wa.me yang dikembalikan endpoint ini, lalu menandai pesan
// terkirim lewat POST /api/notifications/whatsapp/:id/sent.
package notifikasiwhatsapp

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
)

// SiapkanPesan membangun isi pesan dari templat pengaturan gerai dan
// menyimpannya sebagai DRAF; status menjadi TERKIRIM hanya sesudah
// pegawai menandainya lewat endpoint sent.
func SiapkanPesan(app *core.App, c echo.Context, transaksiID int64) (map[string]any, error) {
	return SiapkanPesanJenis(app, c, transaksiID, "SIAP_DIAMBIL", true)
}

func SiapkanPesanJenis(app *core.App, c echo.Context, transaksiID int64, jenis string, sertakanTautanPelacakan bool) (map[string]any, error) {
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
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.TidakDitemukan("transaksi")
	}
	if err != nil {
		return nil, err
	}
	sisa := totalHarga - terbayar
	if sisa < 0 {
		sisa = 0
	}
	templat := app.PengaturanTeks(ctx, "whatsapp.templatSiapDiambil")
	batasHari := int(app.PengaturanAngka(ctx, "pengingat.batasHari"))
	if batasHari <= 0 {
		batasHari = 3
	}
	if templat == "" {
		templat = "Halo {nama}, cucian Anda dengan nomor nota {nomorNota} sudah siap diambil. Sisa tagihan {sisaTagihan}. Lacak status cucian Anda di {tautanPelacakan}"
	}
	// Token pelacakan wajib ada bila tautan disertakan, termasuk
	// transaksi lama yang lahir sebelum fitur pelacakan aktif. Draf
	// Pengingat Pelanggan tidak menyertakan tautan, jadi tidak perlu
	// membuat token hanya untuk pesan itu.
	if sertakanTautanPelacakan && (token == nil || *token == "") {
		baru, err := core.TokenAcak(16) // 128 bit (NFR-10)
		if err != nil {
			return nil, err
		}
		if _, err := app.DB.ExecContext(ctx, `
			UPDATE transaksi SET token_pelacakan = $2
			WHERE id = $1 AND (token_pelacakan IS NULL OR token_pelacakan = '')`,
			transaksiID, baru); err != nil {
			return nil, err
		}
		// Baca ulang supaya token yang menang bila ada penulisan bersamaan.
		var tersimpan *string
		if err := app.DB.QueryRowContext(ctx,
			`SELECT token_pelacakan FROM transaksi WHERE id = $1`,
			transaksiID).Scan(&tersimpan); err != nil {
			return nil, err
		}
		token = tersimpan
	}
	tautan := ""
	if sertakanTautanPelacakan && token != nil && *token != "" {
		tautan = originFrontend(c) + "/lacak/" + *token
	}
	if !sertakanTautanPelacakan {
		templat = hapusTautanPelacakanDariTemplat(templat)
		if strings.TrimSpace(templat) == "" {
			templat = "Halo {nama}, cucian Anda dengan nomor nota {nomorNota} sudah siap diambil. Sisa tagihan {sisaTagihan}."
		}
	}
	pesan := strings.NewReplacer(
		"{nama}", nama,
		"{nomorNota}", nomorNota,
		"{sisaTagihan}", core.FormatRupiah(sisa),
		"{tautanPelacakan}", tautan,
		"{status}", status,
	).Replace(templat)
	// Templat suntingan pemilik mungkin tidak memuat penanda
	// {tautanPelacakan}; pada notifikasi siap diambil tautan tetap
	// disertakan di akhir pesan supaya pelanggan bisa melacak cucian
	// dari WhatsApp. Pengingat Pelanggan mengecualikannya lewat
	// sertakanTautanPelacakan=false.
	if tautan != "" && !strings.Contains(pesan, tautan) {
		pesan = strings.TrimRight(pesan, " \t\r\n") +
			"\nLacak status cucian Anda di " + tautan
	}

	sekarang := time.Now()
	var pesanID int64
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		// Catatan pengingat dibuat belum terkirim; endpoint sent yang
		// mengubahnya menjadi terkirim (FR-RMD-02).
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO pengingat_pelanggan (pelanggan_id, transaksi_id, batas_hari,
				tanggal_kirim, isi_pesan, status_kirim)
			VALUES ($1, $2, $3, NULL, $4, false)`,
			pelangganID, transaksiID, batasHari, pesan); err != nil {
			return err
		}
		return tx.QueryRowContext(ctx, `INSERT INTO pesan_whatsapp
			(transaksi_id,pelanggan_id,jenis,nomor_tujuan,isi,status,pegawai_id,terkirim_pada)
			VALUES($1,$2,$3,$4,$5,'DRAF',$6,NULL) RETURNING id`,
			transaksiID, pelangganID, jenis, telepon, pesan,
			core.PegawaiMasuk(c).ID).Scan(&pesanID)
	})
	if err != nil {
		return nil, err
	}

	nomorWA := telepon
	if strings.HasPrefix(nomorWA, "0") {
		nomorWA = "62" + nomorWA[1:]
	}
	return map[string]any{
		"idPesan": pesanID, "idTransaksi": transaksiID,
		"idPelanggan": pelangganID, "jenis": jenis, "status": "DRAF",
		"namaPelanggan": nama, "nomorTelepon": telepon,
		"nomorNota": nomorNota, "statusTransaksi": status,
		"totalHarga": totalHarga, "totalTerbayar": terbayar,
		"sisaTagihan": sisa, "tautanPelacakan": tautan,
		"pesan": pesan, "isi": pesan,
		"tautanKirim": fmt.Sprintf("https://wa.me/%s?text=%s", nomorWA, url.QueryEscape(pesan)),
		"dibuatPada":  core.WaktuJSON(sekarang), "terkirimPada": nil,
		"waktuKirim": nil,
		"catatan":    "Pesan disiapkan sistem sebagai draf dan dikirim pegawai satu klik, bukan kirim otomatis. Tandai terkirim lewat POST /api/notifications/whatsapp/" + strconv.FormatInt(pesanID, 10) + "/sent.",
	}, nil
}

var polaKalimatTautanPelacakan = regexp.MustCompile(`(?i)[^.!?\n]*(?:\{tautanPelacakan\}|https?://[^\s]*?/lacak/[^\s.!?]+|/lacak/[^\s.!?]+)[^.!?\n]*(?:[.!?]+|$)`)
var polaSpasiBerlebih = regexp.MustCompile(`[ \t]{2,}`)
var polaBarisKosongBerlebih = regexp.MustCompile(`\n{3,}`)

// hapusTautanPelacakanDariTemplat membuang kalimat yang memuat penanda
// atau URL pelacakan, supaya draf Pengingat Pelanggan bersih dari URL
// pelacakan tanpa menyisakan kalimat menggantung seperti "Lacak di .".
func hapusTautanPelacakanDariTemplat(templat string) string {
	hasil := polaKalimatTautanPelacakan.ReplaceAllString(templat, "")
	hasil = polaSpasiBerlebih.ReplaceAllString(hasil, " ")
	hasil = polaBarisKosongBerlebih.ReplaceAllString(hasil, "\n\n")
	return strings.TrimSpace(hasil)
}

// originFrontend menentukan asal frontend pemanggil supaya tautan
// pelacakan di pesan WhatsApp absolut dan bisa diklik, bukan path
// relatif. Proxy Next.js meneruskan Origin dan X-Forwarded-Host dari
// permintaan browser, jadi domain kustom dan domain Vercel sama-sama
// benar. PUBLIC_APP_URL menjadi cadangan untuk pemanggilan langsung
// ke backend tanpa konteks frontend.
func originFrontend(c echo.Context) string {
	req := c.Request()
	if asal := strings.TrimRight(req.Header.Get("Origin"), "/"); asal != "" {
		if u, err := url.Parse(asal); err == nil &&
			(u.Scheme == "http" || u.Scheme == "https") && u.Host != "" {
			return u.Scheme + "://" + u.Host
		}
	}
	host := req.Header.Get("X-Forwarded-Host")
	if host == "" {
		host = req.Host
	}
	if i := strings.Index(host, ","); i >= 0 {
		host = strings.TrimSpace(host[:i])
	}
	skema := req.Header.Get("X-Forwarded-Proto")
	if i := strings.Index(skema, ","); i >= 0 {
		skema = strings.TrimSpace(skema[:i])
	}
	if skema != "http" && skema != "https" {
		skema = "https"
		if strings.HasPrefix(host, "localhost") || strings.HasPrefix(host, "127.") {
			skema = "http"
		}
	}
	if host != "" && !strings.Contains(host, " ") {
		return skema + "://" + host
	}
	return strings.TrimRight(os.Getenv("PUBLIC_APP_URL"), "/")
}

const kolomPesan = `pw.id, pw.transaksi_id, pw.pelanggan_id,
	COALESCE(p.nama, ''), COALESCE(p.nomor_telepon, ''),
	COALESCE(t.nomor_nota, ''), COALESCE(t.status_transaksi, ''),
	COALESCE(t.status_pembayaran, ''), pw.jenis, pw.nomor_tujuan,
	pw.isi, pw.status, pw.pegawai_id, COALESCE(pg.nama, ''),
	pw.dibuat_pada, pw.terkirim_pada`

const gabungPesan = `FROM pesan_whatsapp pw
	LEFT JOIN pelanggan p ON p.id = pw.pelanggan_id
	LEFT JOIN transaksi t ON t.id = pw.transaksi_id
	LEFT JOIN pegawai pg ON pg.id = pw.pegawai_id`

func scanPesan(rows interface{ Scan(...any) error }) (map[string]any, error) {
	var id int64
	var transaksiID, pelangganID, pegawaiID sql.NullInt64
	var nama, telepon, nomorNota, statusTransaksi, statusPembayaran string
	var jenis, tujuan, isi, status, namaPegawai string
	var dibuat time.Time
	var terkirim sql.NullTime
	if err := rows.Scan(&id, &transaksiID, &pelangganID, &nama, &telepon,
		&nomorNota, &statusTransaksi, &statusPembayaran, &jenis, &tujuan,
		&isi, &status, &pegawaiID, &namaPegawai, &dibuat, &terkirim); err != nil {
		return nil, err
	}
	item := map[string]any{
		"idPesan": id, "namaPelanggan": nama, "nomorTelepon": telepon,
		"nomorNota": nomorNota, "statusTransaksi": statusTransaksi,
		"statusPembayaran": statusPembayaran, "jenis": jenis,
		"nomorTujuan": tujuan, "isi": isi, "pesan": isi, "status": status,
		"namaPegawai": namaPegawai, "dibuatOleh": namaPegawai,
		"dibuatPada": core.WaktuJSON(dibuat),
	}
	if transaksiID.Valid {
		item["idTransaksi"] = transaksiID.Int64
	} else {
		item["idTransaksi"] = nil
	}
	if pelangganID.Valid {
		item["idPelanggan"] = pelangganID.Int64
	} else {
		item["idPelanggan"] = nil
	}
	if pegawaiID.Valid {
		item["pegawaiId"] = pegawaiID.Int64
		item["idPegawai"] = pegawaiID.Int64
	} else {
		item["pegawaiId"] = nil
		item["idPegawai"] = nil
	}
	if terkirim.Valid {
		item["terkirimPada"] = core.WaktuJSON(terkirim.Time)
		item["waktuKirim"] = core.WaktuJSON(terkirim.Time)
	} else {
		item["terkirimPada"] = nil
		item["waktuKirim"] = nil
	}
	return item, nil
}

func ambilPesan(ctx context.Context, app *core.App, id int64) (map[string]any, error) {
	row := app.DB.QueryRowContext(ctx,
		`SELECT `+kolomPesan+` `+gabungPesan+` WHERE pw.id = $1`, id)
	item, err := scanPesan(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.TidakDitemukan("pesan WhatsApp")
	}
	return item, err
}

// riwayat mengembalikan seluruh pesan tercatat (tanpa batas 100 lama).
// Filter: jenis, status (DRAF/TERKIRIM), q (nama/telepon/nomor nota/isi),
// transaksiId, pelangganId, pegawaiId, dari, sampai (yyyy-MM-dd).
// limit/offset opsional bila frontend ingin memaginasi sendiri.
func riwayat(app *core.App, c echo.Context) error {
	q := "%" + strings.TrimSpace(c.QueryParam("q")) + "%"
	jenis := strings.ToUpper(strings.TrimSpace(c.QueryParam("jenis")))
	status := strings.ToUpper(strings.TrimSpace(c.QueryParam("status")))
	if status != "" && status != "DRAF" && status != "TERKIRIM" {
		return core.TulisGalat(c, core.Validasi("status harus DRAF atau TERKIRIM"))
	}
	parseID := func(nama string) (int64, error) {
		s := strings.TrimSpace(c.QueryParam(nama))
		if s == "" {
			return 0, nil
		}
		n, err := strconv.ParseInt(s, 10, 64)
		if err != nil || n <= 0 {
			return 0, core.Validasi("%s tidak valid", nama)
		}
		return n, nil
	}
	transaksiID, err := parseID("transaksiId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	pelangganID, err := parseID("pelangganId")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	pegawaiID, err := parseID("pegawaiId")
	if err != nil {
		return core.TulisGalat(c, err)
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
		sampai = t.AddDate(0, 0, 1)
	}
	limit := 0
	offset := 0
	if s := strings.TrimSpace(c.QueryParam("limit")); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n <= 0 {
			return core.TulisGalat(c, core.Validasi("limit harus bilangan positif"))
		}
		limit = n
	}
	if s := strings.TrimSpace(c.QueryParam("offset")); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 0 {
			return core.TulisGalat(c, core.Validasi("offset harus bilangan tidak negatif"))
		}
		offset = n
	}
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT `+kolomPesan+` `+gabungPesan+`
		WHERE ($1 = '' OR pw.jenis = $1)
		  AND ($2 = '' OR pw.status = $2)
		  AND ($3 = '%%' OR COALESCE(p.nama, '') ILIKE $3
		       OR pw.nomor_tujuan ILIKE $3
		       OR COALESCE(t.nomor_nota, '') ILIKE $3 OR pw.isi ILIKE $3)
		  AND ($4 = 0 OR pw.transaksi_id = $4)
		  AND ($5 = 0 OR pw.pelanggan_id = $5)
		  AND ($6 = 0 OR pw.pegawai_id = $6)
		  AND ($7::timestamptz IS NULL OR pw.dibuat_pada >= $7)
		  AND ($8::timestamptz IS NULL OR pw.dibuat_pada < $8)
		ORDER BY pw.dibuat_pada DESC, pw.id DESC
		LIMIT NULLIF($9, 0) OFFSET $10`,
		jenis, status, q, transaksiID, pelangganID, pegawaiID,
		dari, sampai, limit, offset)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	data := []map[string]any{}
	perJenis := map[string]int64{}
	var draf, terkirim int64
	for rows.Next() {
		item, err := scanPesan(rows)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		perJenis[item["jenis"].(string)]++
		if item["status"] == "TERKIRIM" {
			terkirim++
		} else {
			draf++
		}
		data = append(data, item)
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": data,
		"ringkasan": map[string]any{
			"totalPesan": int64(len(data)), "draf": draf,
			"terkirim": terkirim, "perJenis": perJenis,
		},
	})
}

// tandaiTerkirim mengubah DRAF menjadi TERKIRIM dan menyelaraskan catatan
// pengingat transaksi. Idempoten: pesan yang sudah terkirim dikembalikan
// apa adanya tanpa catatan pengingat ganda.
func tandaiTerkirim(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	// Isi suntingan pegawai di dialog boleh dikirim supaya catatan
	// backend sama persis dengan pesan yang benar-benar dibuka di WhatsApp.
	var req struct {
		Isi string `json:"isi"`
	}
	if c.Request().ContentLength > 0 {
		if err := core.BindJSON(c, &req); err != nil {
			return core.TulisGalat(c, err)
		}
	}
	req.Isi = strings.TrimSpace(req.Isi)
	ctx := c.Request().Context()
	sekarang := time.Now()
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var status string
		var transaksiID, pelangganID sql.NullInt64
		var isi string
		err := tx.QueryRowContext(ctx, `
			SELECT status, transaksi_id, pelanggan_id, isi
			FROM pesan_whatsapp WHERE id = $1 FOR UPDATE`, id).
			Scan(&status, &transaksiID, &pelangganID, &isi)
		if errors.Is(err, sql.ErrNoRows) {
			return core.TidakDitemukan("pesan WhatsApp")
		}
		if err != nil {
			return err
		}
		if status == "TERKIRIM" {
			return nil
		}
		if req.Isi != "" {
			isi = req.Isi
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE pesan_whatsapp SET status = 'TERKIRIM', terkirim_pada = $2, isi = $3
			WHERE id = $1`, id, sekarang, isi); err != nil {
			return err
		}
		if transaksiID.Valid && pelangganID.Valid {
			res, err := tx.ExecContext(ctx, `
				UPDATE pengingat_pelanggan
				SET status_kirim = true, tanggal_kirim = $2, isi_pesan = $3
				WHERE id = (SELECT id FROM pengingat_pelanggan
				            WHERE transaksi_id = $1 AND NOT status_kirim
				            ORDER BY id DESC LIMIT 1)`,
				transaksiID.Int64, sekarang, isi)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 0 {
				batasHari := int(app.PengaturanAngka(ctx, "pengingat.batasHari"))
				if batasHari <= 0 {
					batasHari = 3
				}
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO pengingat_pelanggan (pelanggan_id, transaksi_id,
						batas_hari, tanggal_kirim, isi_pesan, status_kirim)
					VALUES ($1, $2, $3, $4, $5, true)`,
					pelangganID.Int64, transaksiID.Int64, batasHari,
					sekarang, isi); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	item, err := ambilPesan(ctx, app, id)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, item)
}

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/notifications/whatsapp", func(c echo.Context) error {
		return riwayat(app, c)
	})
	masuk.POST("/api/notifications/whatsapp/prepare", func(c echo.Context) error {
		var req struct {
			TransaksiID             int64  `json:"transaksiId"`
			TransactionID           int64  `json:"transactionId"`
			Jenis                   string `json:"jenis"`
			SertakanTautanPelacakan *bool  `json:"sertakanTautanPelacakan"`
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
		jenis := strings.ToUpper(strings.TrimSpace(req.Jenis))
		if jenis == "" {
			jenis = "SIAP_DIAMBIL"
		}
		for _, r := range jenis {
			if (r < 'A' || r > 'Z') && (r < '0' || r > '9') && r != '_' {
				return core.TulisGalat(c, core.Validasi("jenis pesan tidak valid"))
			}
		}
		sertakanTautanPelacakan := req.SertakanTautanPelacakan == nil || *req.SertakanTautanPelacakan
		hasil, err := SiapkanPesanJenis(app, c, id, jenis, sertakanTautanPelacakan)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		return c.JSON(http.StatusOK, hasil)
	})
	masuk.POST("/api/notifications/whatsapp/:id/sent", func(c echo.Context) error {
		return tandaiTerkirim(app, c)
	})
	masuk.PATCH("/api/notifications/whatsapp/:id/sent", func(c echo.Context) error {
		return tandaiTerkirim(app, c)
	})
}

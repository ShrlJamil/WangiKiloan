package core

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"encoding/xml"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

// DaftarkanLaporanHarian memasang laporan harian (fitur wajib, FR-REP-01
// dan FR-REP-02) beserta ekspor PDF dan Excel-nya.
func (a *App) DaftarkanLaporanHarian(e *echo.Echo) {
	masuk := e.Group("", a.WajibMasuk)
	masuk.GET("/api/reports/daily", a.laporanHarian, a.WajibMenu("laporan-harian", "baca"))
	masuk.GET("/api/reports/daily/export", a.eksporLaporanHarian, a.WajibMenu("laporan-harian", "baca"))
}

// barisLaporanTransaksi adalah satu transaksi pada laporan harian, lengkap
// dengan berat, item, cabang, dan sisa tagihannya.
type barisLaporanTransaksi struct {
	ID               int64
	NomorNota        string
	NamaPelanggan    string
	NomorTelepon     string
	NamaLayanan      string
	NamaCabang       string
	CabangID         sql.NullInt64
	TanggalMasuk     time.Time
	TotalKg          float64
	TotalItem        int64
	TotalHarga       int64
	TotalTerbayar    int64
	StatusTransaksi  string
	StatusPembayaran string
}

func (b barisLaporanTransaksi) sisaTagihan() int64 {
	sisa := b.TotalHarga - b.TotalTerbayar
	if sisa < 0 {
		return 0
	}
	return sisa
}

func (b barisLaporanTransaksi) json() map[string]any {
	hasil := map[string]any{
		"idTransaksi":      b.ID,
		"nomorNota":        b.NomorNota,
		"namaPelanggan":    b.NamaPelanggan,
		"nomorTelepon":     b.NomorTelepon,
		"namaLayanan":      b.NamaLayanan,
		"namaCabang":       b.NamaCabang,
		"tanggalMasuk":     WaktuJSON(b.TanggalMasuk),
		"totalKg":          b.TotalKg,
		"totalItem":        b.TotalItem,
		"totalHarga":       b.TotalHarga,
		"totalTerbayar":    b.TotalTerbayar,
		"sisaTagihan":      b.sisaTagihan(),
		"statusTransaksi":  b.StatusTransaksi,
		"statusPembayaran": b.StatusPembayaran,
	}
	if b.CabangID.Valid {
		hasil["cabangId"] = b.CabangID.Int64
	} else {
		hasil["cabangId"] = nil
	}
	return hasil
}

// dataLaporanHarian adalah isi laporan satu tanggal yang dipakai bersama
// jawaban JSON dan ekspor, supaya angkanya tidak pernah berbeda.
// Definisi angka: jumlah transaksi, berat, item, dan piutang mengikuti
// tanggal masuk transaksi; pendapatan mengikuti tanggal pembayaran.
// Piutang adalah sisa tagihan transaksi tanggal tersebut yang belum lunas,
// dirinci menjadi piutang DP dan piutang belum dibayar sama sekali.
type dataLaporanHarian struct {
	Tanggal                   time.Time
	CabangID                  int64 // 0 berarti semua cabang
	NamaCabang                string
	JumlahTransaksi           int64
	TotalKg                   float64
	TotalItem                 int64
	Pendapatan                int64
	PendapatanPerLayanan      []map[string]any
	PendapatanPerMetode       []map[string]any
	TotalPiutang              int64
	PiutangDP                 int64
	PiutangBelumDibayar       int64
	JumlahPiutang             int64
	JumlahPiutangDP           int64
	JumlahPiutangBelumDibayar int64
	SiapBelumDiambil          int64
	Transaksi                 []barisLaporanTransaksi
	RincianPiutang            []barisLaporanTransaksi
}

func (d *dataLaporanHarian) json() map[string]any {
	transaksi := []map[string]any{}
	for _, b := range d.Transaksi {
		transaksi = append(transaksi, b.json())
	}
	rincian := []map[string]any{}
	for _, b := range d.RincianPiutang {
		rincian = append(rincian, b.json())
	}
	hasil := map[string]any{
		"tanggal":                   d.Tanggal.Format("2006-01-02"),
		"namaCabang":                d.NamaCabang,
		"jumlahTransaksi":           d.JumlahTransaksi,
		"totalPesanan":              d.JumlahTransaksi,
		"totalKg":                   d.TotalKg,
		"totalItem":                 d.TotalItem,
		"pendapatan":                d.Pendapatan,
		"pendapatanTampil":          FormatRupiah(d.Pendapatan),
		"pendapatanPerLayanan":      d.PendapatanPerLayanan,
		"pendapatanPerMetode":       d.PendapatanPerMetode,
		"totalPiutang":              d.TotalPiutang,
		"totalPiutangTampil":        FormatRupiah(d.TotalPiutang),
		"piutangDp":                 d.PiutangDP,
		"piutangBelumDibayar":       d.PiutangBelumDibayar,
		"jumlahPiutang":             d.JumlahPiutang,
		"jumlahPiutangDp":           d.JumlahPiutangDP,
		"jumlahPiutangBelumDibayar": d.JumlahPiutangBelumDibayar,
		"rincianPiutang":            rincian,
		"transaksi":                 transaksi,
		"siapBelumDiambil":          d.SiapBelumDiambil,
	}
	if d.CabangID != 0 {
		hasil["cabangId"] = d.CabangID
	} else {
		hasil["cabangId"] = nil
	}
	return hasil
}

// ambilLaporanHarian membaca query tanggal dan cabangId lalu menghitung
// seluruh isi laporan, menegakkan batas cabang pegawai.
func (a *App) ambilLaporanHarian(c echo.Context) (*dataLaporanHarian, error) {
	tanggal := TanggalHariIniWIB()
	if s := c.QueryParam("tanggal"); s != "" {
		parsed, err := UraiTanggal(s)
		if err != nil {
			return nil, Validasi("format tanggal harus yyyy-MM-dd")
		}
		tanggal = parsed
	}
	cabangID, err := a.cabangFilter(c)
	if err != nil {
		return nil, err
	}
	ctx := c.Request().Context()
	d := &dataLaporanHarian{
		Tanggal:              tanggal,
		CabangID:             cabangID,
		NamaCabang:           "Semua Cabang",
		PendapatanPerLayanan: []map[string]any{},
		PendapatanPerMetode:  []map[string]any{},
		Transaksi:            []barisLaporanTransaksi{},
		RincianPiutang:       []barisLaporanTransaksi{},
	}
	if cabangID != 0 {
		err := a.DB.QueryRowContext(ctx,
			`SELECT nama_cabang FROM cabang WHERE id = $1`, cabangID).Scan(&d.NamaCabang)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, TidakDitemukan("cabang")
		}
		if err != nil {
			return nil, err
		}
	}
	berikutnya := tanggal.AddDate(0, 0, 1)

	err = a.DB.QueryRowContext(ctx, `
		WITH trx AS (
			SELECT t.status_pembayaran, t.total_harga,
				COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran
					WHERE transaksi_id = t.id), 0) AS terbayar,
				COALESCE((SELECT SUM(jumlah_kg) FROM detail_transaksi
					WHERE transaksi_id = t.id), 0) AS kg,
				COALESCE((SELECT SUM(jumlah_item) FROM detail_transaksi
					WHERE transaksi_id = t.id), 0) AS item
			FROM transaksi t
			WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
			  AND t.status_transaksi <> 'DIBATALKAN'
			  AND ($3 = 0 OR t.cabang_id = $3)
		)
		SELECT COUNT(*), COALESCE(SUM(kg), 0)::float8, COALESCE(SUM(item), 0),
			COALESCE(SUM(GREATEST(total_harga - terbayar, 0)), 0),
			COALESCE(SUM(GREATEST(total_harga - terbayar, 0))
				FILTER (WHERE status_pembayaran = 'DP'), 0),
			COALESCE(SUM(GREATEST(total_harga - terbayar, 0))
				FILTER (WHERE status_pembayaran = 'BELUM_LUNAS'), 0),
			COUNT(*) FILTER (WHERE total_harga > terbayar),
			COUNT(*) FILTER (WHERE total_harga > terbayar AND status_pembayaran = 'DP'),
			COUNT(*) FILTER (WHERE total_harga > terbayar AND status_pembayaran = 'BELUM_LUNAS')
		FROM trx`,
		tanggal, berikutnya, cabangID).Scan(
		&d.JumlahTransaksi, &d.TotalKg, &d.TotalItem,
		&d.TotalPiutang, &d.PiutangDP, &d.PiutangBelumDibayar,
		&d.JumlahPiutang, &d.JumlahPiutangDP, &d.JumlahPiutangBelumDibayar)
	if err != nil {
		return nil, err
	}

	err = a.DB.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(p.jumlah_bayar), 0)
		FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id
		WHERE p.tanggal_bayar >= $1 AND p.tanggal_bayar < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)`,
		tanggal, berikutnya, cabangID).Scan(&d.Pendapatan)
	if err != nil {
		return nil, err
	}

	rows, err := a.DB.QueryContext(ctx, `
		SELECT l.nama_layanan, COALESCE(SUM(d.subtotal), 0), COUNT(*)
		FROM detail_transaksi d
		JOIN transaksi t ON t.id = d.transaksi_id
		JOIN layanan l ON l.id = d.layanan_id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)
		GROUP BY l.nama_layanan ORDER BY 2 DESC`,
		tanggal, berikutnya, cabangID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var nama string
		var nilai, jumlah int64
		if err := rows.Scan(&nama, &nilai, &jumlah); err != nil {
			rows.Close()
			return nil, err
		}
		d.PendapatanPerLayanan = append(d.PendapatanPerLayanan, map[string]any{
			"namaLayanan": nama, "pendapatan": nilai, "jumlahBaris": jumlah,
		})
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// Pendapatan per metode selalu memuat keempat metode, nol bila kosong,
	// supaya tampilan dan ekspor bentuknya tetap.
	metodeRows, err := a.DB.QueryContext(ctx, `
		SELECT m.metode, COALESCE(SUM(p.jumlah_bayar), 0), COUNT(p.id)
		FROM (VALUES (1, 'TUNAI'), (2, 'TRANSFER'), (3, 'QRIS'), (4, 'SALDO'))
			AS m(urutan, metode)
		LEFT JOIN pembayaran p ON p.metode = m.metode
			AND p.tanggal_bayar >= $1 AND p.tanggal_bayar < $2
			AND EXISTS (SELECT 1 FROM transaksi t
				WHERE t.id = p.transaksi_id
				  AND t.status_transaksi <> 'DIBATALKAN'
				  AND ($3 = 0 OR t.cabang_id = $3))
		GROUP BY m.urutan, m.metode ORDER BY m.urutan`,
		tanggal, berikutnya, cabangID)
	if err != nil {
		return nil, err
	}
	for metodeRows.Next() {
		var metode string
		var nilai, jumlah int64
		if err := metodeRows.Scan(&metode, &nilai, &jumlah); err != nil {
			metodeRows.Close()
			return nil, err
		}
		d.PendapatanPerMetode = append(d.PendapatanPerMetode, map[string]any{
			"metode": metode, "pendapatan": nilai, "jumlahPembayaran": jumlah,
		})
	}
	if err := metodeRows.Err(); err != nil {
		metodeRows.Close()
		return nil, err
	}
	metodeRows.Close()

	transaksiRows, err := a.DB.QueryContext(ctx, `
		SELECT t.id, t.nomor_nota, p.nama, p.nomor_telepon,
			COALESCE((SELECT string_agg(DISTINCT l.nama_layanan, ', ' ORDER BY l.nama_layanan)
				FROM detail_transaksi dt JOIN layanan l ON l.id = dt.layanan_id
				WHERE dt.transaksi_id = t.id), ''),
			COALESCE((SELECT nama_cabang FROM cabang WHERE id = t.cabang_id), ''),
			t.cabang_id, t.tanggal_masuk,
			COALESCE((SELECT SUM(jumlah_kg) FROM detail_transaksi
				WHERE transaksi_id = t.id), 0)::float8,
			COALESCE((SELECT SUM(jumlah_item) FROM detail_transaksi
				WHERE transaksi_id = t.id), 0),
			t.total_harga,
			COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran
				WHERE transaksi_id = t.id), 0),
			t.status_transaksi, t.status_pembayaran
		FROM transaksi t JOIN pelanggan p ON p.id = t.pelanggan_id
		WHERE t.tanggal_masuk >= $1 AND t.tanggal_masuk < $2
		  AND t.status_transaksi <> 'DIBATALKAN'
		  AND ($3 = 0 OR t.cabang_id = $3)
		ORDER BY t.tanggal_masuk, t.id`,
		tanggal, berikutnya, cabangID)
	if err != nil {
		return nil, err
	}
	for transaksiRows.Next() {
		var b barisLaporanTransaksi
		if err := transaksiRows.Scan(&b.ID, &b.NomorNota, &b.NamaPelanggan,
			&b.NomorTelepon, &b.NamaLayanan, &b.NamaCabang, &b.CabangID,
			&b.TanggalMasuk, &b.TotalKg, &b.TotalItem, &b.TotalHarga,
			&b.TotalTerbayar, &b.StatusTransaksi, &b.StatusPembayaran); err != nil {
			transaksiRows.Close()
			return nil, err
		}
		d.Transaksi = append(d.Transaksi, b)
		if b.sisaTagihan() > 0 {
			d.RincianPiutang = append(d.RincianPiutang, b)
		}
	}
	if err := transaksiRows.Err(); err != nil {
		transaksiRows.Close()
		return nil, err
	}
	transaksiRows.Close()
	sort.SliceStable(d.RincianPiutang, func(i, j int) bool {
		return d.RincianPiutang[i].sisaTagihan() > d.RincianPiutang[j].sisaTagihan()
	})

	err = a.DB.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM transaksi
		WHERE status_transaksi = 'SIAP_DIAMBIL'
		  AND ($1 = 0 OR cabang_id = $1)`, cabangID).Scan(&d.SiapBelumDiambil)
	if err != nil {
		return nil, err
	}
	return d, nil
}

func (a *App) laporanHarian(c echo.Context) error {
	d, err := a.ambilLaporanHarian(c)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, d.json())
}

// eksporLaporanHarian mengunduh laporan yang sama sebagai PDF atau Excel:
// GET /api/reports/daily/export?format=pdf|xlsx&tanggal=yyyy-MM-dd&cabangId=1
func (a *App) eksporLaporanHarian(c echo.Context) error {
	format := strings.ToLower(strings.TrimSpace(c.QueryParam("format")))
	if format != "pdf" && format != "xlsx" {
		return TulisGalat(c, Validasi("format ekspor harus pdf atau xlsx"))
	}
	d, err := a.ambilLaporanHarian(c)
	if err != nil {
		return TulisGalat(c, err)
	}
	namaBerkas := "laporan-harian-" + d.Tanggal.Format("2006-01-02") + "." + format
	c.Response().Header().Set("Content-Disposition",
		`attachment; filename="`+namaBerkas+`"`)
	if format == "pdf" {
		return c.Blob(http.StatusOK, "application/pdf", buatPDFLaporanHarian(d))
	}
	isi, err := buatXLSXLaporanHarian(d)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.Blob(http.StatusOK,
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", isi)
}

// --- Ekspor PDF sederhana ---
// PDF ditulis tangan tanpa dependensi baru: halaman A4, huruf Courier,
// aliran isi teks biasa. Baris panjang dipotong supaya tidak keluar halaman.

func potongTeks(s string, maks int) string {
	r := []rune(s)
	if len(r) <= maks {
		return s
	}
	if maks <= 0 {
		return ""
	}
	return string(r[:maks])
}

func barisTeksLaporanHarian(d *dataLaporanHarian) []string {
	baris := []string{
		"LAPORAN HARIAN WANGIKILOAN",
		"Tanggal : " + d.Tanggal.Format("2006-01-02"),
		"Cabang  : " + d.NamaCabang,
		"",
		"RINGKASAN",
		fmt.Sprintf("Total pesanan        : %d", d.JumlahTransaksi),
		fmt.Sprintf("Total kiloan         : %.2f kg", d.TotalKg),
		fmt.Sprintf("Total satuan         : %d item", d.TotalItem),
		fmt.Sprintf("Pendapatan           : %s", FormatRupiah(d.Pendapatan)),
		fmt.Sprintf("Total piutang        : %s (%d transaksi)", FormatRupiah(d.TotalPiutang), d.JumlahPiutang),
		fmt.Sprintf("  Piutang DP         : %s (%d transaksi)", FormatRupiah(d.PiutangDP), d.JumlahPiutangDP),
		fmt.Sprintf("  Belum dibayar      : %s (%d transaksi)", FormatRupiah(d.PiutangBelumDibayar), d.JumlahPiutangBelumDibayar),
		fmt.Sprintf("Siap belum diambil   : %d", d.SiapBelumDiambil),
		"",
		"PENDAPATAN PER METODE",
	}
	for _, m := range d.PendapatanPerMetode {
		baris = append(baris, fmt.Sprintf("%-10s : %s (%d pembayaran)",
			m["metode"], FormatRupiah(m["pendapatan"].(int64)), m["jumlahPembayaran"].(int64)))
	}
	baris = append(baris, "", "PENDAPATAN PER LAYANAN")
	if len(d.PendapatanPerLayanan) == 0 {
		baris = append(baris, "(tidak ada)")
	}
	for _, l := range d.PendapatanPerLayanan {
		baris = append(baris, fmt.Sprintf("%s : %s (%d baris)",
			potongTeks(l["namaLayanan"].(string), 40),
			FormatRupiah(l["pendapatan"].(int64)), l["jumlahBaris"].(int64)))
	}

	kepalaTabel := fmt.Sprintf("%-16s %-18s %-16s %6s %4s %-11s %11s %11s",
		"Nomor Nota", "Pelanggan", "Layanan", "Kg", "Item", "Pembayaran", "Total", "Sisa")
	garis := strings.Repeat("-", len(kepalaTabel))
	barisTabel := func(b barisLaporanTransaksi) string {
		return fmt.Sprintf("%-16s %-18s %-16s %6.2f %4d %-11s %11s %11s",
			potongTeks(b.NomorNota, 16), potongTeks(b.NamaPelanggan, 18),
			potongTeks(b.NamaLayanan, 16), b.TotalKg, b.TotalItem,
			b.StatusPembayaran, FormatRupiah(b.TotalHarga), FormatRupiah(b.sisaTagihan()))
	}

	baris = append(baris, "", "RINCIAN PIUTANG", kepalaTabel, garis)
	if len(d.RincianPiutang) == 0 {
		baris = append(baris, "(tidak ada piutang)")
	}
	for _, b := range d.RincianPiutang {
		baris = append(baris, barisTabel(b))
	}
	baris = append(baris, "", "TRANSAKSI", kepalaTabel, garis)
	if len(d.Transaksi) == 0 {
		baris = append(baris, "(tidak ada transaksi)")
	}
	for _, b := range d.Transaksi {
		baris = append(baris, barisTabel(b))
	}
	return baris
}

func lolosTeksPDF(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r == '\\' || r == '(' || r == ')':
			b.WriteByte('\\')
			b.WriteRune(r)
		case r < 32 || r > 126:
			b.WriteByte('?')
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

func buatPDFLaporanHarian(d *dataLaporanHarian) []byte {
	baris := barisTeksLaporanHarian(d)
	const barisPerHalaman = 60
	halaman := [][]string{}
	for i := 0; i < len(baris); i += barisPerHalaman {
		akhir := i + barisPerHalaman
		if akhir > len(baris) {
			akhir = len(baris)
		}
		halaman = append(halaman, baris[i:akhir])
	}
	if len(halaman) == 0 {
		halaman = append(halaman, []string{})
	}

	// Objek 1 katalog, 2 daftar halaman, 3 huruf, lalu pasangan
	// halaman dan aliran isi untuk tiap halaman.
	objek := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"", // diisi sesudah nomor objek halaman diketahui
		"<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
	}
	kids := []string{}
	for _, isiHalaman := range halaman {
		nomorHalaman := len(objek) + 1
		nomorAliran := nomorHalaman + 1
		kids = append(kids, fmt.Sprintf("%d 0 R", nomorHalaman))
		objek = append(objek, fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "+
				"/Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>", nomorAliran))
		var aliran strings.Builder
		aliran.WriteString("BT /F1 8 Tf 40 800 Td 11.5 TL\n")
		for _, l := range isiHalaman {
			aliran.WriteString("(" + lolosTeksPDF(l) + ") Tj T*\n")
		}
		aliran.WriteString("ET")
		objek = append(objek, fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream",
			len(aliran.String()), aliran.String()))
	}
	objek[1] = fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>",
		strings.Join(kids, " "), len(halaman))

	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")
	geser := make([]int, len(objek)+1)
	for i, isi := range objek {
		geser[i+1] = buf.Len()
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", i+1, isi)
	}
	awalXref := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n", len(objek)+1)
	buf.WriteString("0000000000 65535 f \n")
	for i := 1; i <= len(objek); i++ {
		fmt.Fprintf(&buf, "%010d 00000 n \n", geser[i])
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n",
		len(objek)+1, awalXref)
	return buf.Bytes()
}

// --- Ekspor Excel (xlsx) sederhana ---
// Berkas xlsx adalah zip berisi XML Office Open XML. Ditulis tangan tanpa
// dependensi baru dengan sel teks inline dan sel angka.

type selExcel struct {
	teks  string
	angka string // kosong berarti sel teks
}

func selTeks(s string) selExcel { return selExcel{teks: s} }

func selAngka(n int64) selExcel {
	return selExcel{angka: strconv.FormatInt(n, 10)}
}

func selDesimal(f float64) selExcel {
	return selExcel{angka: strconv.FormatFloat(f, 'f', -1, 64)}
}

type lembarExcel struct {
	nama  string
	baris [][]selExcel
}

func lolosXML(s string) string {
	var buf bytes.Buffer
	_ = xml.EscapeText(&buf, []byte(s))
	return buf.String()
}

func namaKolomExcel(indeks int) string {
	nama := ""
	for indeks >= 0 {
		nama = string(rune('A'+indeks%26)) + nama
		indeks = indeks/26 - 1
	}
	return nama
}

func xmlLembarExcel(lembar lembarExcel) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n")
	b.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`)
	for i, baris := range lembar.baris {
		fmt.Fprintf(&b, `<row r="%d">`, i+1)
		for j, sel := range baris {
			rujukan := namaKolomExcel(j) + strconv.Itoa(i+1)
			if sel.angka != "" {
				fmt.Fprintf(&b, `<c r="%s"><v>%s</v></c>`, rujukan, sel.angka)
			} else if sel.teks != "" {
				fmt.Fprintf(&b, `<c r="%s" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`,
					rujukan, lolosXML(sel.teks))
			}
		}
		b.WriteString(`</row>`)
	}
	b.WriteString(`</sheetData></worksheet>`)
	return b.String()
}

func lembarLaporanHarian(d *dataLaporanHarian) []lembarExcel {
	ringkasan := [][]selExcel{
		{selTeks("Laporan Harian WangiKiloan")},
		{selTeks("Tanggal"), selTeks(d.Tanggal.Format("2006-01-02"))},
		{selTeks("Cabang"), selTeks(d.NamaCabang)},
		{},
		{selTeks("Total pesanan"), selAngka(d.JumlahTransaksi)},
		{selTeks("Total kiloan (kg)"), selDesimal(d.TotalKg)},
		{selTeks("Total satuan (item)"), selAngka(d.TotalItem)},
		{selTeks("Pendapatan"), selAngka(d.Pendapatan)},
		{selTeks("Total piutang"), selAngka(d.TotalPiutang)},
		{selTeks("Piutang DP"), selAngka(d.PiutangDP)},
		{selTeks("Piutang belum dibayar"), selAngka(d.PiutangBelumDibayar)},
		{selTeks("Jumlah transaksi piutang"), selAngka(d.JumlahPiutang)},
		{selTeks("Siap belum diambil"), selAngka(d.SiapBelumDiambil)},
		{},
		{selTeks("Pendapatan per metode"), selTeks("Pendapatan"), selTeks("Jumlah pembayaran")},
	}
	for _, m := range d.PendapatanPerMetode {
		ringkasan = append(ringkasan, []selExcel{
			selTeks(m["metode"].(string)),
			selAngka(m["pendapatan"].(int64)),
			selAngka(m["jumlahPembayaran"].(int64)),
		})
	}
	ringkasan = append(ringkasan, []selExcel{},
		[]selExcel{selTeks("Pendapatan per layanan"), selTeks("Pendapatan"), selTeks("Jumlah baris")})
	for _, l := range d.PendapatanPerLayanan {
		ringkasan = append(ringkasan, []selExcel{
			selTeks(l["namaLayanan"].(string)),
			selAngka(l["pendapatan"].(int64)),
			selAngka(l["jumlahBaris"].(int64)),
		})
	}

	kepala := []selExcel{
		selTeks("Nomor Nota"), selTeks("Pelanggan"), selTeks("Telepon"),
		selTeks("Layanan"), selTeks("Cabang"), selTeks("Tanggal Masuk"),
		selTeks("Berat (kg)"), selTeks("Item"), selTeks("Status Transaksi"),
		selTeks("Status Pembayaran"), selTeks("Total Harga"),
		selTeks("Total Terbayar"), selTeks("Sisa Tagihan"),
	}
	barisDari := func(daftar []barisLaporanTransaksi) [][]selExcel {
		hasil := [][]selExcel{kepala}
		for _, b := range daftar {
			hasil = append(hasil, []selExcel{
				selTeks(b.NomorNota), selTeks(b.NamaPelanggan), selTeks(b.NomorTelepon),
				selTeks(b.NamaLayanan), selTeks(b.NamaCabang),
				selTeks(b.TanggalMasuk.In(WIB).Format("2006-01-02 15:04:05")),
				selDesimal(b.TotalKg), selAngka(b.TotalItem),
				selTeks(b.StatusTransaksi), selTeks(b.StatusPembayaran),
				selAngka(b.TotalHarga), selAngka(b.TotalTerbayar),
				selAngka(b.sisaTagihan()),
			})
		}
		return hasil
	}

	return []lembarExcel{
		{nama: "Ringkasan", baris: ringkasan},
		{nama: "Transaksi", baris: barisDari(d.Transaksi)},
		{nama: "Piutang", baris: barisDari(d.RincianPiutang)},
	}
}

func buatXLSXLaporanHarian(d *dataLaporanHarian) ([]byte, error) {
	lembar := lembarLaporanHarian(d)

	var tipeIsi strings.Builder
	tipeIsi.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n")
	tipeIsi.WriteString(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`)
	tipeIsi.WriteString(`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`)
	tipeIsi.WriteString(`<Default Extension="xml" ContentType="application/xml"/>`)
	tipeIsi.WriteString(`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`)
	for i := range lembar {
		fmt.Fprintf(&tipeIsi,
			`<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
			i+1)
	}
	tipeIsi.WriteString(`</Types>`)

	var buku strings.Builder
	buku.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n")
	buku.WriteString(`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
		`xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>`)
	for i, l := range lembar {
		fmt.Fprintf(&buku, `<sheet name="%s" sheetId="%d" r:id="rId%d"/>`,
			lolosXML(l.nama), i+1, i+1)
	}
	buku.WriteString(`</sheets></workbook>`)

	var relasiBuku strings.Builder
	relasiBuku.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n")
	relasiBuku.WriteString(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`)
	for i := range lembar {
		fmt.Fprintf(&relasiBuku,
			`<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet%d.xml"/>`,
			i+1, i+1)
	}
	relasiBuku.WriteString(`</Relationships>`)

	berkas := []struct{ nama, isi string }{
		{"[Content_Types].xml", tipeIsi.String()},
		{"_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n" +
			`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
			`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
			`</Relationships>`},
		{"xl/workbook.xml", buku.String()},
		{"xl/_rels/workbook.xml.rels", relasiBuku.String()},
	}
	for i, l := range lembar {
		berkas = append(berkas, struct{ nama, isi string }{
			fmt.Sprintf("xl/worksheets/sheet%d.xml", i+1), xmlLembarExcel(l),
		})
	}

	var buf bytes.Buffer
	penulis := zip.NewWriter(&buf)
	for _, f := range berkas {
		w, err := penulis.Create(f.nama)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write([]byte(f.isi)); err != nil {
			return nil, err
		}
	}
	if err := penulis.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

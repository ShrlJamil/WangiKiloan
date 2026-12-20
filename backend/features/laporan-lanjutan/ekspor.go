package laporanlanjutan

// Ekspor Laporan Bisnis dibuat langsung di server tanpa dependensi baru:
// PDF 1.4 teks sederhana dan XLSX (zip berisi XML OpenXML) multi-lembar.
// Keduanya berisi data yang sama dengan jawaban JSON analitik.

import (
	"archive/zip"
	"bytes"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"wangikiloan/backend/core"
)

func barisEkspor(l *laporanBisnis) []string {
	cabang := "Semua cabang"
	if l.NamaCabang != "" {
		cabang = l.NamaCabang
	}
	baris := []string{
		"Laporan Bisnis WangiKiloan",
		fmt.Sprintf("Periode %s sampai %s - %s", l.Dari.Format("2006-01-02"), l.Sampai.Format("2006-01-02"), cabang),
		"",
		"Ringkasan",
		fmt.Sprintf("Pendapatan: %s", core.FormatRupiah(l.Pendapatan)),
		fmt.Sprintf("Jumlah transaksi: %d", l.JumlahTransaksi),
		fmt.Sprintf("Rata-rata nilai transaksi: %s", core.FormatRupiah(l.RataRata)),
		fmt.Sprintf("Pelanggan baru: %d", l.PelangganBaru),
		fmt.Sprintf("Total berat: %.2f kg", l.TotalKg),
		fmt.Sprintf("Total item: %d", l.TotalItem),
		fmt.Sprintf("Voucher terpakai: %d, potongan promo: %s", l.JumlahVoucherTerpakai, core.FormatRupiah(l.PotonganPromo)),
		fmt.Sprintf("Poin terpakai: %d, potongan poin: %s", l.PoinTerpakai, core.FormatRupiah(l.PotonganPoin)),
		fmt.Sprintf("Total potongan: %s", core.FormatRupiah(l.PotonganPromo+l.PotonganPoin)),
		"",
		"Pendapatan per hari",
		"Tanggal | Pendapatan | Transaksi | Pelanggan baru",
	}
	for _, b := range l.DeretHarian {
		baris = append(baris, fmt.Sprintf("%s | %s | %d | %d",
			b.Tanggal, core.FormatRupiah(b.Pendapatan), b.JumlahTransaksi, b.PelangganBaru))
	}
	baris = append(baris, "", "Metode pembayaran", "Metode | Pembayaran | Transaksi | Pendapatan")
	for _, b := range l.PerMetode {
		baris = append(baris, fmt.Sprintf("%s | %d | %d | %s",
			b.Label, b.JumlahPembayaran, b.JumlahTransaksi, core.FormatRupiah(b.Pendapatan)))
	}
	baris = append(baris, "", "Layanan terlaris", "Layanan | Baris | Berat kg | Item | Pendapatan")
	for _, b := range l.LayananTerlaris {
		baris = append(baris, fmt.Sprintf("%s | %d | %.2f | %d | %s",
			b.Nama, b.JumlahBaris, b.TotalKg, b.TotalItem, core.FormatRupiah(b.Pendapatan)))
	}
	baris = append(baris, "", "Per cabang", "Cabang | Transaksi | Pendapatan")
	for _, b := range l.PerCabang {
		baris = append(baris, fmt.Sprintf("%s | %d | %s", b.Nama, b.JumlahTransaksi, core.FormatRupiah(b.Pendapatan)))
	}
	baris = append(baris, "", "Promo terpakai", "Promo | Terpakai | Total potongan")
	for _, b := range l.PromoTerpakai {
		baris = append(baris, fmt.Sprintf("%s | %d | %s", b.NamaPromo, b.JumlahTerpakai, core.FormatRupiah(b.TotalPotongan)))
	}
	return baris
}

func teksPDF(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r == '\\' || r == '(' || r == ')':
			b.WriteByte('\\')
			b.WriteRune(r)
		case r >= 32 && r < 127:
			b.WriteRune(r)
		case r == '–' || r == '—':
			b.WriteByte('-')
		default:
			b.WriteByte('?')
		}
	}
	return b.String()
}

// buatPDF merakit PDF multi-halaman A4 dengan font Helvetica bawaan.
func buatPDF(l *laporanBisnis) []byte {
	baris := barisEkspor(l)
	const perHalaman = 46
	halaman := [][]string{}
	for i := 0; i < len(baris); i += perHalaman {
		akhir := i + perHalaman
		if akhir > len(baris) {
			akhir = len(baris)
		}
		halaman = append(halaman, baris[i:akhir])
	}
	if len(halaman) == 0 {
		halaman = append(halaman, []string{})
	}
	// Objek: 1 katalog, 2 halaman induk, 3 font, lalu pasangan
	// halaman+isi mulai objek 4.
	objek := []string{}
	objek = append(objek, "<< /Type /Catalog /Pages 2 0 R >>")
	anak := make([]string, len(halaman))
	for i := range halaman {
		anak[i] = fmt.Sprintf("%d 0 R", 4+i*2)
	}
	objek = append(objek, fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>",
		strings.Join(anak, " "), len(halaman)))
	objek = append(objek, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
	for i, isi := range halaman {
		objek = append(objek, fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>",
			5+i*2))
		var aliran strings.Builder
		aliran.WriteString("BT /F1 11 Tf 42 800 Td 15 TL\n")
		for j, b := range isi {
			if j == 0 && i == 0 {
				aliran.WriteString("/F1 16 Tf\n")
			} else if j == 1 && i == 0 {
				aliran.WriteString("/F1 11 Tf\n")
			}
			fmt.Fprintf(&aliran, "(%s) Tj T*\n", teksPDF(b))
		}
		aliran.WriteString("ET")
		objek = append(objek, fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream",
			len(aliran.String()), aliran.String()))
	}
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")
	offset := make([]int, len(objek)+1)
	for i, o := range objek {
		offset[i+1] = buf.Len()
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", i+1, o)
	}
	mulaiXref := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(objek)+1)
	for i := 1; i <= len(objek); i++ {
		fmt.Fprintf(&buf, "%010d 00000 n \n", offset[i])
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n",
		len(objek)+1, mulaiXref)
	return buf.Bytes()
}

type lembar struct {
	nama  string
	baris [][]any
}

func lembarEkspor(l *laporanBisnis) []lembar {
	cabang := "Semua cabang"
	if l.NamaCabang != "" {
		cabang = l.NamaCabang
	}
	ringkasan := [][]any{
		{"Laporan Bisnis WangiKiloan"},
		{"Dari", l.Dari.Format("2006-01-02")},
		{"Sampai", l.Sampai.Format("2006-01-02")},
		{"Cabang", cabang},
		{},
		{"Ukuran", "Nilai"},
		{"Pendapatan", l.Pendapatan},
		{"Jumlah transaksi", l.JumlahTransaksi},
		{"Rata-rata nilai transaksi", l.RataRata},
		{"Pelanggan baru", l.PelangganBaru},
		{"Total berat (kg)", l.TotalKg},
		{"Total item", l.TotalItem},
		{"Voucher terpakai", l.JumlahVoucherTerpakai},
		{"Potongan promo", l.PotonganPromo},
		{"Poin terpakai", l.PoinTerpakai},
		{"Potongan poin", l.PotonganPoin},
		{"Total potongan", l.PotonganPromo + l.PotonganPoin},
		{"Pelanggan berlangganan", l.PelangganBerlangganan},
		{"Saldo beredar", l.SaldoBeredar},
		{"Pemakaian saldo", l.PemakaianSaldo},
	}
	harian := [][]any{{"Tanggal", "Pendapatan", "Jumlah transaksi", "Pelanggan baru"}}
	for _, b := range l.DeretHarian {
		harian = append(harian, []any{b.Tanggal, b.Pendapatan, b.JumlahTransaksi, b.PelangganBaru})
	}
	metode := [][]any{{"Metode", "Label", "Jumlah pembayaran", "Jumlah transaksi", "Pendapatan"}}
	for _, b := range l.PerMetode {
		metode = append(metode, []any{b.Metode, b.Label, b.JumlahPembayaran, b.JumlahTransaksi, b.Pendapatan})
	}
	layanan := [][]any{{"Layanan", "Jumlah baris", "Berat (kg)", "Jumlah item", "Pendapatan"}}
	for _, b := range l.LayananTerlaris {
		layanan = append(layanan, []any{b.Nama, b.JumlahBaris, b.TotalKg, b.TotalItem, b.Pendapatan})
	}
	perCabang := [][]any{{"Cabang", "Jumlah transaksi", "Pendapatan"}}
	for _, b := range l.PerCabang {
		perCabang = append(perCabang, []any{b.Nama, b.JumlahTransaksi, b.Pendapatan})
	}
	promo := [][]any{{"Promo", "Jumlah terpakai", "Total potongan"}}
	for _, b := range l.PromoTerpakai {
		promo = append(promo, []any{b.NamaPromo, b.JumlahTerpakai, b.TotalPotongan})
	}
	return []lembar{
		{"Ringkasan", ringkasan},
		{"Deret Harian", harian},
		{"Metode Pembayaran", metode},
		{"Layanan Terlaris", layanan},
		{"Per Cabang", perCabang},
		{"Promo Terpakai", promo},
	}
}

func lolosXML(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;")
	return r.Replace(s)
}

func namaKolom(i int) string {
	nama := ""
	for i++; i > 0; i = (i - 1) / 26 {
		nama = string(rune('A'+(i-1)%26)) + nama
	}
	return nama
}

func xmlLembar(l lembar) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n")
	b.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`)
	lebar := 0
	for _, baris := range l.baris {
		if len(baris) > lebar {
			lebar = len(baris)
		}
	}
	b.WriteString("<cols>")
	for i := 0; i < lebar; i++ {
		fmt.Fprintf(&b, `<col min="%d" max="%d" width="24" customWidth="1"/>`, i+1, i+1)
	}
	b.WriteString("</cols><sheetData>")
	for ri, baris := range l.baris {
		fmt.Fprintf(&b, `<row r="%d">`, ri+1)
		for ci, sel := range baris {
			ref := fmt.Sprintf("%s%d", namaKolom(ci), ri+1)
			gaya := ""
			if ri == 0 {
				gaya = ` s="1"`
			}
			switch v := sel.(type) {
			case string:
				fmt.Fprintf(&b, `<c r="%s"%s t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`,
					ref, gaya, lolosXML(v))
			case int64:
				fmt.Fprintf(&b, `<c r="%s"%s><v>%d</v></c>`, ref, gaya, v)
			case int:
				fmt.Fprintf(&b, `<c r="%s"%s><v>%d</v></c>`, ref, gaya, v)
			case float64:
				fmt.Fprintf(&b, `<c r="%s"%s><v>%s</v></c>`, ref, gaya,
					strconv.FormatFloat(v, 'f', -1, 64))
			default:
				fmt.Fprintf(&b, `<c r="%s"%s t="inlineStr"><is><t>%s</t></is></c>`,
					ref, gaya, lolosXML(fmt.Sprint(v)))
			}
		}
		b.WriteString("</row>")
	}
	b.WriteString("</sheetData></worksheet>")
	return b.String()
}

// buatXLSX merakit berkas XLSX OpenXML yang bisa dibuka Excel/LibreOffice.
func buatXLSX(l *laporanBisnis) ([]byte, error) {
	lembaran := lembarEkspor(l)
	berkas := map[string]string{}
	var tipeKonten, lembarXML, relasi strings.Builder
	tipeKonten.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n" +
		`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
		`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
		`<Default Extension="xml" ContentType="application/xml"/>` +
		`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
		`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`)
	lembarXML.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n" +
		`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
		`xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>`)
	relasi.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n" +
		`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`)
	for i, lm := range lembaran {
		fmt.Fprintf(&tipeKonten,
			`<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`, i+1)
		fmt.Fprintf(&lembarXML, `<sheet name="%s" sheetId="%d" r:id="rId%d"/>`,
			lolosXML(lm.nama), i+1, i+1)
		fmt.Fprintf(&relasi,
			`<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet%d.xml"/>`,
			i+1, i+1)
		berkas[fmt.Sprintf("xl/worksheets/sheet%d.xml", i+1)] = xmlLembar(lm)
	}
	fmt.Fprintf(&relasi,
		`<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
		len(lembaran)+1)
	tipeKonten.WriteString("</Types>")
	lembarXML.WriteString("</sheets></workbook>")
	relasi.WriteString("</Relationships>")
	berkas["[Content_Types].xml"] = tipeKonten.String()
	berkas["_rels/.rels"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n" +
		`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
		`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
		`</Relationships>`
	berkas["xl/workbook.xml"] = lembarXML.String()
	berkas["xl/_rels/workbook.xml.rels"] = relasi.String()
	berkas["xl/styles.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n" +
		`<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
		`<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>` +
		`<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
		`<fills count="2"><fill><patternFill patternType="none"/></fill>` +
		`<fill><patternFill patternType="gray125"/></fill></fills>` +
		`<borders count="1"><border/></borders>` +
		`<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
		`<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
		`<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>` +
		`</styleSheet>`

	namaBerkas := make([]string, 0, len(berkas))
	for n := range berkas {
		namaBerkas = append(namaBerkas, n)
	}
	sort.Strings(namaBerkas)
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, n := range namaBerkas {
		w, err := zw.Create(n)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write([]byte(berkas[n])); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

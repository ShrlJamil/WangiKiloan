package core

import "math"

// BarisHitung adalah satu baris layanan untuk perhitungan harga server
// (FR-TRX-03 dan FR-TRX-04).
type BarisHitung struct {
	JenisLayanan string  // KILOAN atau SATUAN
	JumlahKg     float64 // untuk KILOAN, ketelitian 0,1 kg
	JumlahItem   int     // untuk SATUAN
	Tarif        int64   // tarif historis saat transaksi dibuat
}

// SubtotalBaris menghitung kg x tarif atau jumlah x tarif, dibulatkan ke
// rupiah terdekat.
func SubtotalBaris(b BarisHitung) int64 {
	if b.JenisLayanan == "SATUAN" {
		return int64(b.JumlahItem) * b.Tarif
	}
	return int64(math.Round(b.JumlahKg * float64(b.Tarif)))
}

// HasilHitung adalah rincian total harga transaksi menurut aturan bisnis
// Bab 3.3: jumlah subtotal ditambah ongkos antar jemput, dikurangi diskon
// promo atau voucher dan potongan poin, tidak pernah negatif.
type HasilHitung struct {
	Subtotal          int64
	NilaiDiskon       int64
	PotonganPoin      int64
	OngkosAntarJemput int64
	TotalHarga        int64
}

func HitungTotal(baris []BarisHitung, diskon, potonganPoin, ongkos int64) HasilHitung {
	var subtotal int64
	for _, b := range baris {
		subtotal += SubtotalBaris(b)
	}
	if diskon > subtotal {
		diskon = subtotal
	}
	if diskon < 0 {
		diskon = 0
	}
	// Penukaran poin paling banyak 50% dari total sebelum potongan poin
	// (FR-LOY-02).
	batasPoin := (subtotal - diskon + ongkos) / 2
	if potonganPoin > batasPoin {
		potonganPoin = batasPoin
	}
	if potonganPoin < 0 {
		potonganPoin = 0
	}
	total := subtotal - diskon - potonganPoin + ongkos
	if total < 0 {
		total = 0
	}
	return HasilHitung{
		Subtotal:          subtotal,
		NilaiDiskon:       diskon,
		PotonganPoin:      potonganPoin,
		OngkosAntarJemput: ongkos,
		TotalHarga:        total,
	}
}

// DiskonPromo menghitung potongan promo persen atau nominal dari subtotal.
func DiskonPromo(jenisDiskon string, nilaiDiskon, subtotal int64) int64 {
	var diskon int64
	if jenisDiskon == "PERSEN" {
		diskon = subtotal * nilaiDiskon / 100
	} else {
		diskon = nilaiDiskon
	}
	if diskon > subtotal {
		diskon = subtotal
	}
	if diskon < 0 {
		diskon = 0
	}
	return diskon
}

// PoinPerolehan adalah 1 poin per Rp10.000 pembayaran lunas, dibulatkan
// ke bawah (FR-LOY-01).
func PoinPerolehan(totalHarga int64) int {
	if totalHarga <= 0 {
		return 0
	}
	return int(totalHarga / 10000)
}

// NilaiTukarPoin adalah 1 poin = Rp100 (FR-LOY-02).
func NilaiTukarPoin(poin int) int64 {
	if poin <= 0 {
		return 0
	}
	return int64(poin) * 100
}

// BeratValid memeriksa berat lebih dari 0 dengan ketelitian 0,1 kg
// (FR-TRX-01 dan NFR-11).
func BeratValid(kg float64) bool {
	if kg <= 0 {
		return false
	}
	return math.Abs(kg*10-math.Round(kg*10)) < 1e-9
}

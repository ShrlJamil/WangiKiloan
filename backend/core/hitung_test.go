package core

import "testing"

// FR-TRX-03 skenario SRS 5.14: Reguler Rp7.000 per kg, berat 3,5 kg,
// total Rp24.500.
func TestHitungTotalSkenarioSRS(t *testing.T) {
	hasil := HitungTotal([]BarisHitung{
		{JenisLayanan: "KILOAN", JumlahKg: 3.5, Tarif: 7000},
	}, 0, 0, 0)
	if hasil.TotalHarga != 24500 {
		t.Fatalf("total = %d, ingin 24500", hasil.TotalHarga)
	}
}

func TestHitungTotalCampuranDiskonPoinOngkos(t *testing.T) {
	hasil := HitungTotal([]BarisHitung{
		{JenisLayanan: "KILOAN", JumlahKg: 2, Tarif: 7000},
		{JenisLayanan: "SATUAN", JumlahItem: 3, Tarif: 8000},
	}, 3800, 100000, 5000)
	// Subtotal 38000, diskon 3800, ongkos 5000, potongan poin dibatasi
	// 50% dari 39200 = 19600. Total 38000-3800-19600+5000 = 19600.
	if hasil.Subtotal != 38000 || hasil.PotonganPoin != 19600 || hasil.TotalHarga != 19600 {
		t.Fatalf("hasil = %+v", hasil)
	}
}

func TestDiskonPromoDanPoin(t *testing.T) {
	if d := DiskonPromo("PERSEN", 10, 24500); d != 2450 {
		t.Fatalf("diskon persen = %d, ingin 2450", d)
	}
	if d := DiskonPromo("NOMINAL", 50000, 24500); d != 24500 {
		t.Fatalf("diskon nominal dibatasi subtotal = %d, ingin 24500", d)
	}
	if p := PoinPerolehan(24500); p != 2 {
		t.Fatalf("poin perolehan = %d, ingin 2", p)
	}
	if n := NilaiTukarPoin(25); n != 2500 {
		t.Fatalf("nilai tukar poin = %d, ingin 2500", n)
	}
}

func TestBeratValid(t *testing.T) {
	for _, kg := range []float64{0, -1, 3.55} {
		if BeratValid(kg) {
			t.Errorf("BeratValid(%v) = true, ingin false", kg)
		}
	}
	for _, kg := range []float64{0.1, 3.5, 10} {
		if !BeratValid(kg) {
			t.Errorf("BeratValid(%v) = false, ingin true", kg)
		}
	}
}

func TestHashDanVerifikasiKataSandi(t *testing.T) {
	hash, err := HashKataSandi("demo1234")
	if err != nil {
		t.Fatal(err)
	}
	if !VerifikasiKataSandi("demo1234", hash) {
		t.Fatal("kata sandi benar ditolak")
	}
	if VerifikasiKataSandi("salah", hash) {
		t.Fatal("kata sandi salah diterima")
	}
	if VerifikasiKataSandi("demo1234", "bukan-hash") {
		t.Fatal("hash rusak diterima")
	}
}

func TestFormatRupiah(t *testing.T) {
	if s := FormatRupiah(24500); s != "Rp24.500" {
		t.Fatalf("FormatRupiah = %s", s)
	}
	if s := FormatRupiah(1000000); s != "Rp1.000.000" {
		t.Fatalf("FormatRupiah = %s", s)
	}
}

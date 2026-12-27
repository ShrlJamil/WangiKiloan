package notifikasiwhatsapp

import (
	"strings"
	"testing"
)

func TestHapusTautanPelacakanDariTemplat(t *testing.T) {
	kasus := []struct {
		nama    string
		templat string
		ingin   string
	}{
		{
			nama:    "templat bawaan",
			templat: "Halo {nama}, cucian Anda dengan nomor nota {nomorNota} sudah siap diambil. Sisa tagihan {sisaTagihan}. Lacak status cucian Anda di {tautanPelacakan}",
			ingin:   "Halo {nama}, cucian Anda dengan nomor nota {nomorNota} sudah siap diambil. Sisa tagihan {sisaTagihan}.",
		},
		{
			nama:    "url literal",
			templat: "Halo {nama}, cucian sudah siap diambil. Lacak di https://wangikiloan.web.id/lacak/token123. Terima kasih.",
			ingin:   "Halo {nama}, cucian sudah siap diambil. Terima kasih.",
		},
		{
			nama:    "tanpa tautan",
			templat: "Halo {nama}, cucian sudah siap diambil.",
			ingin:   "Halo {nama}, cucian sudah siap diambil.",
		},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			hasil := hapusTautanPelacakanDariTemplat(k.templat)
			if hasil != k.ingin {
				t.Fatalf("hasil %q, ingin %q", hasil, k.ingin)
			}
			if strings.Contains(hasil, "tautanPelacakan") || strings.Contains(hasil, "/lacak/") {
				t.Fatalf("hasil masih memuat tautan pelacakan: %q", hasil)
			}
		})
	}
}

package configloader

import "testing"

func TestTotalFiturPaket(t *testing.T) {
	p1 := Konfigurasi{Features: map[string]any{"skemaPembayaran": "BAYAR_LUNAS"}}
	if p1.TotalFitur() != 11 {
		t.Fatalf("P1 = %d fitur, ingin 11", p1.TotalFitur())
	}
	p2 := Konfigurasi{Features: map[string]any{
		"skemaPembayaran": "DP_DAN_PELUNASAN", "pembayaranTransfer": true,
		"pembayaranQris": true, "notifikasiWhatsapp": true,
		"tautanPelacakanPelanggan": true, "paketLanggananDanSaldoPelanggan": true,
		"promoDanVoucher": true, "pencatatanItemPakaian": true,
	}}
	if p2.TotalFitur() != 19 {
		t.Fatalf("P2 = %d fitur, ingin 19", p2.TotalFitur())
	}
	if err := p2.Validasi(); err != nil {
		t.Fatalf("P2 tidak valid: %v", err)
	}
}

// FR-CFG-01 skenario SRS 5.14: WhatsApp tanpa tautan pelacakan ditolak.
func TestValidasiBatasanC1(t *testing.T) {
	k := Konfigurasi{Features: map[string]any{
		"skemaPembayaran": "BAYAR_LUNAS", "notifikasiWhatsapp": true,
	}}
	err := k.Validasi()
	if err == nil {
		t.Fatal("konfigurasi melanggar C1 diterima")
	}
	if got := err.Error(); got != "batasan C1 dilanggar: Notifikasi WhatsApp membutuhkan Tautan Pelacakan Pelanggan" {
		t.Fatalf("pesan = %q", got)
	}
}

func TestValidasiSkemaTidakDikenal(t *testing.T) {
	k := Konfigurasi{Features: map[string]any{"skemaPembayaran": "NGUTANG"}}
	if err := k.Validasi(); err == nil {
		t.Fatal("skema tidak dikenal diterima")
	}
}

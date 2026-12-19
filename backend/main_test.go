package main

import "testing"

func konfigurasiDari(fitur map[string]any) konfigurasiProduk {
	return konfigurasiProduk{Product: "Tes", Features: fitur}
}

func TestTotalFiturTigaPaket(t *testing.T) {
	dasar := konfigurasiDari(map[string]any{"skemaPembayaran": "BAYAR_LUNAS"})
	if got := dasar.totalFitur(); got != 11 {
		t.Errorf("Dasar totalFitur = %d, mau 11", got)
	}

	standar := konfigurasiDari(map[string]any{
		"skemaPembayaran":                 "DP_DAN_PELUNASAN",
		"pembayaranTransfer":              true,
		"pembayaranQris":                  true,
		"notifikasiWhatsapp":              true,
		"tautanPelacakanPelanggan":        true,
		"paketLanggananDanSaldoPelanggan": true,
		"promoDanVoucher":                 true,
		"pencatatanItemPakaian":           true,
	})
	if got := standar.totalFitur(); got != 19 {
		t.Errorf("Standar totalFitur = %d, mau 19", got)
	}
	if err := standar.validasi(); err != nil {
		t.Errorf("Standar validasi gagal: %v", err)
	}
}

func TestValidasiBatasan(t *testing.T) {
	langgarC1 := konfigurasiDari(map[string]any{
		"skemaPembayaran":    "BAYAR_LUNAS",
		"notifikasiWhatsapp": true,
	})
	if err := langgarC1.validasi(); err == nil {
		t.Error("C1 seharusnya dilanggar")
	}

	skemaAneh := konfigurasiDari(map[string]any{"skemaPembayaran": "KREDIT"})
	if err := skemaAneh.validasi(); err == nil {
		t.Error("skema tidak dikenal seharusnya ditolak")
	}
}

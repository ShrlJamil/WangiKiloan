package main

import (
	"net/http"
	"net/http/httptest"
	"testing"

	configloader "wangikiloan/backend/config-loader"
)

func konfigurasiUji(fitur map[string]any) configloader.Konfigurasi {
	return configloader.Konfigurasi{Product: "Uji", Features: fitur}
}

// FR-CFG-02: endpoint fitur nonaktif menjawab 404, fitur aktif terdaftar
// (401 tanpa token), endpoint inti selalu ada.
func TestGatingEndpointPerKonfigurasi(t *testing.T) {
	p1 := konfigurasiUji(map[string]any{"skemaPembayaran": "BAYAR_LUNAS"})
	serverP1 := buatServer(nil, p1)

	kasus := []struct {
		metode, path string
		ingin        int
	}{
		{"GET", "/api/config", http.StatusOK},
		{"GET", "/api/customers", http.StatusUnauthorized},
		{"GET", "/api/inventory", http.StatusNotFound},
		{"GET", "/api/branches", http.StatusNotFound},
		{"GET", "/api/promotions", http.StatusNotFound},
		{"GET", "/api/tracking/abc", http.StatusNotFound},
		{"GET", "/api/reports/analytics", http.StatusNotFound},
		{"GET", "/api/settings/payment", http.StatusNotFound},
	}
	for _, k := range kasus {
		req := httptest.NewRequest(k.metode, k.path, nil)
		rec := httptest.NewRecorder()
		serverP1.ServeHTTP(rec, req)
		if rec.Code != k.ingin {
			t.Errorf("P1 %s %s = %d, ingin %d", k.metode, k.path, rec.Code, k.ingin)
		}
	}

	p3 := konfigurasiUji(map[string]any{
		"skemaPembayaran":                 "DP_DAN_PELUNASAN",
		"pembayaranTransfer":              true,
		"pembayaranQris":                  true,
		"notifikasiWhatsapp":              true,
		"tautanPelacakanPelanggan":        true,
		"paketLanggananDanSaldoPelanggan": true,
		"promoDanVoucher":                 true,
		"pencatatanItemPakaian":           true,
		"antarJemput":                     true,
		"banyakCabang":                    true,
		"hakAksesPemilikDanPegawai":       true,
		"absensiDanKomisiPegawai":         true,
		"stokBahan":                       true,
		"programLoyalitas":                true,
		"pengingatPelanggan":              true,
		"laporanBisnisLanjutan":           true,
	})
	if err := p3.Validasi(); err != nil {
		t.Fatalf("konfigurasi P3 uji tidak valid: %v", err)
	}
	if p3.TotalFitur() != 27 {
		t.Fatalf("total fitur P3 = %d, ingin 27", p3.TotalFitur())
	}
	serverP3 := buatServer(nil, p3)
	for _, path := range []string{
		"/api/inventory", "/api/branches", "/api/promotions",
		"/api/reports/analytics", "/api/settings/payment", "/api/reminders",
	} {
		req := httptest.NewRequest("GET", path, nil)
		rec := httptest.NewRecorder()
		serverP3.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("P3 GET %s = %d, ingin 401 (terdaftar, wajib masuk)", path, rec.Code)
		}
	}
}

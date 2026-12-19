// Package configloader membaca dan memvalidasi berkas konfigurasi produk
// WangiKiloan (FR-CFG-01 sampai FR-CFG-03). Fitur dipilih hanya lewat berkas
// ini sebelum deploy, tidak ada menu pengaturan fitur di aplikasi.
package configloader

import (
	"encoding/json"
	"fmt"
	"os"
)

// FiturWajib adalah sebelas fitur yang selalu ada di semua paket.
var FiturWajib = []string{
	"loginPegawai",
	"pengelolaanDataPelanggan",
	"pengelolaanLayananDanTarif",
	"pencatatanTransaksiKiloan",
	"pencatatanTransaksiSatuan",
	"perhitunganHargaOtomatis",
	"pencetakanNota",
	"pembayaranTunai",
	"statusProsesCucian",
	"pencatatanPengambilan",
	"laporanHarianSederhana",
}

// Nama kunci fitur opsional persis seperti di berkas config/*.json.
const (
	FiturTransfer        = "pembayaranTransfer"
	FiturQris            = "pembayaranQris"
	FiturWhatsapp        = "notifikasiWhatsapp"
	FiturPelacakan       = "tautanPelacakanPelanggan"
	FiturPaketLangganan  = "paketLanggananDanSaldoPelanggan"
	FiturPromoVoucher    = "promoDanVoucher"
	FiturItemPakaian     = "pencatatanItemPakaian"
	FiturAntarJemput     = "antarJemput"
	FiturBanyakCabang    = "banyakCabang"
	FiturHakAkses        = "hakAksesPemilikDanPegawai"
	FiturAbsensiKomisi   = "absensiDanKomisiPegawai"
	FiturStokBahan       = "stokBahan"
	FiturLoyalitas       = "programLoyalitas"
	FiturPengingat       = "pengingatPelanggan"
	FiturLaporanLanjutan = "laporanBisnisLanjutan"
	SkemaBayarLunas      = "BAYAR_LUNAS"
	SkemaDPDanPelunasan  = "DP_DAN_PELUNASAN"
	SkemaPotongSaldo     = "POTONG_SALDO"
)

type Konfigurasi struct {
	Product  string         `json:"product"`
	Features map[string]any `json:"features"`
}

func (k Konfigurasi) Aktif(nama string) bool {
	v, ok := k.Features[nama].(bool)
	return ok && v
}

func (k Konfigurasi) SkemaPembayaran() string {
	v, _ := k.Features["skemaPembayaran"].(string)
	return v
}

// TotalFitur menghitung fitur wajib ditambah fitur opsional yang aktif.
// Skema DP dan Pelunasan dihitung satu fitur opsional, Bayar Lunas adalah
// pilihan dasar grup XOR.
func (k Konfigurasi) TotalFitur() int {
	total := len(FiturWajib)
	for nama, nilai := range k.Features {
		if nama == "skemaPembayaran" {
			continue
		}
		if aktif, ok := nilai.(bool); ok && aktif {
			total++
		}
	}
	if k.SkemaPembayaran() == SkemaDPDanPelunasan {
		total++
	}
	return total
}

// Validasi memeriksa grup XOR skema pembayaran dan lima batasan lintas
// pohon C1 sampai C5 dari model fitur.
func (k Konfigurasi) Validasi() error {
	skema := k.SkemaPembayaran()
	if skema != SkemaBayarLunas && skema != SkemaDPDanPelunasan {
		return fmt.Errorf("skemaPembayaran tidak dikenal: %q", skema)
	}
	aturan := []struct {
		id      string
		langgar bool
		pesan   string
	}{
		{"C1", k.Aktif(FiturWhatsapp) && !k.Aktif(FiturPelacakan), "Notifikasi WhatsApp membutuhkan Tautan Pelacakan Pelanggan"},
		{"C2", k.Aktif(FiturAntarJemput) && !k.Aktif(FiturWhatsapp), "Antar Jemput membutuhkan Notifikasi WhatsApp"},
		{"C3", k.Aktif(FiturPengingat) && !k.Aktif(FiturWhatsapp), "Pengingat Pelanggan membutuhkan Notifikasi WhatsApp"},
		{"C4", k.Aktif(FiturBanyakCabang) && !k.Aktif(FiturHakAkses), "Banyak Cabang membutuhkan Hak Akses Pemilik dan Pegawai"},
		{"C5", k.Aktif(FiturLaporanLanjutan) && !k.Aktif(FiturBanyakCabang) && !k.Aktif(FiturPaketLangganan), "Laporan Bisnis Lanjutan membutuhkan Banyak Cabang atau Paket Langganan dan Saldo Pelanggan"},
	}
	for _, a := range aturan {
		if a.langgar {
			return fmt.Errorf("batasan %s dilanggar: %s", a.id, a.pesan)
		}
	}
	return nil
}

func Muat(path string) (Konfigurasi, error) {
	isi, err := os.ReadFile(path)
	if err != nil {
		return Konfigurasi{}, fmt.Errorf("membaca konfigurasi produk: %w", err)
	}
	var k Konfigurasi
	if err := json.Unmarshal(isi, &k); err != nil {
		return Konfigurasi{}, fmt.Errorf("mengurai konfigurasi produk: %w", err)
	}
	if err := k.Validasi(); err != nil {
		return Konfigurasi{}, err
	}
	return k, nil
}

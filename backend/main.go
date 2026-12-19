// Backend WangiKiloan iterasi 1: fondasi konfigurasi produk, migrasi goose,
// seed demo, dan endpoint health serta config. Fitur bisnis menyusul per
// iterasi, didaftarkan hanya bila aktif di berkas konfigurasi produk.
package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/labstack/echo/v4"
	"github.com/pressly/goose/v3"
	"golang.org/x/crypto/argon2"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

var fiturWajib = []string{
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

type konfigurasiProduk struct {
	Product  string         `json:"product"`
	Features map[string]any `json:"features"`
}

func (k konfigurasiProduk) aktif(nama string) bool {
	v, ok := k.Features[nama].(bool)
	return ok && v
}

func (k konfigurasiProduk) skemaPembayaran() string {
	v, _ := k.Features["skemaPembayaran"].(string)
	return v
}

// totalFitur menghitung fitur wajib ditambah fitur opsional yang aktif.
// Skema DP dan Pelunasan dihitung satu fitur opsional, Bayar Lunas adalah
// pilihan dasar grup XOR.
func (k konfigurasiProduk) totalFitur() int {
	total := len(fiturWajib)
	for nama, nilai := range k.Features {
		if nama == "skemaPembayaran" {
			continue
		}
		if aktif, ok := nilai.(bool); ok && aktif {
			total++
		}
	}
	if k.skemaPembayaran() == "DP_DAN_PELUNASAN" {
		total++
	}
	return total
}

// validasi memeriksa grup XOR skema pembayaran dan lima batasan lintas
// pohon C1 sampai C5 dari model fitur.
func (k konfigurasiProduk) validasi() error {
	skema := k.skemaPembayaran()
	if skema != "BAYAR_LUNAS" && skema != "DP_DAN_PELUNASAN" {
		return fmt.Errorf("skemaPembayaran tidak dikenal: %q", skema)
	}
	aturan := []struct {
		id      string
		langgar bool
		pesan   string
	}{
		{"C1", k.aktif("notifikasiWhatsapp") && !k.aktif("tautanPelacakanPelanggan"), "Notifikasi WhatsApp membutuhkan Tautan Pelacakan Pelanggan"},
		{"C2", k.aktif("antarJemput") && !k.aktif("notifikasiWhatsapp"), "Antar Jemput membutuhkan Notifikasi WhatsApp"},
		{"C3", k.aktif("pengingatPelanggan") && !k.aktif("notifikasiWhatsapp"), "Pengingat Pelanggan membutuhkan Notifikasi WhatsApp"},
		{"C4", k.aktif("banyakCabang") && !k.aktif("hakAksesPemilikDanPegawai"), "Banyak Cabang membutuhkan Hak Akses Pemilik dan Pegawai"},
		{"C5", k.aktif("laporanBisnisLanjutan") && !k.aktif("banyakCabang") && !k.aktif("paketLanggananDanSaldoPelanggan"), "Laporan Bisnis Lanjutan membutuhkan Banyak Cabang atau Paket Langganan dan Saldo Pelanggan"},
	}
	for _, a := range aturan {
		if a.langgar {
			return fmt.Errorf("batasan %s dilanggar: %s", a.id, a.pesan)
		}
	}
	return nil
}

func muatKonfigurasi(path string) (konfigurasiProduk, error) {
	isi, err := os.ReadFile(path)
	if err != nil {
		return konfigurasiProduk{}, fmt.Errorf("membaca konfigurasi produk: %w", err)
	}
	var k konfigurasiProduk
	if err := json.Unmarshal(isi, &k); err != nil {
		return konfigurasiProduk{}, fmt.Errorf("mengurai konfigurasi produk: %w", err)
	}
	if err := k.validasi(); err != nil {
		return konfigurasiProduk{}, err
	}
	return k, nil
}

func jalankanMigrasi(ctx context.Context, db *sql.DB) error {
	goose.SetBaseFS(migrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		return err
	}
	return goose.UpContext(ctx, db, "migrations")
}

func hashKataSandi(kataSandi string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(kataSandi), salt, 1, 64*1024, 4, 32)
	return fmt.Sprintf("$argon2id$v=19$m=65536,t=1,p=4$%s$%s",
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(hash)), nil
}

// seedDemo mengisi data demo secara idempotent dengan upsert, tanpa
// menghapus data yang sudah ada. Isinya mengikuti konfigurasi produk.
func seedDemo(ctx context.Context, db *sql.DB, k konfigurasiProduk) error {
	kataSandi := os.Getenv("SEED_DEMO_PASSWORD")
	if kataSandi == "" {
		kataSandi = "demo1234"
	}
	hash, err := hashKataSandi(kataSandi)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	pegawai := []struct{ username, nama, peran string }{
		{"pemilik", "Pemilik Laundry", "PEMILIK"},
		{"kasir", "Kasir Laundry", "KASIR"},
	}
	for _, p := range pegawai {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO pegawai (username, nama, peran, kata_sandi_hash)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (username) DO UPDATE
			SET nama = EXCLUDED.nama, peran = EXCLUDED.peran,
			    kata_sandi_hash = EXCLUDED.kata_sandi_hash`,
			p.username, p.nama, p.peran, hash)
		if err != nil {
			return fmt.Errorf("seed pegawai %s: %w", p.username, err)
		}
	}

	layanan := []struct {
		kode, nama, satuan string
		harga              int64
		durasiJam          int
	}{
		{"KILOAN-REGULER", "Cuci Kiloan Reguler", "KG", 7000, 48},
		{"KILOAN-EKSPRES", "Cuci Kiloan Ekspres", "KG", 12000, 12},
		{"SETRIKA-SAJA", "Setrika Saja", "KG", 4000, 24},
	}
	for _, l := range layanan {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO layanan (kode, nama, satuan, harga, durasi_jam)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (kode) DO UPDATE
			SET nama = EXCLUDED.nama, satuan = EXCLUDED.satuan,
			    harga = EXCLUDED.harga, durasi_jam = EXCLUDED.durasi_jam,
			    aktif = true`,
			l.kode, l.nama, l.satuan, l.harga, l.durasiJam)
		if err != nil {
			return fmt.Errorf("seed layanan %s: %w", l.kode, err)
		}
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO pelanggan (nama, nomor_telepon, alamat)
		VALUES ($1, $2, $3)
		ON CONFLICT (nomor_telepon) DO UPDATE
		SET nama = EXCLUDED.nama, alamat = EXCLUDED.alamat`,
		"Budi Santoso", "081200000001", "Jl. Contoh No. 1")
	if err != nil {
		return fmt.Errorf("seed pelanggan: %w", err)
	}

	return tx.Commit()
}

func main() {
	ctx := context.Background()

	pathKonfigurasi := os.Getenv("PRODUCT_CONFIG")
	if pathKonfigurasi == "" {
		pathKonfigurasi = "/app/config/p1-dasar.json"
	}
	konfigurasi, err := muatKonfigurasi(pathKonfigurasi)
	if err != nil {
		log.Fatalf("konfigurasi produk tidak valid: %v", err)
	}

	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		log.Fatal("DATABASE_URL belum diisi")
	}
	db, err := sql.Open("pgx", databaseURL)
	if err != nil {
		log.Fatalf("membuka koneksi basis data: %v", err)
	}
	defer db.Close()

	// Basis data bisa belum siap menerima koneksi saat container start.
	for percobaan := 1; ; percobaan++ {
		pingCtx, batal := context.WithTimeout(ctx, 3*time.Second)
		err = db.PingContext(pingCtx)
		batal()
		if err == nil {
			break
		}
		if percobaan >= 30 {
			log.Fatalf("basis data tidak terjangkau: %v", err)
		}
		time.Sleep(2 * time.Second)
	}

	if err := jalankanMigrasi(ctx, db); err != nil {
		log.Fatalf("migrasi gagal: %v", err)
	}
	log.Println("migrasi selesai")

	modeSeed := len(os.Args) > 1 && os.Args[1] == "seed"
	if modeSeed || strings.EqualFold(os.Getenv("SEED_DEMO"), "true") {
		if err := seedDemo(ctx, db, konfigurasi); err != nil {
			log.Fatalf("seed demo gagal: %v", err)
		}
		log.Println("seed demo selesai")
	}
	if modeSeed {
		return
	}

	e := echo.New()
	e.HideBanner = true
	e.GET("/healthz", func(c echo.Context) error {
		pingCtx, batal := context.WithTimeout(c.Request().Context(), 3*time.Second)
		defer batal()
		if err := db.PingContext(pingCtx); err != nil {
			return c.JSON(http.StatusServiceUnavailable, map[string]string{"status": "basis data tidak terjangkau"})
		}
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})
	e.GET("/api/config", func(c echo.Context) error {
		return c.JSON(http.StatusOK, map[string]any{
			"product":        konfigurasi.Product,
			"totalFitur":     konfigurasi.totalFitur(),
			"fiturWajib":     fiturWajib,
			"fiturOpsional":  konfigurasi.Features,
			"skemaPembayaran": konfigurasi.skemaPembayaran(),
		})
	})

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Printf("%s jalan di port %s dengan %d fitur", konfigurasi.Product, port, konfigurasi.totalFitur())
	log.Fatal(e.Start(":" + port))
}

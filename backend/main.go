// Backend WangiKiloan: satu basis kode untuk semua paket. Modul fitur
// opsional hanya didaftarkan bila aktif di berkas konfigurasi produk,
// sehingga endpoint fitur nonaktif menjawab 404 (FR-CFG-02).
package main

import (
	"context"
	"database/sql"
	"embed"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/labstack/echo/v4"
	"github.com/pressly/goose/v3"

	configloader "wangikiloan/backend/config-loader"
	"wangikiloan/backend/core"
	absensikomisi "wangikiloan/backend/features/absensi-komisi"
	antarjemput "wangikiloan/backend/features/antar-jemput"
	banyakcabang "wangikiloan/backend/features/banyak-cabang"
	itempakaian "wangikiloan/backend/features/item-pakaian"
	laporanlanjutan "wangikiloan/backend/features/laporan-lanjutan"
	notifikasiwhatsapp "wangikiloan/backend/features/notifikasi-whatsapp"
	paketlangganan "wangikiloan/backend/features/paket-langganan"
	pengingatpelanggan "wangikiloan/backend/features/pengingat-pelanggan"
	programloyalitas "wangikiloan/backend/features/program-loyalitas"
	promovoucher "wangikiloan/backend/features/promo-voucher"
	stokbahan "wangikiloan/backend/features/stok-bahan"
	tautanpelacakan "wangikiloan/backend/features/tautan-pelacakan"
	transfer "wangikiloan/backend/features/transfer"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

func jalankanMigrasi(ctx context.Context, db *sql.DB) error {
	goose.SetBaseFS(migrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		return err
	}
	return goose.UpContext(ctx, db, "migrations")
}

// pulihDariPanic dan corsSederhana menggantikan middleware bawaan Echo
// agar tidak menambah dependensi modul baru.
func pulihDariPanic(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) (err error) {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("panic: %v", r)
				err = c.JSON(http.StatusInternalServerError, map[string]string{"pesan": "terjadi kesalahan di server"})
			}
		}()
		return next(c)
	}
}

func corsSederhana(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		h := c.Response().Header()
		h.Set("Access-Control-Allow-Origin", "*")
		h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		if c.Request().Method == http.MethodOptions {
			return c.NoContent(http.StatusNoContent)
		}
		return next(c)
	}
}

// buatServer merakit router sesuai konfigurasi produk.
func buatServer(db *sql.DB, cfg configloader.Konfigurasi) *echo.Echo {
	app := core.NewApp(db, cfg)
	e := echo.New()
	e.HideBanner = true
	e.Use(pulihDariPanic)
	e.Use(corsSederhana)
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			err := next(c)
			if err == nil && c.Request().Method != "GET" && c.Response().Status >= 200 && c.Response().Status < 300 && c.Path() != "" && c.Path() != "/api/auth/login" {
				p := core.PegawaiMasuk(c)
				if p.ID > 0 {
					aksi := map[string]string{"POST": "BUAT", "PATCH": "UBAH", "PUT": "UBAH", "DELETE": "HAPUS"}[c.Request().Method]
					app.Audit(c.Request().Context(), p.ID, aksi, "api", c.Path(), nil, map[string]any{"metode": c.Request().Method, "status": c.Response().Status})
				}
			}
			return err
		}
	})

	e.GET("/healthz", func(c echo.Context) error {
		if db == nil {
			return c.JSON(http.StatusServiceUnavailable, map[string]string{"status": "basis data tidak terjangkau"})
		}
		pingCtx, batal := context.WithTimeout(c.Request().Context(), 3*time.Second)
		defer batal()
		if err := db.PingContext(pingCtx); err != nil {
			return c.JSON(http.StatusServiceUnavailable, map[string]string{"status": "basis data tidak terjangkau"})
		}
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})
	e.GET("/api/config", func(c echo.Context) error {
		// Nama dan logo gerai ikut publik supaya halaman login dan
		// pelacakan mengikuti Pengaturan Gerai tanpa perlu masuk.
		namaGerai, logoGerai := "WangiKiloan", ""
		if db != nil {
			pengaturan := app.PengaturanTeksBanyak(c.Request().Context(), "gerai.nama", "gerai.logo")
			if pengaturan["gerai.nama"] != "" {
				namaGerai = pengaturan["gerai.nama"]
			}
			logoGerai = pengaturan["gerai.logo"]
		}
		return c.JSON(http.StatusOK, map[string]any{
			"product":         cfg.Product,
			"totalFitur":      cfg.TotalFitur(),
			"fiturWajib":      configloader.FiturWajib,
			"fiturOpsional":   cfg.Features,
			"skemaPembayaran": cfg.SkemaPembayaran(),
			"namaGerai":       namaGerai,
			"logoGerai":       logoGerai,
		})
	})

	// Fitur inti, selalu aktif di semua paket.
	app.DaftarkanAuth(e)
	app.DaftarkanMaster(e)
	app.DaftarkanTransaksi(e)
	app.DaftarkanPembayaran(e)
	app.DaftarkanLaporanHarian(e)
	app.DaftarkanModular(e)

	// Modul fitur opsional, hanya bila dipilih konfigurasi produk.
	if cfg.Aktif(configloader.FiturItemPakaian) {
		itempakaian.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturPelacakan) {
		tautanpelacakan.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturWhatsapp) {
		notifikasiwhatsapp.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturPengingat) {
		pengingatpelanggan.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturPaketLangganan) {
		paketlangganan.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturPromoVoucher) {
		promovoucher.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturLoyalitas) {
		programloyalitas.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturAntarJemput) {
		antarjemput.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturBanyakCabang) {
		banyakcabang.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturAbsensiKomisi) {
		absensikomisi.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturStokBahan) {
		stokbahan.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturLaporanLanjutan) {
		laporanlanjutan.Daftarkan(e, app)
	}
	if cfg.Aktif(configloader.FiturTransfer) || cfg.Aktif(configloader.FiturQris) {
		transfer.Daftarkan(e, app)
	}
	return e
}

func main() {
	ctx := context.Background()

	pathKonfigurasi := os.Getenv("PRODUCT_CONFIG")
	if pathKonfigurasi == "" {
		pathKonfigurasi = "/app/config/p1-dasar.json"
	}
	konfigurasi, err := configloader.Muat(pathKonfigurasi)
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
	// Pool koneksi wajar: request sejajar memakai ulang koneksi yang
	// sudah terbuka, tidak membuka koneksi TLS baru per query.
	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(10)
	db.SetConnMaxLifetime(30 * time.Minute)
	db.SetConnMaxIdleTime(5 * time.Minute)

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

	// Mode binary, dipakai entrypoint.sh berurutan: migrate, seed, serve.
	// Tanpa argumen ketiganya dijalankan sekaligus seperti sebelumnya,
	// supaya `go run .` pengembangan tetap satu perintah.
	mode := ""
	if len(os.Args) > 1 {
		mode = os.Args[1]
	}
	switch mode {
	case "", "migrate", "seed", "serve":
	default:
		log.Fatalf("mode tidak dikenal %q, pilihan: migrate, seed, seed --demo, serve", mode)
	}
	paksaDemo := len(os.Args) > 2 && os.Args[2] == "--demo"

	if mode == "" || mode == "migrate" {
		if err := jalankanMigrasi(ctx, db); err != nil {
			log.Fatalf("migrasi gagal: %v", err)
		}
		log.Println("migrasi selesai")
	}
	if mode == "migrate" {
		return
	}
	if mode == "" || mode == "seed" {
		if err := core.SeedBase(ctx, db); err != nil {
			log.Fatalf("seed dasar gagal: %v", err)
		}
		log.Println("seed dasar selesai")
		if paksaDemo || strings.EqualFold(os.Getenv("SEED_DEMO"), "true") {
			if err := core.SeedDemo(ctx, db, konfigurasi); err != nil {
				log.Fatalf("seed demo gagal: %v", err)
			}
			log.Println("seed demo selesai")
		}
		// Owner sesudah demo: kredensial .env menang atas fallback demo.
		usernameOwner, dariEnv, err := core.SeedOwner(ctx, db)
		if err != nil {
			log.Fatalf("seed owner gagal: %v", err)
		}
		if dariEnv {
			log.Printf("seed owner selesai: %s (dari .env)", usernameOwner)
		} else {
			log.Printf("seed owner selesai: %s (fallback demo, isi OWNER_* di .env untuk produksi)", usernameOwner)
		}
	}
	if mode == "seed" {
		return
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Printf("%s jalan di port %s dengan %d fitur", konfigurasi.Product, port, konfigurasi.TotalFitur())
	log.Fatal(buatServer(db, konfigurasi).Start(":" + port))
}

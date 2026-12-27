// Package core berisi fitur inti WangiKiloan yang selalu aktif di semua
// paket: autentikasi, pelanggan, layanan, transaksi, pembayaran dasar,
// status proses, pengambilan, nota, dan laporan harian. Modul fitur
// opsional tinggal di backend/features dan hanya didaftarkan bila aktif
// di konfigurasi produk, sehingga endpoint-nya menjawab 404 (FR-CFG-02).
package core

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/labstack/echo/v4"
	"golang.org/x/crypto/argon2"

	configloader "wangikiloan/backend/config-loader"
)

// WIB adalah zona waktu tampilan seluruh produk (NFR-05).
var WIB = time.FixedZone("WIB", 7*60*60)

// MasaSesi mengikuti SRS Bab 9.1 dan NFR-08.
const MasaSesi = 8 * time.Hour

type App struct {
	DB     *sql.DB
	Config configloader.Konfigurasi

	cacheMu      sync.RWMutex
	configCache  map[string]string
	configExpiry time.Time
	menuCache    map[int64]menuCacheEntry
}

type menuCacheEntry struct {
	data   []map[string]any
	expiry time.Time
}

func NewApp(db *sql.DB, cfg configloader.Konfigurasi) *App {
	return &App{DB: db, Config: cfg}
}

// Pegawai adalah identitas pegawai yang sedang masuk.
type Pegawai struct {
	ID       int64
	CabangID sql.NullInt64
	Username string
	Nama     string
	Telepon  string
	Jabatan  string
	Peran    []string
	Aktif    bool
}

func (p Pegawai) PunyaPeran(kode string) bool {
	for _, r := range p.Peran {
		if r == kode {
			return true
		}
	}
	return false
}
func (p Pegawai) PeranUtama() string {
	for _, utama := range []string{"PEMILIK", "ADMIN_CABANG", "KASIR"} {
		if p.PunyaPeran(utama) {
			return utama
		}
	}
	return ""
}

const kunciPegawai = "pegawaiMasuk"

// Galat adalah kesalahan API dengan kode HTTP dan pesan Bahasa Indonesia.
type Galat struct {
	Kode  int
	Pesan string
}

func (g *Galat) Error() string { return g.Pesan }

func GalatBaru(kode int, format string, args ...any) *Galat {
	return &Galat{Kode: kode, Pesan: fmt.Sprintf(format, args...)}
}

func TidakDitemukan(nama string) *Galat {
	return GalatBaru(http.StatusNotFound, "%s tidak ditemukan", nama)
}

func Validasi(format string, args ...any) *Galat {
	return GalatBaru(http.StatusUnprocessableEntity, format, args...)
}

// TulisGalat menulis jawaban galat seragam {"pesan": "..."}.
func TulisGalat(c echo.Context, err error) error {
	var g *Galat
	if errors.As(err, &g) {
		return c.JSON(g.Kode, map[string]string{"pesan": g.Pesan})
	}
	if errors.Is(err, sql.ErrNoRows) {
		return c.JSON(http.StatusNotFound, map[string]string{"pesan": "data tidak ditemukan"})
	}
	c.Logger().Error(err)
	return c.JSON(http.StatusInternalServerError, map[string]string{"pesan": "terjadi kesalahan di server"})
}

// BindJSON membaca badan permintaan JSON, galatnya menjadi 400.
func BindJSON(c echo.Context, tujuan any) error {
	if err := c.Bind(tujuan); err != nil {
		return GalatBaru(http.StatusBadRequest, "badan permintaan JSON tidak valid")
	}
	return nil
}

// IDParam membaca parameter path bilangan bulat.
func IDParam(c echo.Context, nama string) (int64, error) {
	id, err := strconv.ParseInt(c.Param(nama), 10, 64)
	if err != nil || id <= 0 {
		return 0, GalatBaru(http.StatusBadRequest, "parameter %s tidak valid", nama)
	}
	return id, nil
}

// --- Kata sandi dan token ---

func HashKataSandi(kataSandi string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(kataSandi), salt, 1, 64*1024, 4, 32)
	return fmt.Sprintf("$argon2id$v=19$m=65536,t=1,p=4$%s$%s",
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(hash)), nil
}

// VerifikasiKataSandi memeriksa kata sandi terhadap hash argon2id format PHC
// yang dihasilkan HashKataSandi.
func VerifikasiKataSandi(kataSandi, tersimpan string) bool {
	bagian := strings.Split(tersimpan, "$")
	if len(bagian) != 6 || bagian[1] != "argon2id" {
		return false
	}
	var memori, waktu uint32
	var paralel uint8
	if _, err := fmt.Sscanf(bagian[3], "m=%d,t=%d,p=%d", &memori, &waktu, &paralel); err != nil {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(bagian[4])
	if err != nil {
		return false
	}
	hashTersimpan, err := base64.RawStdEncoding.DecodeString(bagian[5])
	if err != nil {
		return false
	}
	hash := argon2.IDKey([]byte(kataSandi), salt, waktu, memori, paralel, uint32(len(hashTersimpan)))
	return subtle.ConstantTimeCompare(hash, hashTersimpan) == 1
}

// TokenAcak membuat token heksadesimal dari n byte acak kriptografis.
func TokenAcak(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func HashToken(token string) string {
	jumlah := sha256.Sum256([]byte(token))
	return hex.EncodeToString(jumlah[:])
}

// --- Middleware dan hak akses ---

// WajibMasuk memeriksa header Authorization: Bearer <token sesi>.
func (a *App) WajibMasuk(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		// Middleware grup tanpa awalan ikut jalan untuk path yang tidak
		// terdaftar; endpoint fitur nonaktif harus menjawab 404, bukan 401.
		if c.Path() == "" || c.Path() == "/*" || c.Path() == "/" {
			return c.JSON(http.StatusNotFound, map[string]string{"pesan": "endpoint tidak ditemukan atau fitur tidak aktif"})
		}
		header := c.Request().Header.Get("Authorization")
		token := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
		if token == "" || token == header {
			return c.JSON(http.StatusUnauthorized, map[string]string{"pesan": "silakan masuk terlebih dahulu"})
		}
		var p Pegawai
		var daftarPeran string
		var terakhirDipakai time.Time
		var alamatIPTersimpan string
		err := a.DB.QueryRowContext(c.Request().Context(), `
			SELECT pg.id, pg.cabang_id, pg.username, pg.nama, pg.nomor_telepon,
			       pg.jabatan, pg.status_aktif,
			       COALESCE((SELECT string_agg(pp.peran_kode, ',' ORDER BY pr.urutan)
			                 FROM peran_pegawai pp JOIN peran pr ON pr.kode=pp.peran_kode
			                 WHERE pp.pegawai_id=pg.id), ''),
			       COALESCE(s.terakhir_dipakai_pada, 'epoch'::timestamptz),
			       COALESCE(s.alamat_ip, '')
			FROM sesi_pegawai s
			JOIN pegawai pg ON pg.id = s.pegawai_id
			WHERE s.token_hash = $1 AND s.kedaluwarsa_pada > now()`,
			HashToken(token)).Scan(&p.ID, &p.CabangID, &p.Username, &p.Nama,
			&p.Telepon, &p.Jabatan, &p.Aktif, &daftarPeran, &terakhirDipakai, &alamatIPTersimpan)
		if daftarPeran != "" {
			p.Peran = strings.Split(daftarPeran, ",")
		}
		// UPDATE sesi ditrottle: hanya bila sudah lima menit atau IP
		// berubah, supaya GET daftar tidak membayar query tulis tiap
		// request. Pemeriksaan sesi di atas tetap tiap request.
		if err == nil && (time.Since(terakhirDipakai) > 5*time.Minute || alamatIPTersimpan != c.RealIP()) {
			_, _ = a.DB.ExecContext(c.Request().Context(),
				`UPDATE sesi_pegawai SET terakhir_dipakai_pada=now(), alamat_ip=$2 WHERE token_hash=$1`,
				HashToken(token), c.RealIP())
		}
		if err != nil {
			return c.JSON(http.StatusUnauthorized, map[string]string{"pesan": "sesi tidak berlaku, silakan masuk kembali"})
		}
		if !p.Aktif {
			return c.JSON(http.StatusUnauthorized, map[string]string{"pesan": "akun pegawai tidak aktif"})
		}
		c.Set(kunciPegawai, p)
		return next(c)
	}
}

// PegawaiMasuk mengambil pegawai dari konteks, wajib sesudah WajibMasuk.
func PegawaiMasuk(c echo.Context) Pegawai {
	p, _ := c.Get(kunciPegawai).(Pegawai)
	return p
}

// Pengelola menentukan pegawai berwenang menjalankan fungsi pengelolaan:
// tanpa fitur Hak Akses semua pegawai yang masuk berwenang (FR-USR-03),
// dengan fitur itu hanya Pemilik (Bab 5).
func (a *App) Pengelola(p Pegawai) bool {
	if !a.Config.Aktif(configloader.FiturHakAkses) {
		return true
	}
	return p.PunyaPeran("PEMILIK") || p.PunyaPeran("ADMIN_CABANG")
}

// WajibPengelola menolak pegawai di luar hak pengelolaan dengan 403.
func (a *App) WajibPengelola(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if !a.Pengelola(PegawaiMasuk(c)) {
			return c.JSON(http.StatusForbidden, map[string]string{"pesan": "fungsi ini hanya untuk pemilik"})
		}
		return next(c)
	}
}

// WajibPemilik hanya owner, untuk checklist dan pengaturan.
func (a *App) WajibPemilik(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if a.Config.Aktif(configloader.FiturHakAkses) && !PegawaiMasuk(c).PunyaPeran("PEMILIK") {
			return c.JSON(http.StatusForbidden, map[string]string{"pesan": "fungsi ini hanya untuk pemilik"})
		}
		return next(c)
	}
}

// WajibMenu menegakkan peran_menu untuk menu pengelolaan. Di paket tanpa
// Hak Akses semua pegawai berwenang; pemilik selalu berwenang.
func (a *App) WajibMenu(menuKode, aksi string) echo.MiddlewareFunc {
	kolom := map[string]string{"buat": "bisa_buat", "baca": "bisa_baca", "ubah": "bisa_ubah", "hapus": "bisa_hapus"}[aksi]
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if !a.Config.Aktif(configloader.FiturHakAkses) {
				return next(c)
			}
			p := PegawaiMasuk(c)
			if p.PunyaPeran("PEMILIK") {
				return next(c)
			}
			var boleh bool
			err := a.DB.QueryRowContext(c.Request().Context(),
				`SELECT COALESCE(bool_or(pm.`+kolom+`),false) FROM peran_menu pm
				 JOIN peran_pegawai pp ON pp.peran_kode=pm.peran_kode
				 WHERE pp.pegawai_id=$1 AND pm.menu_kode=$2`, p.ID, menuKode).Scan(&boleh)
			if err != nil || !boleh {
				return c.JSON(http.StatusForbidden, map[string]string{"pesan": "menu ini tidak diberikan untuk peran Anda"})
			}
			return next(c)
		}
	}
}

// WajibMenuAny lolos bila salah satu menu memberi izin aksi.
func (a *App) WajibMenuAny(aksi string, menuKode ...string) echo.MiddlewareFunc {
	kolom := map[string]string{"buat": "bisa_buat", "baca": "bisa_baca", "ubah": "bisa_ubah", "hapus": "bisa_hapus"}[aksi]
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if !a.Config.Aktif(configloader.FiturHakAkses) {
				return next(c)
			}
			p := PegawaiMasuk(c)
			if p.PunyaPeran("PEMILIK") {
				return next(c)
			}
			var boleh bool
			tempat := make([]string, len(menuKode))
			args := []any{p.ID}
			for i, kode := range menuKode {
				tempat[i] = fmt.Sprintf("$%d", i+2)
				args = append(args, kode)
			}
			err := a.DB.QueryRowContext(c.Request().Context(), `SELECT COALESCE(bool_or(pm.`+kolom+`),false) FROM peran_menu pm JOIN peran_pegawai pp ON pp.peran_kode=pm.peran_kode WHERE pp.pegawai_id=$1 AND pm.menu_kode IN (`+strings.Join(tempat, ",")+`)`, args...).Scan(&boleh)
			if err != nil || !boleh {
				return c.JSON(http.StatusForbidden, map[string]string{"pesan": "menu ini tidak diberikan untuk peran Anda"})
			}
			return next(c)
		}
	}
}

// WajibPeran membatasi endpoint ke peran tertentu bila fitur Hak Akses
// aktif; tanpa fitur itu semua pegawai yang masuk boleh (FR-USR-03).
func (a *App) WajibPeran(peran ...string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if !a.Config.Aktif(configloader.FiturHakAkses) {
				return next(c)
			}
			p := PegawaiMasuk(c)
			for _, r := range peran {
				if p.PunyaPeran(r) {
					return next(c)
				}
			}
			return c.JSON(http.StatusForbidden, map[string]string{"pesan": "peran Anda tidak berhak mengakses fungsi ini"})
		}
	}
}

// CabangTerbatas mengembalikan cabang yang membatasi pegawai non-pemilik
// pada produk Banyak Cabang, atau 0 bila tidak terbatas (FR-ACL-01).
func (a *App) CabangTerbatas(p Pegawai) int64 {
	if a.Config.Aktif(configloader.FiturBanyakCabang) &&
		a.Config.Aktif(configloader.FiturHakAkses) &&
		!p.PunyaPeran("PEMILIK") && p.CabangID.Valid {
		return p.CabangID.Int64
	}
	return 0
}

// --- Pembantu format ---

// FormatRupiah menulis uang gaya Indonesia, misalnya Rp24.500 (NFR-05).
func FormatRupiah(nilai int64) string {
	negatif := nilai < 0
	if negatif {
		nilai = -nilai
	}
	angka := strconv.FormatInt(nilai, 10)
	var b strings.Builder
	for i, r := range angka {
		if i > 0 && (len(angka)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(r)
	}
	if negatif {
		return "-Rp" + b.String()
	}
	return "Rp" + b.String()
}

// WaktuJSON memformat waktu sebagai RFC3339 zona WIB.
func WaktuJSON(t time.Time) string {
	return t.In(WIB).Format(time.RFC3339)
}

func WaktuJSONNull(t sql.NullTime) any {
	if !t.Valid {
		return nil
	}
	return WaktuJSON(t.Time)
}

// TanggalHariIniWIB mengembalikan tanggal hari ini menurut WIB.
func TanggalHariIniWIB() time.Time {
	sekarang := time.Now().In(WIB)
	return time.Date(sekarang.Year(), sekarang.Month(), sekarang.Day(), 0, 0, 0, 0, WIB)
}

// TanggalSaja menormalkan waktu ke tanggal kalender WIB tengah malam,
// untuk membandingkan kolom DATE basis data dengan hari ini.
func TanggalSaja(t time.Time) time.Time {
	t = t.In(WIB)
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, WIB)
}

// UraiTanggal membaca tanggal yyyy-MM-dd.
func UraiTanggal(s string) (time.Time, error) {
	return time.ParseInLocation("2006-01-02", s, WIB)
}

// DalamTransaksi menjalankan fn di dalam satu transaksi basis data.
func (a *App) DalamTransaksi(ctx context.Context, fn func(tx *sql.Tx) error) error {
	tx, err := a.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

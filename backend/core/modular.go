package core

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	configloader "wangikiloan/backend/config-loader"
)

//go:embed data/wilayah-jawa-barat.json
var regionDataset []byte

type MenuDeclaration struct {
	Code, Label, Icon, Path, Feature, Parent string
	Order                                    int
	Admin, Cashier                           [4]bool // create, read, update, delete
}

// MenuGroupDeclaration adalah menu pengelompok dropdown di sidebar. Parent
// bukan halaman: path kosong, tidak masuk checklist peran menu, dan hanya
// tampil bila ada anaknya yang lolos gating paket dan peran.
type MenuGroupDeclaration struct {
	Code, Label, Icon string
	Order             int
}

var MenuGroups = []MenuGroupDeclaration{
	{"grup-operasional", "Operasional", "layers", 50},
	{"grup-promosi", "Promo", "gift", 60},
	{"grup-pengelolaan", "Pengelolaan", "briefcase", 70},
	{"grup-laporan", "Laporan", "chart", 80},
	{"grup-pengaturan", "Pengaturan", "settings", 90},
}

// Label pendek hanya untuk bottom navbar mobile yang sempit.
var shortMenuLabels = map[string]string{
	"pengambilan": "Ambil",
	"layanan":     "Layanan",
}

var fullAccess = [4]bool{true, true, true, true}
var readOnlyAccess = [4]bool{false, true, false, false}
var manageAccess = [4]bool{true, true, true, false}
var noAccess = [4]bool{}

var MenuDeclarations = []MenuDeclaration{
	{"transaksi", "Transaksi", "receipt", "/transaksi", "", "", 10, fullAccess, manageAccess},
	{"pengambilan", "Pengambilan", "package-check", "/pengambilan", "", "", 20, fullAccess, manageAccess},
	{"pelanggan", "Pelanggan", "users", "/pelanggan", "", "", 30, fullAccess, manageAccess},
	{"layanan", "Layanan dan Tarif", "tags", "/layanan", "", "", 40, fullAccess, readOnlyAccess},
	{"antar-jemput", "Antar Jemput", "truck", "/antar-jemput", configloader.FiturAntarJemput, "grup-operasional", 51, fullAccess, manageAccess},
	{"pengingat", "Pengingat Pelanggan", "bell", "/pengingat", configloader.FiturPengingat, "grup-operasional", 52, fullAccess, [4]bool{false, true, true, false}},
	{"promo-voucher", "Promo dan Voucher", "ticket", "/promo", configloader.FiturPromoVoucher, "grup-promosi", 61, fullAccess, readOnlyAccess},
	{"paket-langganan", "Paket Langganan", "wallet", "/langganan", configloader.FiturPaketLangganan, "grup-promosi", 62, fullAccess, manageAccess},
	{"program-loyalitas", "Program Loyalitas", "star", "/loyalitas", configloader.FiturLoyalitas, "grup-promosi", 63, fullAccess, readOnlyAccess},
	{"pegawai", "Pegawai", "id-card", "/pegawai", "", "grup-pengelolaan", 71, manageAccess, noAccess},
	{"absensi-komisi", "Absensi dan Komisi", "calendar-check", "/absensi", configloader.FiturAbsensiKomisi, "grup-pengelolaan", 72, fullAccess, [4]bool{true, true, false, false}},
	{"cabang", "Cabang", "store", "/cabang", configloader.FiturBanyakCabang, "grup-pengelolaan", 73, manageAccess, noAccess},
	{"stok-bahan", "Stok Bahan", "boxes", "/stok", configloader.FiturStokBahan, "grup-pengelolaan", 74, fullAccess, [4]bool{false, true, true, false}},
	{"laporan-harian", "Laporan Harian", "chart", "/laporan/harian", "", "grup-laporan", 81, readOnlyAccess, readOnlyAccess},
	{"laporan-lanjutan", "Laporan Bisnis", "chart-line", "/laporan/bisnis", configloader.FiturLaporanLanjutan, "grup-laporan", 82, readOnlyAccess, noAccess},
	{"pengaturan", "Pengaturan Gerai", "settings", "/pengaturan", "", "grup-pengaturan", 91, noAccess, noAccess},
	{"peran-menu", "Peran dan Menu", "shield", "/pengaturan/peran-menu", "", "grup-pengaturan", 92, noAccess, noAccess},
	{"log-audit", "Log Audit", "history", "/pengaturan/audit", "", "grup-pengaturan", 93, noAccess, noAccess},
}

type SettingDeclaration struct {
	Key, Label, Type, Group, Feature string
	Default                          any
}

var SettingDeclarations = []SettingDeclaration{
	{"gerai.nama", "Nama Gerai", "teks", "Gerai", "", "WangiKiloan"},
	{"gerai.logo", "Logo Gerai", "gambar", "Gerai", "", ""},
	{"transfer.namaBank", "Nama Bank", "teks", "Transfer", configloader.FiturTransfer, ""},
	{"transfer.nomorRekening", "Nomor Rekening", "teks", "Transfer", configloader.FiturTransfer, ""},
	{"transfer.atasNamaRekening", "Atas Nama Rekening", "teks", "Transfer", configloader.FiturTransfer, ""},
	{"qris.gambar", "Gambar QRIS", "gambar", "QRIS", configloader.FiturQris, ""},
	{"whatsapp.templatSiapDiambil", "Templat WhatsApp Siap Diambil", "teks-panjang", "WhatsApp", configloader.FiturWhatsapp, "Halo {nama}, cucian Anda dengan nomor nota {nomorNota} sudah siap diambil. Sisa tagihan {sisaTagihan}. Lacak status cucian Anda di {tautanPelacakan}"},
	{"pengingat.batasHari", "Batas Hari Pengingat", "angka", "Pengingat", configloader.FiturPengingat, 3},
	{"komisi.persen", "Persen Komisi", "angka", "Komisi", configloader.FiturAbsensiKomisi, 5},
}

func (a *App) FeatureEnabled(fitur string) bool { return fitur == "" || a.Config.Aktif(fitur) }

// SeedBase berjalan tiap start: peran, menu, peran_menu bawaan yang belum
// ada, pengaturan bawaan, dan subpohon wilayah provinsi terkunci.
// Ia tidak menimpa label/aktif menu dan hasil checklist owner; urutan
// dan induk mengikuti deklarasi supaya pengelompokan selalu konsisten.
func SeedBase(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Semua deklarasi ditulis dalam segelintir query multi-baris.
	// Seed ini berjalan tiap start, dan di Railway tiap round trip
	// ke Postgres terasa, jadi jangan kembali ke insert satu-satu.
	if _, err := tx.ExecContext(ctx, `INSERT INTO peran(kode,nama,deskripsi,urutan) VALUES
		('PEMILIK','Pemilik','Semua menu, checklist peran menu hanya di owner',1),
		('ADMIN_CABANG','Admin Cabang','Mengelola cabang sendiri',2),
		('KASIR','Kasir','Operasional transaksi dan pembayaran',3)
		ON CONFLICT(kode) DO UPDATE SET nama=EXCLUDED.nama,deskripsi=EXCLUDED.deskripsi,urutan=EXCLUDED.urutan`); err != nil {
		return err
	}

	// Menu induk dan daun dalam satu upsert.
	var menuSQL strings.Builder
	menuSQL.WriteString(`INSERT INTO menu(kode,label,label_pendek,ikon,path,urutan,kode_fitur,induk_kode) VALUES `)
	var menuArgs []any
	baris := 0
	tambahMenu := func(kode, label, labelPendek, ikon, path string, urutan int, fitur, induk any) {
		if baris > 0 {
			menuSQL.WriteString(",")
		}
		awal := baris * 8
		fmt.Fprintf(&menuSQL, "($%d,$%d,$%d,$%d,$%d,$%d,$%d,$%d)",
			awal+1, awal+2, awal+3, awal+4, awal+5, awal+6, awal+7, awal+8)
		menuArgs = append(menuArgs, kode, label, labelPendek, ikon, path, urutan, fitur, induk)
		baris++
	}
	for _, g := range MenuGroups {
		tambahMenu(g.Code, g.Label, "", g.Icon, "", g.Order, nil, nil)
	}
	for _, m := range MenuDeclarations {
		var fitur, induk any
		if m.Feature != "" {
			fitur = m.Feature
		}
		if m.Parent != "" {
			induk = m.Parent
		}
		tambahMenu(m.Code, m.Label, shortMenuLabels[m.Code], m.Icon, m.Path, m.Order, fitur, induk)
	}
	menuSQL.WriteString(` ON CONFLICT(kode) DO UPDATE SET
		label_pendek=EXCLUDED.label_pendek,ikon=EXCLUDED.ikon,path=EXCLUDED.path,
		urutan=EXCLUDED.urutan,kode_fitur=EXCLUDED.kode_fitur,induk_kode=EXCLUDED.induk_kode`)
	if _, err := tx.ExecContext(ctx, menuSQL.String(), menuArgs...); err != nil {
		return err
	}
	// Parent bukan halaman, tidak boleh punya baris checklist.
	grupKode := make([]string, 0, len(MenuGroups))
	for _, g := range MenuGroups {
		grupKode = append(grupKode, g.Code)
	}
	if _, err := tx.ExecContext(ctx,
		`DELETE FROM peran_menu WHERE menu_kode = ANY($1)`, grupKode); err != nil {
		return err
	}

	// Checklist bawaan: hanya baris yang belum ada, hasil owner utuh.
	var izinSQL strings.Builder
	izinSQL.WriteString(`INSERT INTO peran_menu(peran_kode,menu_kode,bisa_buat,bisa_baca,bisa_ubah,bisa_hapus) VALUES `)
	var izinArgs []any
	baris = 0
	for _, m := range MenuDeclarations {
		for _, pasangan := range []struct {
			peran string
			izin  [4]bool
		}{{"PEMILIK", fullAccess}, {"ADMIN_CABANG", m.Admin}, {"KASIR", m.Cashier}} {
			if baris > 0 {
				izinSQL.WriteString(",")
			}
			awal := baris * 6
			fmt.Fprintf(&izinSQL, "($%d,$%d,$%d,$%d,$%d,$%d)",
				awal+1, awal+2, awal+3, awal+4, awal+5, awal+6)
			izinArgs = append(izinArgs, pasangan.peran, m.Code,
				pasangan.izin[0], pasangan.izin[1], pasangan.izin[2], pasangan.izin[3])
			baris++
		}
	}
	izinSQL.WriteString(` ON CONFLICT DO NOTHING`)
	if _, err := tx.ExecContext(ctx, izinSQL.String(), izinArgs...); err != nil {
		return err
	}

	var aturSQL strings.Builder
	aturSQL.WriteString(`INSERT INTO pengaturan(kunci,nilai) VALUES `)
	var aturArgs []any
	for i, p := range SettingDeclarations {
		if i > 0 {
			aturSQL.WriteString(",")
		}
		fmt.Fprintf(&aturSQL, "($%d,$%d)", i*2+1, i*2+2)
		b, _ := json.Marshal(p.Default)
		aturArgs = append(aturArgs, p.Key, b)
	}
	aturSQL.WriteString(` ON CONFLICT DO NOTHING`)
	if _, err := tx.ExecContext(ctx, aturSQL.String(), aturArgs...); err != nil {
		return err
	}

	// Wilayah: hanya seed bila subpohon belum lengkap, dan bila perlu
	// seluruh 6.612 baris masuk dalam satu query unnest.
	var jumlah int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM wilayah WHERE kode='32' OR kode LIKE '32.%'`).Scan(&jumlah); err != nil {
		return err
	}
	var ds struct {
		Wilayah [][]string `json:"wilayah"`
	}
	if err := json.Unmarshal(regionDataset, &ds); err != nil {
		return err
	}
	if jumlah < len(ds.Wilayah) {
		kode := make([]string, len(ds.Wilayah))
		nama := make([]string, len(ds.Wilayah))
		tingkat := make([]string, len(ds.Wilayah))
		induk := make([]string, len(ds.Wilayah))
		for i, r := range ds.Wilayah {
			kode[i], nama[i], tingkat[i], induk[i] = r[0], r[1], r[2], r[3]
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO wilayah(kode,nama,tingkat,kode_induk)
			SELECT k,n,t,NULLIF(i,'') FROM unnest($1::text[],$2::text[],$3::text[],$4::text[]) AS u(k,n,t,i)
			ON CONFLICT(kode) DO UPDATE SET nama=EXCLUDED.nama`,
			kode, nama, tingkat, induk); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (a *App) Audit(ctx context.Context, pegawaiID int64, aksi, entitas, entitasID string, sebelum, sesudah any) {
	b1, _ := json.Marshal(sebelum)
	b2, _ := json.Marshal(sesudah)
	var pid any
	if pegawaiID > 0 {
		pid = pegawaiID
	}
	_, _ = a.DB.ExecContext(ctx, `INSERT INTO log_audit(pegawai_id,aksi,entitas,entitas_id,sebelum,sesudah)
		VALUES($1,$2,$3,$4,$5,$6)`, pid, aksi, entitas, entitasID, nullJSON(b1, sebelum), nullJSON(b2, sesudah))
}
func nullJSON(b []byte, v any) any {
	if v == nil {
		return nil
	}
	return b
}

func (a *App) NilaiPengaturan(ctx context.Context, kunci string) (json.RawMessage, bool) {
	var raw []byte
	if err := a.DB.QueryRowContext(ctx, `SELECT nilai FROM pengaturan WHERE kunci=$1`, kunci).Scan(&raw); err != nil {
		for _, p := range SettingDeclarations {
			if p.Key == kunci {
				b, _ := json.Marshal(p.Default)
				return b, true
			}
		}
		return nil, false
	}
	return raw, true
}
func (a *App) PengaturanTeks(ctx context.Context, kunci string) string {
	raw, _ := a.NilaiPengaturan(ctx, kunci)
	var s string
	_ = json.Unmarshal(raw, &s)
	return s
}

// PengaturanTeksBanyak mengambil beberapa kunci teks dalam satu query,
// dipakai /api/config supaya nama dan logo gerai tidak dua round trip.
func (a *App) PengaturanTeksBanyak(ctx context.Context, kunci ...string) map[string]string {
	// Cache singkat nama dan logo gerai untuk /api/config. Pengaturan
	// yang disimpan lewat SimpanPengaturan mengosongkan cache ini.
	a.cacheMu.RLock()
	if a.configCache != nil && time.Now().Before(a.configExpiry) {
		hasil := map[string]string{}
		for _, k := range kunci {
			if v, ok := a.configCache[k]; ok {
				hasil[k] = v
			}
		}
		a.cacheMu.RUnlock()
		if len(hasil) == len(kunci) {
			return hasil
		}
	} else {
		a.cacheMu.RUnlock()
	}
	hasil := map[string]string{}
	for _, k := range kunci {
		for _, p := range SettingDeclarations {
			if p.Key == k {
				if teks, ok := p.Default.(string); ok {
					hasil[k] = teks
				}
			}
		}
	}
	rows, err := a.DB.QueryContext(ctx, `SELECT kunci, nilai FROM pengaturan WHERE kunci = ANY($1)`, kunci)
	if err != nil {
		return hasil
	}
	defer rows.Close()
	for rows.Next() {
		var k string
		var raw []byte
		if rows.Scan(&k, &raw) == nil {
			var teks string
			if json.Unmarshal(raw, &teks) == nil {
				hasil[k] = teks
			}
		}
	}
	a.cacheMu.Lock()
	a.configCache = hasil
	a.configExpiry = time.Now().Add(30 * time.Second)
	a.cacheMu.Unlock()
	return hasil
}

func (a *App) invalidateMenuCache() {
	a.cacheMu.Lock()
	a.menuCache = nil
	a.cacheMu.Unlock()
}
func (a *App) PengaturanAngka(ctx context.Context, kunci string) float64 {
	raw, _ := a.NilaiPengaturan(ctx, kunci)
	var n float64
	_ = json.Unmarshal(raw, &n)
	return n
}
func (a *App) SimpanPengaturan(ctx context.Context, kunci string, nilai any, pegawaiID int64) error {
	b, err := json.Marshal(nilai)
	if err != nil {
		return err
	}
	_, err = a.DB.ExecContext(ctx, `INSERT INTO pengaturan(kunci,nilai,diperbarui_oleh,diperbarui_pada)
		VALUES($1,$2,$3,now()) ON CONFLICT(kunci) DO UPDATE SET nilai=EXCLUDED.nilai,
		diperbarui_oleh=EXCLUDED.diperbarui_oleh,diperbarui_pada=now()`, kunci, b, pegawaiID)
	if err == nil {
		a.cacheMu.Lock()
		a.configCache = nil
		a.cacheMu.Unlock()
	}
	return err
}

// ProvinsiTerkunci diturunkan dari alamat cabang pusat (kolom
// cabang.pusat, cadangan kode PUSAT untuk data lama), bawaan Jawa Barat 32.
func (a *App) ProvinsiTerkunci(ctx context.Context) string {
	var kode string
	err := a.DB.QueryRowContext(ctx, `WITH RECURSIVE rantai AS (
		SELECT w.kode,w.tingkat,w.kode_induk FROM cabang c JOIN wilayah w ON w.kode=c.desa_kode
		WHERE c.id=(SELECT id FROM cabang ORDER BY pusat DESC, (kode_cabang='PUSAT') DESC, id LIMIT 1)
		UNION ALL SELECT w.kode,w.tingkat,w.kode_induk FROM wilayah w JOIN rantai r ON w.kode=r.kode_induk)
		SELECT kode FROM rantai WHERE tingkat='PROVINSI' LIMIT 1`).Scan(&kode)
	if err != nil || kode == "" {
		return "32"
	}
	return kode
}

func (a *App) DaftarkanModular(e *echo.Echo) {
	masuk := e.Group("", a.WajibMasuk)
	masuk.GET("/api/menu", a.menuSaya)
	masuk.GET("/api/role-menus", a.daftarPeranMenu, a.WajibPemilik)
	masuk.PUT("/api/role-menus/:peran", a.ubahPeranMenu, a.WajibPemilik)
	masuk.POST("/api/role-menus/:peran/reset", a.resetPeranMenu, a.WajibPemilik)
	masuk.GET("/api/pengaturan", a.daftarPengaturan, a.WajibMenu("pengaturan", "baca"))
	masuk.PUT("/api/pengaturan/:kunci", a.ubahPengaturan, a.WajibPemilik, a.WajibMenu("pengaturan", "ubah"))
	masuk.GET("/api/wilayah", a.daftarWilayah)
	masuk.GET("/api/wilayah/cari", a.cariWilayah)
	masuk.GET("/api/audit-logs", a.daftarAudit, a.WajibPemilik, a.WajibMenu("log-audit", "baca"))
	masuk.POST("/api/attachments", a.buatLampiran)
	masuk.GET("/api/attachments/:id", a.ambilLampiran)
}

func (a *App) menuSaya(c echo.Context) error {
	p := PegawaiMasuk(c)
	a.cacheMu.RLock()
	if entry, ok := a.menuCache[p.ID]; ok && time.Now().Before(entry.expiry) {
		data := entry.data
		a.cacheMu.RUnlock()
		return c.JSON(http.StatusOK, map[string]any{"data": data})
	}
	a.cacheMu.RUnlock()
	rows, err := a.DB.QueryContext(c.Request().Context(), `
		SELECT m.kode,m.label,m.label_pendek,m.ikon,m.path,m.urutan,COALESCE(m.kode_fitur,''),COALESCE(m.induk_kode,''),
		COALESCE(bool_or(pm.bisa_buat),false),COALESCE(bool_or(pm.bisa_baca),false),
		COALESCE(bool_or(pm.bisa_ubah),false),COALESCE(bool_or(pm.bisa_hapus),false)
		FROM menu m LEFT JOIN peran_menu pm ON pm.menu_kode=m.kode
		  AND pm.peran_kode IN (SELECT peran_kode FROM peran_pegawai WHERE pegawai_id=$1)
		WHERE m.aktif GROUP BY m.kode ORDER BY m.urutan,m.label`, p.ID)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	type barisMenu struct {
		kode, label, labelPendek, ikon, path, fitur, induk string
		urutan                                             int
		buat, bacaI, ubah, hapus                           bool
	}
	semua := []barisMenu{}
	for rows.Next() {
		var b barisMenu
		if err := rows.Scan(&b.kode, &b.label, &b.labelPendek, &b.ikon, &b.path, &b.urutan, &b.fitur, &b.induk, &b.buat, &b.bacaI, &b.ubah, &b.hapus); err != nil {
			return TulisGalat(c, err)
		}
		semua = append(semua, b)
	}
	if err := rows.Err(); err != nil {
		return TulisGalat(c, err)
	}
	// Saring daun dulu: fitur paket dan, di P3, peran. Owner first.
	daunLolos := map[string]bool{}
	indukTerpakai := map[string]bool{}
	for _, b := range semua {
		if b.path == "" || !a.FeatureEnabled(b.fitur) {
			continue
		}
		if a.Config.Aktif(configloader.FiturHakAkses) && !p.PunyaPeran("PEMILIK") && !b.bacaI && !b.buat && !b.ubah && !b.hapus {
			continue
		}
		daunLolos[b.kode] = true
		if b.induk != "" {
			indukTerpakai[b.induk] = true
		}
	}
	data := []map[string]any{}
	for _, b := range semua {
		adalahInduk := b.path == ""
		if adalahInduk && !indukTerpakai[b.kode] {
			continue
		}
		if !adalahInduk && !daunLolos[b.kode] {
			continue
		}
		buat, bacaI, ubah, hapus := b.buat, b.bacaI, b.ubah, b.hapus
		if p.PunyaPeran("PEMILIK") && !adalahInduk {
			buat, bacaI, ubah, hapus = true, true, true, true
		}
		var indukAny, fiturAny any
		if b.induk != "" {
			indukAny = b.induk
		}
		if b.fitur != "" {
			fiturAny = b.fitur
		}
		data = append(data, map[string]any{"kode": b.kode, "label": b.label, "labelPendek": b.labelPendek, "ikon": b.ikon, "path": b.path,
			"urutan": b.urutan, "kodeFitur": fiturAny, "indukKode": indukAny, "induk": adalahInduk,
			"izin": map[string]bool{"bisaBuat": buat, "bisaBaca": bacaI, "bisaUbah": ubah, "bisaHapus": hapus}})
	}
	a.cacheMu.Lock()
	if a.menuCache == nil {
		a.menuCache = map[int64]menuCacheEntry{}
	}
	a.menuCache[p.ID] = menuCacheEntry{data: data, expiry: time.Now().Add(30 * time.Second)}
	a.cacheMu.Unlock()
	return c.JSON(http.StatusOK, map[string]any{"data": data})
}

func (a *App) daftarPeranMenu(c echo.Context) error {
	rows, err := a.DB.QueryContext(c.Request().Context(), `
		SELECT pr.kode,pr.nama,m.kode,m.label,COALESCE(m.kode_fitur,''),m.urutan,
		COALESCE(pm.bisa_buat,false),COALESCE(pm.bisa_baca,false),COALESCE(pm.bisa_ubah,false),COALESCE(pm.bisa_hapus,false)
		FROM peran pr CROSS JOIN menu m LEFT JOIN peran_menu pm
		  ON pm.peran_kode=pr.kode AND pm.menu_kode=m.kode
		WHERE m.aktif AND m.path<>'' ORDER BY pr.urutan,m.urutan`)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	peranMap := map[string]map[string]any{}
	urutanPeran := []string{}
	for rows.Next() {
		var pk, pn, mk, ml, fitur string
		var urutan int
		var b, r, u, h bool
		if err := rows.Scan(&pk, &pn, &mk, &ml, &fitur, &urutan, &b, &r, &u, &h); err != nil {
			return TulisGalat(c, err)
		}
		if !a.FeatureEnabled(fitur) {
			continue
		}
		if _, ok := peranMap[pk]; !ok {
			peranMap[pk] = map[string]any{"kode": pk, "nama": pn, "terkunci": pk == "PEMILIK", "menu": []map[string]any{}}
			urutanPeran = append(urutanPeran, pk)
		}
		if pk == "PEMILIK" {
			b, r, u, h = true, true, true, true
		}
		peranMap[pk]["menu"] = append(peranMap[pk]["menu"].([]map[string]any),
			map[string]any{"kode": mk, "label": ml, "urutan": urutan, "bisaBuat": b, "bisaBaca": r, "bisaUbah": u, "bisaHapus": h})
	}
	data := []map[string]any{}
	for _, k := range urutanPeran {
		data = append(data, peranMap[k])
	}
	return c.JSON(http.StatusOK, map[string]any{"data": data})
}

type itemChecklist struct {
	Code      string `json:"kode"`
	BisaBuat  bool   `json:"bisaBuat"`
	BisaBaca  bool   `json:"bisaBaca"`
	BisaUbah  bool   `json:"bisaUbah"`
	BisaHapus bool   `json:"bisaHapus"`
}

func (a *App) ubahPeranMenu(c echo.Context) error {
	peran := strings.ToUpper(c.Param("peran"))
	if peran == "PEMILIK" {
		return TulisGalat(c, Validasi("peran PEMILIK terkunci, semua menu selalu milik owner"))
	}
	var req struct {
		Menu []itemChecklist `json:"menu"`
	}
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	var ada int
	if err := a.DB.QueryRowContext(ctx, `SELECT count(*) FROM peran WHERE kode=$1`, peran).Scan(&ada); err != nil || ada == 0 {
		return TulisGalat(c, TidakDitemukan("peran"))
	}
	err := a.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		for _, it := range req.Menu {
			var fitur sql.NullString
			var pathMenu string
			err := tx.QueryRowContext(ctx, `SELECT kode_fitur,path FROM menu WHERE kode=$1 AND aktif`, it.Code).Scan(&fitur, &pathMenu)
			if err == sql.ErrNoRows {
				return Validasi("menu %s tidak dikenal", it.Code)
			}
			if err == nil && pathMenu == "" {
				return Validasi("menu %s adalah induk pengelompok, bukan halaman", it.Code)
			}
			if err != nil {
				return err
			}
			if fitur.Valid && !a.Config.Aktif(fitur.String) && (it.BisaBuat || it.BisaBaca || it.BisaUbah || it.BisaHapus) {
				return Validasi("menu %s fiturnya tidak aktif di paket ini", it.Code)
			}
			if _, err := tx.ExecContext(ctx, `INSERT INTO peran_menu(peran_kode,menu_kode,bisa_buat,bisa_baca,bisa_ubah,bisa_hapus)
				VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(peran_kode,menu_kode) DO UPDATE SET
				bisa_buat=EXCLUDED.bisa_buat,bisa_baca=EXCLUDED.bisa_baca,bisa_ubah=EXCLUDED.bisa_ubah,bisa_hapus=EXCLUDED.bisa_hapus`,
				peran, it.Code, it.BisaBuat, it.BisaBaca, it.BisaUbah, it.BisaHapus); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return TulisGalat(c, err)
	}
	a.invalidateMenuCache()
	a.Audit(ctx, PegawaiMasuk(c).ID, "UBAH", "peran_menu", peran, nil, req.Menu)
	return c.JSON(http.StatusOK, map[string]any{"peran": peran, "pesan": "checklist peran menu diperbarui"})
}

func (a *App) resetPeranMenu(c echo.Context) error {
	peran := strings.ToUpper(c.Param("peran"))
	if peran == "PEMILIK" {
		return TulisGalat(c, Validasi("peran PEMILIK terkunci"))
	}
	ctx := c.Request().Context()
	for _, m := range MenuDeclarations {
		izin := noAccess
		if peran == "ADMIN_CABANG" {
			izin = m.Admin
		} else if peran == "KASIR" {
			izin = m.Cashier
		} else {
			return TulisGalat(c, TidakDitemukan("peran"))
		}
		if _, err := a.DB.ExecContext(ctx, `INSERT INTO peran_menu(peran_kode,menu_kode,bisa_buat,bisa_baca,bisa_ubah,bisa_hapus)
			VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(peran_kode,menu_kode) DO UPDATE SET
			bisa_buat=EXCLUDED.bisa_buat,bisa_baca=EXCLUDED.bisa_baca,bisa_ubah=EXCLUDED.bisa_ubah,bisa_hapus=EXCLUDED.bisa_hapus`,
			peran, m.Code, izin[0], izin[1], izin[2], izin[3]); err != nil {
			return TulisGalat(c, err)
		}
	}
	a.invalidateMenuCache()
	a.Audit(ctx, PegawaiMasuk(c).ID, "RESET", "peran_menu", peran, nil, nil)
	return c.JSON(http.StatusOK, map[string]any{"peran": peran, "pesan": "checklist dikembalikan ke bawaan"})
}

func (a *App) daftarPengaturan(c echo.Context) error {
	data := []map[string]any{}
	for _, p := range SettingDeclarations {
		if !a.FeatureEnabled(p.Feature) {
			continue
		}
		raw, _ := a.NilaiPengaturan(c.Request().Context(), p.Key)
		var nilai any
		_ = json.Unmarshal(raw, &nilai)
		data = append(data, map[string]any{"kunci": p.Key, "label": p.Label, "tipe": p.Type,
			"grup": p.Group, "nilai": nilai, "bawaan": p.Default})
	}
	return c.JSON(http.StatusOK, map[string]any{"data": data})
}

// validasiGambarPengaturan menerima kosong (hapus gambar), URL http(s),
// atau data URL gambar PNG/JPEG/WebP maksimal 2 MB. Tipe dan ukuran hanya
// terisi untuk data URL.
func validasiGambarPengaturan(nilai string) (tipe string, ukuran int, err error) {
	if nilai == "" || strings.HasPrefix(nilai, "https://") || strings.HasPrefix(nilai, "http://") {
		return "", 0, nil
	}
	for _, t := range []string{"image/png", "image/jpeg", "image/webp"} {
		if strings.HasPrefix(nilai, "data:"+t+";base64,") {
			tipe = t
		}
	}
	if tipe == "" {
		return "", 0, Validasi("gambar harus URL atau data URL PNG, JPEG, atau WebP")
	}
	isi, e := base64.StdEncoding.DecodeString(strings.TrimPrefix(nilai, "data:"+tipe+";base64,"))
	if e != nil || len(isi) == 0 || len(isi) > 2*1024*1024 {
		return "", 0, Validasi("ukuran gambar harus antara 1 byte dan 2 MB")
	}
	return tipe, len(isi), nil
}

// jenisLampiranPengaturan memetakan kunci gambar ke jenis lampiran.
func jenisLampiranPengaturan(kunci string) string {
	switch kunci {
	case "gerai.logo":
		return "LOGO_GERAI"
	case "qris.gambar":
		return "GAMBAR_QRIS"
	}
	return ""
}

// catatLampiranPengaturan menyimpan salinan lampiran untuk gambar yang
// masuk lewat pengaturan, menyatu dengan unggahan lampiran langsung.
func (a *App) catatLampiranPengaturan(ctx context.Context, kunci, nilai string, pegawaiID int64) error {
	jenis := jenisLampiranPengaturan(kunci)
	if jenis == "" {
		return nil
	}
	tipe, ukuran, err := validasiGambarPengaturan(nilai)
	if err != nil || tipe == "" {
		return err
	}
	nama := "qris"
	if jenis == "LOGO_GERAI" {
		nama = "logo-gerai"
	}
	_, err = a.DB.ExecContext(ctx, `INSERT INTO lampiran
		(jenis,nama_berkas,tipe_konten,ukuran_byte,data_url,pengunggah_id)
		VALUES($1,$2,$3,$4,$5,$6)`, jenis, nama, tipe, ukuran, nilai, pegawaiID)
	return err
}

func (a *App) ubahPengaturan(c echo.Context) error {
	kunci := c.Param("kunci")
	var deklarasi *SettingDeclaration
	for i := range SettingDeclarations {
		if SettingDeclarations[i].Key == kunci {
			deklarasi = &SettingDeclarations[i]
		}
	}
	if deklarasi == nil {
		return TulisGalat(c, Validasi("kunci pengaturan %s tidak terdeklarasi", kunci))
	}
	if !a.FeatureEnabled(deklarasi.Feature) {
		return TulisGalat(c, Validasi("pengaturan %s modulnya tidak aktif di paket ini", kunci))
	}
	var req struct {
		Nilai any `json:"nilai"`
	}
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	switch deklarasi.Type {
	case "angka":
		n, ok := req.Nilai.(float64)
		if !ok {
			return TulisGalat(c, Validasi("nilai %s harus angka", kunci))
		}
		if kunci == "pengingat.batasHari" && (n < 1 || n != float64(int(n))) {
			return TulisGalat(c, Validasi("batas hari pengingat harus bilangan bulat positif"))
		}
		if kunci == "komisi.persen" && (n < 0 || n > 100) {
			return TulisGalat(c, Validasi("persen komisi harus antara 0 dan 100"))
		}
	default:
		if _, ok := req.Nilai.(string); !ok {
			return TulisGalat(c, Validasi("nilai %s harus teks", kunci))
		}
	}
	if deklarasi.Type == "gambar" {
		if _, _, err := validasiGambarPengaturan(req.Nilai.(string)); err != nil {
			return TulisGalat(c, err)
		}
	}
	ctx := c.Request().Context()
	sebelum, _ := a.NilaiPengaturan(ctx, kunci)
	if err := a.SimpanPengaturan(ctx, kunci, req.Nilai, PegawaiMasuk(c).ID); err != nil {
		return TulisGalat(c, err)
	}
	if deklarasi.Type == "gambar" {
		if err := a.catatLampiranPengaturan(ctx, kunci, req.Nilai.(string), PegawaiMasuk(c).ID); err != nil {
			return TulisGalat(c, err)
		}
	}
	// Nilai gambar tidak ditulis utuh ke log audit, cukup penandanya.
	auditSebelum, auditSesudah := any(json.RawMessage(sebelum)), req.Nilai
	if deklarasi.Type == "gambar" {
		auditSebelum, auditSesudah = "[gambar]", "[gambar diperbarui]"
		if req.Nilai.(string) == "" {
			auditSesudah = "[gambar dihapus]"
		}
	}
	a.Audit(ctx, PegawaiMasuk(c).ID, "UBAH", "pengaturan", kunci, auditSebelum, auditSesudah)
	return c.JSON(http.StatusOK, map[string]any{"kunci": kunci, "nilai": req.Nilai})
}

func wilayahJSON(rows *sql.Rows) ([]map[string]any, error) {
	data := []map[string]any{}
	for rows.Next() {
		var kode, nama, tingkat string
		var induk sql.NullString
		if err := rows.Scan(&kode, &nama, &tingkat, &induk); err != nil {
			return nil, err
		}
		var indukAny any
		if induk.Valid {
			indukAny = induk.String
		}
		data = append(data, map[string]any{"kode": kode, "nama": nama, "tingkat": tingkat, "kodeInduk": indukAny})
	}
	return data, rows.Err()
}
func (a *App) daftarWilayah(c echo.Context) error {
	ctx := c.Request().Context()
	induk := c.QueryParam("induk")
	if induk == "" {
		induk = a.ProvinsiTerkunci(ctx)
	}
	rows, err := a.DB.QueryContext(ctx, `SELECT kode,nama,tingkat,kode_induk FROM wilayah
		WHERE kode_induk=$1 ORDER BY nama`, induk)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	data, err := wilayahJSON(rows)
	if err != nil {
		return TulisGalat(c, err)
	}
	provinsiKode := a.ProvinsiTerkunci(ctx)
	var provinsiNama string
	_ = a.DB.QueryRowContext(ctx, `SELECT nama FROM wilayah WHERE kode=$1`, provinsiKode).Scan(&provinsiNama)
	return c.JSON(http.StatusOK, map[string]any{"provinsiKode": provinsiKode, "provinsiNama": provinsiNama, "induk": induk, "data": data})
}
func (a *App) cariWilayah(c echo.Context) error {
	q := strings.TrimSpace(c.QueryParam("q"))
	if len(q) < 3 {
		return TulisGalat(c, Validasi("kata pencarian wilayah minimal 3 huruf"))
	}
	prov := a.ProvinsiTerkunci(c.Request().Context())
	rows, err := a.DB.QueryContext(c.Request().Context(), `SELECT kode,nama,tingkat,kode_induk FROM wilayah
		WHERE (kode=$1 OR kode LIKE $1||'.%') AND tingkat IN ('KECAMATAN','DESA_KELURAHAN')
		AND lower(nama) LIKE '%'||lower($2)||'%' ORDER BY tingkat,nama LIMIT 20`, prov, q)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	data, err := wilayahJSON(rows)
	if err != nil {
		return TulisGalat(c, err)
	}
	var provinsiNama string
	_ = a.DB.QueryRowContext(c.Request().Context(), `SELECT nama FROM wilayah WHERE kode=$1`, prov).Scan(&provinsiNama)
	return c.JSON(http.StatusOK, map[string]any{"provinsiKode": prov, "provinsiNama": provinsiNama, "data": data})
}

// ValidasiDesa memastikan desa ada dan rantainya sampai provinsi terkunci.
func (a *App) ValidasiDesa(ctx context.Context, desaKode string) error {
	var tingkat, provinsi string
	err := a.DB.QueryRowContext(ctx, `WITH RECURSIVE rantai AS (
		SELECT kode,tingkat,kode_induk FROM wilayah WHERE kode=$1
		UNION ALL SELECT w.kode,w.tingkat,w.kode_induk FROM wilayah w JOIN rantai r ON w.kode=r.kode_induk)
		SELECT (SELECT tingkat FROM rantai WHERE kode=$1),
		       COALESCE((SELECT kode FROM rantai WHERE tingkat='PROVINSI' LIMIT 1),'')`, desaKode).Scan(&tingkat, &provinsi)
	if err != nil || tingkat != "DESA_KELURAHAN" {
		return Validasi("kode desa %s tidak dikenal", desaKode)
	}
	if provinsi != a.ProvinsiTerkunci(ctx) {
		return Validasi("desa %s di luar provinsi terkunci %s", desaKode, a.ProvinsiTerkunci(ctx))
	}
	return nil
}

func (a *App) TeksWilayah(ctx context.Context, desaKode string) string {
	if desaKode == "" {
		return ""
	}
	rows, err := a.DB.QueryContext(ctx, `WITH RECURSIVE rantai AS (
		SELECT kode,nama,tingkat,kode_induk,0 AS jarak FROM wilayah WHERE kode=$1
		UNION ALL SELECT w.kode,w.nama,w.tingkat,w.kode_induk,r.jarak+1 FROM wilayah w JOIN rantai r ON w.kode=r.kode_induk)
		SELECT nama FROM rantai WHERE tingkat<>'PROVINSI' ORDER BY jarak`, desaKode)
	if err != nil {
		return ""
	}
	defer rows.Close()
	bagian := []string{}
	for rows.Next() {
		var nama string
		if rows.Scan(&nama) == nil {
			bagian = append(bagian, nama)
		}
	}
	return strings.Join(bagian, ", ")
}

// ringkasanAudit menulis satu baris log sebagai kalimat manusiawi,
// misalnya "Sari mengubah pengaturan gerai.nama".
func ringkasanAudit(nama, aksi, entitas, entitasID string, sesudah []byte) string {
	aktor := nama
	if aktor == "" {
		aktor = "Sistem"
	}
	kataKerja := map[string]string{
		"BUAT": "membuat", "UBAH": "mengubah", "HAPUS": "menghapus",
		"RESET": "mengembalikan ke bawaan", "LOGIN": "masuk sebagai",
		"LOGOUT": "keluar", "JADIKAN_PUSAT": "menjadikan pusat",
		"BATAL": "membatalkan", "SETUJUI": "menyetujui",
	}[aksi]
	if kataKerja == "" {
		kataKerja = strings.ToLower(strings.ReplaceAll(aksi, "_", " "))
	}
	labelEntitas := map[string]string{
		"peran_menu": "checklist peran menu", "pengaturan": "pengaturan",
		"cabang": "cabang", "pegawai": "pegawai", "transaksi": "transaksi",
		"pelanggan": "pelanggan", "layanan": "layanan", "promo": "promo",
		"voucher": "voucher", "paket_langganan": "paket langganan",
		"stok_bahan": "stok bahan", "absensi": "absensi",
		"jadwal_antar_jemput": "jadwal antar jemput", "lampiran": "lampiran",
	}[entitas]
	if labelEntitas == "" {
		labelEntitas = strings.ReplaceAll(entitas, "_", " ")
	}
	// Nilai sesudah berupa teks pendek (misalnya kode cabang) ikut disebut.
	detail := entitasID
	var teksSesudah string
	if json.Unmarshal(sesudah, &teksSesudah) == nil && teksSesudah != "" &&
		len(teksSesudah) <= 40 && !strings.HasPrefix(teksSesudah, "[") {
		detail = teksSesudah
	}
	if detail != "" {
		return fmt.Sprintf("%s %s %s %s", aktor, kataKerja, labelEntitas, detail)
	}
	return fmt.Sprintf("%s %s %s", aktor, kataKerja, labelEntitas)
}

func uraiWaktuAudit(s string, akhirHari bool) (time.Time, error) {
	if t, err := UraiTanggal(s); err == nil {
		if akhirHari {
			t = t.AddDate(0, 0, 1)
		}
		return t, nil
	}
	return time.Parse(time.RFC3339, s)
}

// daftarAudit menyaring log audit menurut q, pegawaiId, aksi, entitas,
// dan rentang dari/sampai (tanggal yyyy-MM-dd inklusif atau RFC3339),
// dengan limit/offset dan agregasi ringkasan untuk kartu halaman.
func (a *App) daftarAudit(c echo.Context) error {
	ctx := c.Request().Context()
	q := strings.TrimSpace(c.QueryParam("q"))
	aksi := strings.ToUpper(strings.TrimSpace(c.QueryParam("aksi")))
	entitas := strings.TrimSpace(c.QueryParam("entitas"))
	var pegawaiID int64
	if s := c.QueryParam("pegawaiId"); s != "" {
		id, err := strconv.ParseInt(s, 10, 64)
		if err != nil || id <= 0 {
			return TulisGalat(c, Validasi("pegawaiId tidak valid"))
		}
		pegawaiID = id
	}
	var dari, sampai any
	if s := c.QueryParam("dari"); s != "" {
		t, err := uraiWaktuAudit(s, false)
		if err != nil {
			return TulisGalat(c, Validasi("dari harus tanggal yyyy-MM-dd atau RFC3339"))
		}
		dari = t
	}
	if s := c.QueryParam("sampai"); s != "" {
		t, err := uraiWaktuAudit(s, true)
		if err != nil {
			return TulisGalat(c, Validasi("sampai harus tanggal yyyy-MM-dd atau RFC3339"))
		}
		sampai = t
	}
	limit, offset := 100, 0
	if s := c.QueryParam("limit"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n <= 0 {
			return TulisGalat(c, Validasi("limit harus bilangan bulat positif"))
		}
		limit = n
	}
	if limit > 500 {
		limit = 500
	}
	if s := c.QueryParam("offset"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 0 {
			return TulisGalat(c, Validasi("offset tidak boleh negatif"))
		}
		offset = n
	}
	syarat := `FROM log_audit l LEFT JOIN pegawai p ON p.id=l.pegawai_id
		WHERE ($1='' OR p.nama ILIKE '%'||$1||'%' OR l.aksi ILIKE '%'||$1||'%'
		       OR l.entitas ILIKE '%'||$1||'%' OR l.entitas_id ILIKE '%'||$1||'%'
		       OR COALESCE(l.sebelum::text,'') ILIKE '%'||$1||'%'
		       OR COALESCE(l.sesudah::text,'') ILIKE '%'||$1||'%')
		  AND ($2=0 OR l.pegawai_id=$2)
		  AND ($3='' OR l.aksi=$3)
		  AND ($4='' OR l.entitas=$4)
		  AND ($5::timestamptz IS NULL OR l.dibuat_pada>=$5)
		  AND ($6::timestamptz IS NULL OR l.dibuat_pada<$6)`
	args := []any{q, pegawaiID, aksi, entitas, dari, sampai}

	var total, checklist, pengaturan int64
	err := a.DB.QueryRowContext(ctx, `SELECT COUNT(*),
		COUNT(*) FILTER (WHERE l.entitas='peran_menu'),
		COUNT(*) FILTER (WHERE l.entitas='pengaturan') `+syarat, args...).
		Scan(&total, &checklist, &pengaturan)
	if err != nil {
		return TulisGalat(c, err)
	}
	// Kartu hari ini dihitung dari hari WIB berjalan, lepas dari saringan.
	hariIni := TanggalHariIniWIB()
	var aktivitasHariIni, checklistHariIni, pengaturanHariIni int64
	_ = a.DB.QueryRowContext(ctx, `SELECT COUNT(*),
		COUNT(*) FILTER (WHERE entitas='peran_menu'),
		COUNT(*) FILTER (WHERE entitas='pengaturan')
		FROM log_audit WHERE dibuat_pada>=$1 AND dibuat_pada<$2`,
		hariIni, hariIni.AddDate(0, 0, 1)).
		Scan(&aktivitasHariIni, &checklistHariIni, &pengaturanHariIni)

	agregasi := func(kolom string) []map[string]any {
		rows, err := a.DB.QueryContext(ctx,
			`SELECT l.`+kolom+`, COUNT(*) `+syarat+` GROUP BY l.`+kolom+` ORDER BY 2 DESC, 1`, args...)
		if err != nil {
			return []map[string]any{}
		}
		defer rows.Close()
		hasil := []map[string]any{}
		for rows.Next() {
			var nama string
			var jumlah int64
			if rows.Scan(&nama, &jumlah) == nil {
				hasil = append(hasil, map[string]any{kolom: nama, "jumlah": jumlah})
			}
		}
		return hasil
	}

	rows, err := a.DB.QueryContext(ctx, `SELECT l.id,l.pegawai_id,COALESCE(p.nama,''),l.aksi,l.entitas,
		l.entitas_id,l.sebelum,l.sesudah,l.dibuat_pada `+syarat+
		` ORDER BY l.id DESC LIMIT $7 OFFSET $8`, append(args, limit, offset)...)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	data := []map[string]any{}
	for rows.Next() {
		var id int64
		var pid sql.NullInt64
		var nama, aksiBaris, entitasBaris, entitasID string
		var sebelum, sesudah []byte
		var waktu sql.NullTime
		if err := rows.Scan(&id, &pid, &nama, &aksiBaris, &entitasBaris, &entitasID, &sebelum, &sesudah, &waktu); err != nil {
			return TulisGalat(c, err)
		}
		var pegawaiIDBaris any
		if pid.Valid {
			pegawaiIDBaris = pid.Int64
		}
		data = append(data, map[string]any{"id": id, "pegawaiId": pegawaiIDBaris,
			"pegawai": nama, "namaPegawai": nama, "aksi": aksiBaris, "entitas": entitasBaris,
			"entitasId": entitasID,
			"ringkasan": ringkasanAudit(nama, aksiBaris, entitasBaris, entitasID, sesudah),
			"sebelum":   json.RawMessage(sebelum), "sesudah": json.RawMessage(sesudah),
			"dibuatPada": WaktuJSONNull(waktu)})
	}
	if err := rows.Err(); err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": data, "total": total, "limit": limit, "offset": offset,
		"ringkasan": map[string]any{
			"totalTersaring":      total,
			"aktivitasHariIni":    aktivitasHariIni,
			"perubahanChecklist":  checklist,
			"perubahanPengaturan": pengaturan,
			"checklistHariIni":    checklistHariIni,
			"pengaturanHariIni":   pengaturanHariIni,
			"perAksi":             agregasi("aksi"),
			"perEntitas":          agregasi("entitas"),
		},
	})
}

func (a *App) buatLampiran(c echo.Context) error {
	var req struct {
		Jenis         string `json:"jenis"`
		PembayaranID  *int64 `json:"pembayaranId"`
		ItemPakaianID *int64 `json:"itemPakaianId"`
		NamaBerkas    string `json:"namaBerkas"`
		DataURL       string `json:"dataUrl"`
	}
	if err := BindJSON(c, &req); err != nil {
		return TulisGalat(c, err)
	}
	tipe := ""
	for _, t := range []string{"image/png", "image/jpeg", "image/webp"} {
		if strings.HasPrefix(req.DataURL, "data:"+t+";base64,") {
			tipe = t
		}
	}
	if tipe == "" {
		return TulisGalat(c, Validasi("lampiran harus gambar PNG, JPEG, atau WebP sebagai data URL"))
	}
	isi, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(req.DataURL, "data:"+tipe+";base64,"))
	if err != nil || len(isi) == 0 || len(isi) > 2*1024*1024 {
		return TulisGalat(c, Validasi("ukuran lampiran harus antara 1 byte dan 2 MB"))
	}
	switch req.Jenis {
	case "BUKTI_BAYAR":
		if req.PembayaranID == nil {
			return TulisGalat(c, Validasi("bukti bayar wajib pembayaranId"))
		}
	case "FOTO_ITEM":
		if req.ItemPakaianID == nil {
			return TulisGalat(c, Validasi("foto item wajib itemPakaianId"))
		}
	case "GAMBAR_QRIS", "LOGO_GERAI":
		// Gambar gerai adalah pengaturan: hanya pemilik, atau peran yang
		// diberi izin ubah menu Pengaturan pada checklist.
		p := PegawaiMasuk(c)
		if a.Config.Aktif(configloader.FiturHakAkses) && !p.PunyaPeran("PEMILIK") {
			var boleh bool
			_ = a.DB.QueryRowContext(c.Request().Context(),
				`SELECT COALESCE(bool_or(pm.bisa_ubah),false) FROM peran_menu pm
				 JOIN peran_pegawai pp ON pp.peran_kode=pm.peran_kode
				 WHERE pp.pegawai_id=$1 AND pm.menu_kode='pengaturan'`, p.ID).Scan(&boleh)
			if !boleh {
				return c.JSON(http.StatusForbidden, map[string]string{
					"pesan": "mengubah gambar QRIS dan logo gerai hanya untuk pemilik"})
			}
		}
	default:
		return TulisGalat(c, Validasi("jenis lampiran tidak dikenal"))
	}
	var id int64
	err = a.DB.QueryRowContext(c.Request().Context(), `INSERT INTO lampiran
		(jenis,pembayaran_id,item_pakaian_id,nama_berkas,tipe_konten,ukuran_byte,data_url,pengunggah_id)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, req.Jenis, req.PembayaranID, req.ItemPakaianID,
		req.NamaBerkas, tipe, len(isi), req.DataURL, PegawaiMasuk(c).ID).Scan(&id)
	if err != nil {
		return TulisGalat(c, err)
	}
	if req.Jenis == "BUKTI_BAYAR" {
		_, _ = a.DB.ExecContext(c.Request().Context(), `UPDATE pembayaran SET lampiran_id=$1 WHERE id=$2`, id, *req.PembayaranID)
	}
	// Unggahan QRIS/logo langsung menjadi nilai pengaturan yang berlaku,
	// satu alur dengan PUT /api/pengaturan dan PATCH settings/payment.
	kunciPengaturan := map[string]string{"GAMBAR_QRIS": "qris.gambar", "LOGO_GERAI": "gerai.logo"}[req.Jenis]
	if kunciPengaturan != "" {
		if err := a.SimpanPengaturan(c.Request().Context(), kunciPengaturan,
			req.DataURL, PegawaiMasuk(c).ID); err != nil {
			return TulisGalat(c, err)
		}
		a.Audit(c.Request().Context(), PegawaiMasuk(c).ID, "UBAH", "pengaturan",
			kunciPengaturan, nil, "[gambar diperbarui]")
	}
	hasil := map[string]any{"idLampiran": id, "jenis": req.Jenis,
		"namaBerkas": req.NamaBerkas, "tipeKonten": tipe, "ukuranByte": len(isi)}
	if kunciPengaturan != "" {
		hasil["kunciPengaturan"] = kunciPengaturan
	}
	return c.JSON(http.StatusCreated, hasil)
}
func (a *App) ambilLampiran(c echo.Context) error {
	id, err := IDParam(c, "id")
	if err != nil {
		return TulisGalat(c, err)
	}
	var jenis, nama, tipe, dataURL string
	var ukuran int64
	err = a.DB.QueryRowContext(c.Request().Context(), `SELECT jenis,nama_berkas,tipe_konten,ukuran_byte,data_url
		FROM lampiran WHERE id=$1`, id).Scan(&jenis, &nama, &tipe, &ukuran, &dataURL)
	if err != nil {
		return TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{"idLampiran": id, "jenis": jenis, "namaBerkas": nama,
		"tipeKonten": tipe, "ukuranByte": ukuran, "dataUrl": dataURL})
}

func CatatRiwayatStatus(ctx context.Context, tx *sql.Tx, transaksiID, pegawaiID int64, lama, baru, catatan string) error {
	var pid any
	if pegawaiID > 0 {
		pid = pegawaiID
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO riwayat_status_transaksi
		(transaksi_id,status_lama,status_baru,pegawai_id,catatan) VALUES($1,$2,$3,$4,$5)`,
		transaksiID, lama, baru, pid, catatan)
	return err
}

var _ = fmt.Sprintf

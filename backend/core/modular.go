package core

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"

	configloader "wangikiloan/backend/config-loader"
)

//go:embed data/wilayah-jawa-barat.json
var regionDataset []byte

type MenuDeclaration struct {
	Code, Label, Icon, Path, Feature, Parent string
	Order                                int
	Admin, Cashier                          [4]bool // create, read, update, delete
}

// MenuGroupDeclaration adalah menu pengelompok dropdown di sidebar. Parent
// bukan halaman: path kosong, tidak masuk checklist peran menu, dan hanya
// tampil bila ada anaknya yang lolos gating paket dan peran.
type MenuGroupDeclaration struct {
	Code, Label, Icon string
	Order            int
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
	for _, r := range []struct {
		kode, nama, desk string
		urutan           int
	}{
		{"PEMILIK", "Pemilik", "Semua menu, checklist peran menu hanya di owner", 1},
		{"ADMIN_CABANG", "Admin Cabang", "Mengelola cabang sendiri", 2},
		{"KASIR", "Kasir", "Operasional transaksi dan pembayaran", 3},
	} {
		if _, err := tx.ExecContext(ctx, `INSERT INTO peran(kode,nama,deskripsi,urutan) VALUES($1,$2,$3,$4)
			ON CONFLICT(kode) DO UPDATE SET nama=EXCLUDED.nama,deskripsi=EXCLUDED.deskripsi,urutan=EXCLUDED.urutan`,
			r.kode, r.nama, r.desk, r.urutan); err != nil {
			return err
		}
	}
	for _, g := range MenuGroups {
		if _, err := tx.ExecContext(ctx, `INSERT INTO menu(kode,label,ikon,path,urutan)
			VALUES($1,$2,$3,'',$4) ON CONFLICT(kode) DO UPDATE SET
			ikon=EXCLUDED.ikon,path='',urutan=EXCLUDED.urutan`,
			g.Code, g.Label, g.Icon, g.Order); err != nil {
			return err
		}
		// Parent bukan halaman, tidak boleh punya baris checklist.
		if _, err := tx.ExecContext(ctx, `DELETE FROM peran_menu WHERE menu_kode=$1`, g.Code); err != nil {
			return err
		}
	}
	for _, m := range MenuDeclarations {
		var fitur, induk any
		if m.Feature != "" {
			fitur = m.Feature
		}
		if m.Parent != "" {
			induk = m.Parent
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO menu(kode,label,label_pendek,ikon,path,urutan,kode_fitur,induk_kode)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(kode) DO UPDATE SET
			label_pendek=EXCLUDED.label_pendek,ikon=EXCLUDED.ikon,path=EXCLUDED.path,urutan=EXCLUDED.urutan,
			kode_fitur=EXCLUDED.kode_fitur,induk_kode=EXCLUDED.induk_kode`,
			m.Code, m.Label, shortMenuLabels[m.Code], m.Icon, m.Path, m.Order, fitur, induk); err != nil {
			return err
		}
		for peran, izin := range map[string][4]bool{"PEMILIK": fullAccess, "ADMIN_CABANG": m.Admin, "KASIR": m.Cashier} {
			if _, err := tx.ExecContext(ctx, `INSERT INTO peran_menu(peran_kode,menu_kode,bisa_buat,bisa_baca,bisa_ubah,bisa_hapus)
				VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
				peran, m.Code, izin[0], izin[1], izin[2], izin[3]); err != nil {
				return err
			}
		}
	}
	for _, p := range SettingDeclarations {
		b, _ := json.Marshal(p.Default)
		if _, err := tx.ExecContext(ctx, `INSERT INTO pengaturan(kunci,nilai) VALUES($1,$2) ON CONFLICT DO NOTHING`, p.Key, b); err != nil {
			return err
		}
	}
	// Wilayah: hanya seed bila subpohon belum lengkap.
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
		stmt, err := tx.PrepareContext(ctx, `INSERT INTO wilayah(kode,nama,tingkat,kode_induk)
			VALUES($1,$2,$3,NULLIF($4,'')) ON CONFLICT(kode) DO UPDATE SET nama=EXCLUDED.nama`)
		if err != nil {
			return err
		}
		for _, r := range ds.Wilayah {
			if _, err := stmt.ExecContext(ctx, r[0], r[1], r[2], r[3]); err != nil {
				stmt.Close()
				return err
			}
		}
		stmt.Close()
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
	return err
}

// ProvinsiTerkunci diturunkan dari alamat cabang pusat, bawaan Jawa Barat 32.
func (a *App) ProvinsiTerkunci(ctx context.Context) string {
	var kode string
	err := a.DB.QueryRowContext(ctx, `WITH RECURSIVE rantai AS (
		SELECT w.kode,w.tingkat,w.kode_induk FROM cabang c JOIN wilayah w ON w.kode=c.desa_kode
		WHERE c.kode_cabang='PUSAT'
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
	masuk.GET("/api/pengaturan", a.daftarPengaturan)
	masuk.PUT("/api/pengaturan/:kunci", a.ubahPengaturan, a.WajibPemilik)
	masuk.GET("/api/wilayah", a.daftarWilayah)
	masuk.GET("/api/wilayah/cari", a.cariWilayah)
	masuk.GET("/api/audit-logs", a.daftarAudit, a.WajibPemilik)
	masuk.POST("/api/attachments", a.buatLampiran)
	masuk.GET("/api/attachments/:id", a.ambilLampiran)
}

func (a *App) menuSaya(c echo.Context) error {
	p := PegawaiMasuk(c)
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
		urutan                                int
		buat, bacaI, ubah, hapus              bool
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
	ctx := c.Request().Context()
	sebelum, _ := a.NilaiPengaturan(ctx, kunci)
	if err := a.SimpanPengaturan(ctx, kunci, req.Nilai, PegawaiMasuk(c).ID); err != nil {
		return TulisGalat(c, err)
	}
	a.Audit(ctx, PegawaiMasuk(c).ID, "UBAH", "pengaturan", kunci, json.RawMessage(sebelum), req.Nilai)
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
	return c.JSON(http.StatusOK, map[string]any{"provinsiKode": a.ProvinsiTerkunci(ctx), "induk": induk, "data": data})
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
	return c.JSON(http.StatusOK, map[string]any{"provinsiKode": prov, "data": data})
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

func (a *App) daftarAudit(c echo.Context) error {
	rows, err := a.DB.QueryContext(c.Request().Context(), `SELECT l.id,COALESCE(p.nama,''),l.aksi,l.entitas,
		l.entitas_id,l.sebelum,l.sesudah,l.dibuat_pada FROM log_audit l
		LEFT JOIN pegawai p ON p.id=l.pegawai_id ORDER BY l.id DESC LIMIT 100`)
	if err != nil {
		return TulisGalat(c, err)
	}
	defer rows.Close()
	data := []map[string]any{}
	for rows.Next() {
		var id int64
		var nama, aksi, entitas, entitasID string
		var sebelum, sesudah []byte
		var waktu sql.NullTime
		if err := rows.Scan(&id, &nama, &aksi, &entitas, &entitasID, &sebelum, &sesudah, &waktu); err != nil {
			return TulisGalat(c, err)
		}
		data = append(data, map[string]any{"id": id, "pegawai": nama, "aksi": aksi, "entitas": entitas,
			"entitasId": entitasID, "sebelum": json.RawMessage(sebelum), "sesudah": json.RawMessage(sesudah),
			"dibuatPada": WaktuJSONNull(waktu)})
	}
	return c.JSON(http.StatusOK, map[string]any{"data": data})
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
	return c.JSON(http.StatusCreated, map[string]any{"idLampiran": id, "jenis": req.Jenis,
		"namaBerkas": req.NamaBerkas, "tipeKonten": tipe, "ukuranByte": len(isi)})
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

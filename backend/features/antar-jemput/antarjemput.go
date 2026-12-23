// Package antarjemput adalah modul fitur Antar Jemput (FR-DLV-01 dan
// FR-DLV-02). Ongkos ditambahkan ke total transaksi yang belum lunas,
// pembaruan status menyiapkan pesan WhatsApp (batasan C2). Pembatalan
// jadwal mengembalikan ongkosnya dari total transaksi supaya tagihan
// konsisten, dan sunting ongkos menyesuaikan selisihnya ke total.
package antarjemput

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"wangikiloan/backend/core"
	notifikasiwhatsapp "wangikiloan/backend/features/notifikasi-whatsapp"
)

type permintaanJadwal struct {
	Jenis       string `json:"jenis"`
	Alamat      string `json:"alamat"`
	AlamatID    *int64 `json:"alamatId"`
	WaktuJadwal string `json:"waktuJadwal"`
	Ongkos      int64  `json:"ongkos"`
	KurirID     *int64 `json:"kurirId"`
}

func Daftarkan(e *echo.Echo, app *core.App) {
	masuk := e.Group("", app.WajibMasuk)
	masuk.GET("/api/deliveries", func(c echo.Context) error { return daftar(app, c) },
		app.WajibMenu("antar-jemput", "baca"))
	masuk.GET("/api/deliveries/couriers", func(c echo.Context) error { return daftarKurir(app, c) },
		app.WajibMenuAny("baca", "antar-jemput", "transaksi"))
	masuk.GET("/api/deliveries/:id", func(c echo.Context) error { return detail(app, c) },
		app.WajibMenu("antar-jemput", "baca"))
	masuk.PATCH("/api/deliveries/:id", func(c echo.Context) error { return sunting(app, c) },
		app.WajibMenu("antar-jemput", "ubah"))
	masuk.POST("/api/transactions/:id/delivery", func(c echo.Context) error { return buat(app, c) },
		app.WajibMenu("antar-jemput", "buat"))
	masuk.PATCH("/api/transactions/:id/delivery/status", func(c echo.Context) error { return ubahStatus(app, c) },
		app.WajibMenu("antar-jemput", "ubah"))
	app.DaftarkanAlamat(e)
}

// daftarKurir mengembalikan pilihan kurir aktif untuk formulir antar
// jemput dan transaksi. Kasir tidak punya izin menu Pegawai, jadi daftar
// ini sengaja hanya membawa id, nama, dan jabatan, bukan data pegawai penuh.
func daftarKurir(app *core.App, c echo.Context) error {
	rows, err := app.DB.QueryContext(c.Request().Context(), `
		SELECT id, nama, COALESCE(jabatan, '')
		FROM pegawai
		WHERE status_aktif
		ORDER BY nama`)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	data := []map[string]any{}
	for rows.Next() {
		var id int64
		var nama, jabatan string
		if err := rows.Scan(&id, &nama, &jabatan); err != nil {
			return core.TulisGalat(c, err)
		}
		data = append(data, map[string]any{
			"idPegawai": id, "nama": nama, "jabatan": jabatan, "statusAktif": true,
		})
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{"data": data})
}

// jadwal adalah satu baris jadwal antar jemput beserta relasi tampilannya.
type jadwal struct {
	ID               int64
	TransaksiID      int64
	NomorNota        string
	PelangganID      int64
	NamaPelanggan    string
	TeleponPelanggan string
	Jenis            string
	Alamat           string
	AlamatID         sql.NullInt64
	AlamatAsal       string
	DesaAsalKode     sql.NullString
	AlamatTujuan     string
	DesaTujuanKode   sql.NullString
	WaktuJadwal      time.Time
	Ongkos           int64
	StatusJadwal     string
	KurirID          sql.NullInt64
	NamaKurir        string
	CabangID         sql.NullInt64
	NamaCabang       string
	StatusTransaksi  string
	StatusPembayaran string
	TotalHarga       int64
	TotalTerbayar    int64
}

func (j jadwal) json() map[string]any {
	sisa := j.TotalHarga - j.TotalTerbayar
	if sisa < 0 {
		sisa = 0
	}
	hasil := map[string]any{
		"idJadwal": j.ID, "idTransaksi": j.TransaksiID, "nomorNota": j.NomorNota,
		"idPelanggan": j.PelangganID, "namaPelanggan": j.NamaPelanggan,
		"nomorTelepon": j.TeleponPelanggan, "jenis": j.Jenis, "alamat": j.Alamat,
		"alamatAsal": j.AlamatAsal, "alamatTujuan": j.AlamatTujuan,
		"waktuJadwal": core.WaktuJSON(j.WaktuJadwal), "ongkos": j.Ongkos,
		"statusJadwal": j.StatusJadwal, "namaKurir": j.NamaKurir,
		"namaCabang": j.NamaCabang, "statusTransaksi": j.StatusTransaksi,
		"statusPembayaran": j.StatusPembayaran, "totalHarga": j.TotalHarga,
		"totalTerbayar": j.TotalTerbayar, "sisaTagihan": sisa,
	}
	if j.AlamatID.Valid {
		hasil["alamatId"] = j.AlamatID.Int64
	} else {
		hasil["alamatId"] = nil
	}
	if j.KurirID.Valid {
		hasil["kurirId"] = j.KurirID.Int64
	} else {
		hasil["kurirId"] = nil
	}
	if j.CabangID.Valid {
		hasil["cabangId"] = j.CabangID.Int64
	} else {
		hasil["cabangId"] = nil
	}
	if j.DesaAsalKode.Valid {
		hasil["desaAsalKode"] = j.DesaAsalKode.String
	}
	if j.DesaTujuanKode.Valid {
		hasil["desaTujuanKode"] = j.DesaTujuanKode.String
	}
	return hasil
}

const kolomJadwal = `
	j.id, j.transaksi_id, t.nomor_nota, t.pelanggan_id, p.nama, p.nomor_telepon,
	j.jenis, j.alamat, j.alamat_pelanggan_id, j.alamat_asal, j.desa_asal_kode,
	j.alamat_tujuan, j.desa_tujuan_kode, j.waktu_jadwal, j.ongkos, j.status_jadwal,
	j.kurir_id, COALESCE(k.nama, ''), t.cabang_id, COALESCE(cb.nama_cabang, ''),
	t.status_transaksi, t.status_pembayaran, t.total_harga,
	COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = t.id), 0)`

const gabungJadwal = `
	FROM jadwal_antar_jemput j
	JOIN transaksi t ON t.id = j.transaksi_id
	JOIN pelanggan p ON p.id = t.pelanggan_id
	LEFT JOIN pegawai k ON k.id = j.kurir_id
	LEFT JOIN cabang cb ON cb.id = t.cabang_id`

func pindaiJadwal(scan func(...any) error) (jadwal, error) {
	var j jadwal
	err := scan(&j.ID, &j.TransaksiID, &j.NomorNota, &j.PelangganID,
		&j.NamaPelanggan, &j.TeleponPelanggan, &j.Jenis, &j.Alamat, &j.AlamatID,
		&j.AlamatAsal, &j.DesaAsalKode, &j.AlamatTujuan, &j.DesaTujuanKode,
		&j.WaktuJadwal, &j.Ongkos, &j.StatusJadwal, &j.KurirID, &j.NamaKurir,
		&j.CabangID, &j.NamaCabang, &j.StatusTransaksi, &j.StatusPembayaran,
		&j.TotalHarga, &j.TotalTerbayar)
	return j, err
}

func ambilJadwal(ctx context.Context, db *sql.DB, id int64) (jadwal, error) {
	row := db.QueryRowContext(ctx, `SELECT `+kolomJadwal+gabungJadwal+` WHERE j.id = $1`, id)
	return pindaiJadwal(row.Scan)
}

// periksaCabang menolak jadwal cabang lain untuk pegawai terbatas cabang.
func periksaCabang(app *core.App, c echo.Context, cabangID sql.NullInt64) error {
	batas := app.CabangTerbatas(core.PegawaiMasuk(c))
	if batas != 0 && cabangID.Valid && cabangID.Int64 != batas {
		return core.GalatBaru(http.StatusForbidden, "jadwal antar jemput ini milik cabang lain")
	}
	return nil
}

// cabangFilter membaca query cabangId; pegawai terbatas cabang selalu
// dikunci ke cabangnya sendiri apa pun isi query.
func cabangFilter(app *core.App, c echo.Context) (int64, error) {
	if batas := app.CabangTerbatas(core.PegawaiMasuk(c)); batas != 0 {
		return batas, nil
	}
	s := strings.TrimSpace(c.QueryParam("cabangId"))
	if s == "" {
		return 0, nil
	}
	id, err := strconv.ParseInt(s, 10, 64)
	if err != nil || id <= 0 {
		return 0, core.Validasi("cabangId tidak valid")
	}
	return id, nil
}

func daftar(app *core.App, c echo.Context) error {
	jenis := strings.TrimSpace(c.QueryParam("jenis"))
	if jenis != "" && jenis != "PENJEMPUTAN" && jenis != "PENGANTARAN" {
		return core.TulisGalat(c, core.Validasi("jenis harus PENJEMPUTAN atau PENGANTARAN"))
	}
	status := strings.TrimSpace(c.QueryParam("status"))
	if status == "" {
		status = strings.TrimSpace(c.QueryParam("statusJadwal"))
	}
	switch status {
	case "", "TERJADWAL", "DALAM_PERJALANAN", "SELESAI", "DIBATALKAN":
	default:
		return core.TulisGalat(c, core.Validasi("status tidak dikenal: %s", status))
	}
	cabangID, err := cabangFilter(app, c)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	syarat := []string{"true"}
	args := []any{}
	tambah := func(kondisi string, nilai any) {
		args = append(args, nilai)
		syarat = append(syarat, fmt.Sprintf(kondisi, len(args)))
	}
	if q := strings.TrimSpace(c.QueryParam("q")); q != "" {
		pola := "%" + q + "%"
		awal := len(args) + 1
		args = append(args, pola, pola, pola, pola, pola, pola)
		syarat = append(syarat, fmt.Sprintf(
			"(t.nomor_nota ILIKE $%d OR p.nama ILIKE $%d OR p.nomor_telepon ILIKE $%d "+
				"OR j.alamat ILIKE $%d OR j.alamat_tujuan ILIKE $%d OR COALESCE(k.nama, '') ILIKE $%d)",
			awal, awal+1, awal+2, awal+3, awal+4, awal+5))
	}
	if jenis != "" {
		tambah("j.jenis = $%d", jenis)
	}
	if status != "" {
		tambah("j.status_jadwal = $%d", status)
	}
	if tanggal := strings.TrimSpace(c.QueryParam("tanggal")); tanggal != "" {
		awal, err := core.UraiTanggal(tanggal)
		if err != nil {
			return core.TulisGalat(c, core.Validasi("tanggal harus format yyyy-MM-dd"))
		}
		tambah("j.waktu_jadwal >= $%d", awal)
		tambah("j.waktu_jadwal < $%d", awal.AddDate(0, 0, 1))
	}
	if cabangID != 0 {
		tambah("t.cabang_id = $%d", cabangID)
	}
	where := strings.Join(syarat, " AND ")
	ctx := c.Request().Context()

	// Ringkasan dihitung dari seluruh hasil filter, bukan dari daftar
	// yang dibatasi, supaya kartu ringkasan tetap benar saat data besar.
	var total, terjadwal, dalamPerjalanan, selesai, dibatalkan int64
	var penjemputan, pengantaran, totalOngkos int64
	err = app.DB.QueryRowContext(ctx, `
		SELECT COUNT(*),
			COUNT(*) FILTER (WHERE j.status_jadwal = 'TERJADWAL'),
			COUNT(*) FILTER (WHERE j.status_jadwal = 'DALAM_PERJALANAN'),
			COUNT(*) FILTER (WHERE j.status_jadwal = 'SELESAI'),
			COUNT(*) FILTER (WHERE j.status_jadwal = 'DIBATALKAN'),
			COUNT(*) FILTER (WHERE j.jenis = 'PENJEMPUTAN'),
			COUNT(*) FILTER (WHERE j.jenis = 'PENGANTARAN'),
			COALESCE(SUM(j.ongkos) FILTER (WHERE j.status_jadwal <> 'DIBATALKAN'), 0)
		`+gabungJadwal+` WHERE `+where, args...).
		Scan(&total, &terjadwal, &dalamPerjalanan, &selesai, &dibatalkan,
			&penjemputan, &pengantaran, &totalOngkos)
	if err != nil {
		return core.TulisGalat(c, err)
	}

	rows, err := app.DB.QueryContext(ctx,
		`SELECT `+kolomJadwal+gabungJadwal+` WHERE `+where+
			` ORDER BY j.waktu_jadwal, j.id LIMIT 200`, args...)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	defer rows.Close()
	daftar := []map[string]any{}
	for rows.Next() {
		j, err := pindaiJadwal(rows.Scan)
		if err != nil {
			return core.TulisGalat(c, err)
		}
		daftar = append(daftar, j.json())
	}
	if err := rows.Err(); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": daftar,
		"ringkasan": map[string]any{
			"total": total, "terjadwal": terjadwal,
			"dalamPerjalanan": dalamPerjalanan, "selesai": selesai,
			"dibatalkan": dibatalkan, "penjemputan": penjemputan,
			"pengantaran": pengantaran, "totalOngkos": totalOngkos,
		},
	})
}

func detail(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	j, err := ambilJadwal(c.Request().Context(), app.DB, id)
	if errors.Is(err, sql.ErrNoRows) {
		return core.TulisGalat(c, core.TidakDitemukan("jadwal antar jemput"))
	}
	if err != nil {
		return core.TulisGalat(c, err)
	}
	if err := periksaCabang(app, c, j.CabangID); err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusOK, j.json())
}

func buat(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req permintaanJadwal
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	if req.Ongkos < 0 {
		return core.TulisGalat(c, core.Validasi("ongkos tidak boleh negatif"))
	}
	ctx := c.Request().Context()
	var hasil map[string]any
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var total, terbayar int64
		var status string
		var cabangID sql.NullInt64
		err := tx.QueryRowContext(ctx, `
			SELECT total_harga, status_transaksi, cabang_id,
			       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = transaksi.id), 0)
			FROM transaksi WHERE id = $1 FOR UPDATE`, id).Scan(&total, &status, &cabangID, &terbayar)
		if err == sql.ErrNoRows {
			return core.TidakDitemukan("transaksi")
		}
		if err != nil {
			return err
		}
		if err := periksaCabang(app, c, cabangID); err != nil {
			return err
		}
		if status == "DIBATALKAN" || status == "SUDAH_DIAMBIL" {
			return core.Validasi("transaksi berstatus %s tidak dapat dijadwalkan antar jemput", status)
		}
		if terbayar >= total && req.Ongkos > 0 {
			return core.Validasi("transaksi sudah lunas, ongkos antar jemput tidak dapat ditambahkan")
		}
		jadwalID, err := simpan(app, ctx, tx, id, req)
		if err != nil {
			return err
		}
		totalBaru := total + req.Ongkos
		statusPembayaran := statusPembayaranDari(terbayar, totalBaru)
		if _, err := tx.ExecContext(ctx, `
			UPDATE transaksi SET ongkos_antar_jemput = ongkos_antar_jemput + $2,
				total_harga = $3, status_pembayaran = $4, diperbarui_pada = now()
			WHERE id = $1`, id, req.Ongkos, totalBaru, statusPembayaran); err != nil {
			return err
		}
		hasil = map[string]any{
			"idJadwal": jadwalID, "idTransaksi": id, "jenis": req.Jenis,
			"alamat": req.Alamat, "waktuJadwal": req.WaktuJadwal,
			"ongkos": req.Ongkos, "statusJadwal": "TERJADWAL",
			"totalHarga": totalBaru, "sisaTagihan": sisaDari(terbayar, totalBaru),
			"alamatId": req.AlamatID, "kurirId": req.KurirID,
		}
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	return c.JSON(http.StatusCreated, hasil)
}

func statusPembayaranDari(terbayar, total int64) string {
	if terbayar >= total {
		return "LUNAS"
	}
	if terbayar > 0 {
		return "DP"
	}
	return "BELUM_LUNAS"
}

func sisaDari(terbayar, total int64) int64 {
	if total-terbayar < 0 {
		return 0
	}
	return total - terbayar
}

// snapshotAlamatJadwal menyusun snapshot asal dan tujuan dari cabang
// transaksi dan alamat pelanggan, mengikuti arah jenis jadwal.
func snapshotAlamatJadwal(app *core.App, ctx context.Context, tx *sql.Tx,
	transaksiID int64, jenis, alamat string, alamatID *int64) (asal, desaAsal, tujuan, desaTujuan string, err error) {
	var cabangID sql.NullInt64
	var pelangganID int64
	if err := tx.QueryRowContext(ctx,
		`SELECT cabang_id, pelanggan_id FROM transaksi WHERE id = $1`, transaksiID).
		Scan(&cabangID, &pelangganID); err != nil {
		return "", "", "", "", err
	}
	if cabangID.Valid {
		asal, desaAsal = app.SnapshotCabang(ctx, cabangID.Int64)
	}
	tujuan = alamat
	if alamatID != nil && *alamatID > 0 {
		var pemilik int64
		err := tx.QueryRowContext(ctx,
			`SELECT pelanggan_id FROM alamat_pelanggan WHERE id = $1 AND aktif`,
			*alamatID).Scan(&pemilik)
		if errors.Is(err, sql.ErrNoRows) {
			return "", "", "", "", core.Validasi("alamatId tidak ditemukan")
		}
		if err != nil {
			return "", "", "", "", err
		}
		if pemilik != pelangganID {
			return "", "", "", "", core.Validasi("alamatId bukan milik pelanggan transaksi ini")
		}
		teks, desa, err := app.SnapshotAlamat(ctx, *alamatID)
		if err != nil {
			return "", "", "", "", core.Validasi("alamatId tidak ditemukan")
		}
		tujuan, desaTujuan = teks, desa
	}
	if jenis == "PENJEMPUTAN" {
		asal, tujuan = tujuan, asal
		desaAsal, desaTujuan = desaTujuan, desaAsal
	}
	return asal, desaAsal, tujuan, desaTujuan, nil
}

func periksaKurir(ctx context.Context, tx *sql.Tx, kurirID *int64) error {
	if kurirID == nil || *kurirID <= 0 {
		return nil
	}
	var ada bool
	if err := tx.QueryRowContext(ctx,
		`SELECT EXISTS(SELECT 1 FROM pegawai WHERE id = $1)`, *kurirID).Scan(&ada); err != nil {
		return err
	}
	if !ada {
		return core.Validasi("kurirId tidak ditemukan")
	}
	return nil
}

func simpan(app *core.App, ctx context.Context, tx *sql.Tx, transaksiID int64, req permintaanJadwal) (int64, error) {
	if req.Jenis != "PENJEMPUTAN" && req.Jenis != "PENGANTARAN" {
		return 0, core.Validasi("jenis antar jemput harus PENJEMPUTAN atau PENGANTARAN")
	}
	waktu, err := time.Parse(time.RFC3339, req.WaktuJadwal)
	if err != nil {
		return 0, core.Validasi("waktuJadwal harus format RFC3339, misalnya 2026-12-20T09:00:00+07:00")
	}
	if err := periksaKurir(ctx, tx, req.KurirID); err != nil {
		return 0, err
	}
	asal, desaAsal, tujuan, desaTujuan, err := snapshotAlamatJadwal(
		app, ctx, tx, transaksiID, req.Jenis, req.Alamat, req.AlamatID)
	if err != nil {
		return 0, err
	}
	var kurirID, alamatID any
	if req.KurirID != nil && *req.KurirID > 0 {
		kurirID = *req.KurirID
	}
	if req.AlamatID != nil && *req.AlamatID > 0 {
		alamatID = *req.AlamatID
	}
	var id int64
	err = tx.QueryRowContext(ctx, `
		INSERT INTO jadwal_antar_jemput (transaksi_id, kurir_id, jenis, alamat, waktu_jadwal, ongkos,
			alamat_pelanggan_id, alamat_asal, desa_asal_kode, alamat_tujuan, desa_tujuan_kode)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,''),$10,NULLIF($11,''))
		RETURNING id`,
		transaksiID, kurirID, req.Jenis, req.Alamat, waktu, req.Ongkos,
		alamatID, asal, desaAsal, tujuan, desaTujuan).Scan(&id)
	return id, err
}

// transisiSah menjaga alur status jadwal; SELESAI dan DIBATALKAN akhir.
func transisiSah(dari, ke string) bool {
	if dari == ke {
		return true
	}
	switch dari {
	case "TERJADWAL":
		return ke == "DALAM_PERJALANAN" || ke == "SELESAI" || ke == "DIBATALKAN"
	case "DALAM_PERJALANAN":
		return ke == "SELESAI" || ke == "DIBATALKAN"
	}
	return false
}

// sesuaikanOngkosTransaksi menggeser ongkos dan total transaksi sebesar
// delta (negatif saat batal atau ongkos diturunkan) dan menghitung ulang
// status pembayaran dari pembayaran yang sudah tercatat.
func sesuaikanOngkosTransaksi(ctx context.Context, tx *sql.Tx, transaksiID, delta int64) (totalBaru, terbayar int64, err error) {
	var total int64
	err = tx.QueryRowContext(ctx, `
		SELECT total_harga,
		       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = transaksi.id), 0)
		FROM transaksi WHERE id = $1 FOR UPDATE`, transaksiID).Scan(&total, &terbayar)
	if err != nil {
		return 0, 0, err
	}
	if delta > 0 && terbayar >= total {
		return 0, 0, core.Validasi("transaksi sudah lunas, ongkos antar jemput tidak dapat ditambahkan")
	}
	totalBaru = total + delta
	if totalBaru < 0 {
		totalBaru = 0
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE transaksi SET
			ongkos_antar_jemput = GREATEST(ongkos_antar_jemput + $2, 0),
			total_harga = $3, status_pembayaran = $4, diperbarui_pada = now()
		WHERE id = $1`, transaksiID, delta, totalBaru, statusPembayaranDari(terbayar, totalBaru))
	return totalBaru, terbayar, err
}

type permintaanSunting struct {
	Jenis        *string `json:"jenis"`
	Alamat       *string `json:"alamat"`
	AlamatID     *int64  `json:"alamatId"`
	WaktuJadwal  *string `json:"waktuJadwal"`
	Ongkos       *int64  `json:"ongkos"`
	KurirID      *int64  `json:"kurirId"`
	StatusJadwal *string `json:"statusJadwal"`
}

// sunting mengubah jadwal lewat PATCH /api/deliveries/:id. Field yang
// tidak dikirim dipertahankan; kurirId atau alamatId bernilai 0
// mengosongkan relasinya. statusJadwal DIBATALKAN membatalkan jadwal
// dan mengembalikan ongkosnya dari total transaksi.
func sunting(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req permintaanSunting
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	ctx := c.Request().Context()
	statusBerubah := false
	var transaksiID int64
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var jenis, alamat, status string
		var asal, tujuan string
		var desaAsal, desaTujuan sql.NullString
		var alamatID, kurirID, cabangID sql.NullInt64
		var waktu time.Time
		var ongkos int64
		err := tx.QueryRowContext(ctx, `
			SELECT j.transaksi_id, j.jenis, j.alamat, j.alamat_pelanggan_id,
			       j.waktu_jadwal, j.ongkos, j.kurir_id, j.status_jadwal, t.cabang_id,
			       j.alamat_asal, j.desa_asal_kode, j.alamat_tujuan, j.desa_tujuan_kode
			FROM jadwal_antar_jemput j JOIN transaksi t ON t.id = j.transaksi_id
			WHERE j.id = $1 FOR UPDATE OF j`, id).
			Scan(&transaksiID, &jenis, &alamat, &alamatID, &waktu, &ongkos,
				&kurirID, &status, &cabangID, &asal, &desaAsal, &tujuan, &desaTujuan)
		if errors.Is(err, sql.ErrNoRows) {
			return core.TidakDitemukan("jadwal antar jemput")
		}
		if err != nil {
			return err
		}
		if err := periksaCabang(app, c, cabangID); err != nil {
			return err
		}
		statusBaru := status
		if req.StatusJadwal != nil {
			statusBaru = *req.StatusJadwal
			switch statusBaru {
			case "TERJADWAL", "DALAM_PERJALANAN", "SELESAI", "DIBATALKAN":
			default:
				return core.Validasi("statusJadwal tidak dikenal: %s", statusBaru)
			}
			if !transisiSah(status, statusBaru) {
				return core.Validasi("status jadwal %s tidak dapat diubah menjadi %s", status, statusBaru)
			}
		}
		// Jadwal akhir hanya menerima pengulangan status yang sama,
		// supaya ongkos yang sudah dikembalikan tidak terhitung dua kali.
		if status == "DIBATALKAN" || status == "SELESAI" {
			if req.Jenis != nil || req.Alamat != nil || req.AlamatID != nil ||
				req.WaktuJadwal != nil || req.Ongkos != nil || req.KurirID != nil {
				return core.Validasi("jadwal berstatus %s tidak dapat disunting", status)
			}
			return nil
		}
		if req.Jenis != nil {
			if *req.Jenis != "PENJEMPUTAN" && *req.Jenis != "PENGANTARAN" {
				return core.Validasi("jenis antar jemput harus PENJEMPUTAN atau PENGANTARAN")
			}
			jenis = *req.Jenis
		}
		if req.Alamat != nil {
			alamat = *req.Alamat
		}
		if req.AlamatID != nil {
			if *req.AlamatID > 0 {
				alamatID = sql.NullInt64{Int64: *req.AlamatID, Valid: true}
			} else {
				alamatID = sql.NullInt64{}
			}
		}
		if req.WaktuJadwal != nil {
			w, err := time.Parse(time.RFC3339, *req.WaktuJadwal)
			if err != nil {
				return core.Validasi("waktuJadwal harus format RFC3339, misalnya 2026-12-20T09:00:00+07:00")
			}
			waktu = w
		}
		ongkosBaru := ongkos
		if req.Ongkos != nil {
			if *req.Ongkos < 0 {
				return core.Validasi("ongkos tidak boleh negatif")
			}
			ongkosBaru = *req.Ongkos
		}
		if req.KurirID != nil {
			if err := periksaKurir(ctx, tx, req.KurirID); err != nil {
				return err
			}
			if *req.KurirID > 0 {
				kurirID = sql.NullInt64{Int64: *req.KurirID, Valid: true}
			} else {
				kurirID = sql.NullInt64{}
			}
		}
		// Snapshot asal dan tujuan hanya dihitung ulang bila jenis atau
		// alamatnya memang disunting, supaya ganti status atau ongkos
		// tidak mengubah snapshot lama.
		if req.Jenis != nil || req.Alamat != nil || req.AlamatID != nil {
			var alamatIDPtr *int64
			if alamatID.Valid {
				alamatIDPtr = &alamatID.Int64
			}
			var desaAsalBaru, desaTujuanBaru string
			asal, desaAsalBaru, tujuan, desaTujuanBaru, err = snapshotAlamatJadwal(
				app, ctx, tx, transaksiID, jenis, alamat, alamatIDPtr)
			if err != nil {
				return err
			}
			desaAsal = sql.NullString{String: desaAsalBaru, Valid: desaAsalBaru != ""}
			desaTujuan = sql.NullString{String: desaTujuanBaru, Valid: desaTujuanBaru != ""}
		}
		// Selisih ongkos yang membebani atau meringankan transaksi:
		// batal mengembalikan seluruh ongkos lama, sunting ongkos
		// hanya selisihnya.
		delta := ongkosBaru - ongkos
		if statusBaru == "DIBATALKAN" {
			delta = -ongkos
			ongkosBaru = ongkos
		}
		if delta != 0 {
			if _, _, err := sesuaikanOngkosTransaksi(ctx, tx, transaksiID, delta); err != nil {
				return err
			}
		}
		var kurirArg, alamatArg any
		if kurirID.Valid {
			kurirArg = kurirID.Int64
		}
		if alamatID.Valid {
			alamatArg = alamatID.Int64
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE jadwal_antar_jemput SET jenis = $2, alamat = $3,
				alamat_pelanggan_id = $4, waktu_jadwal = $5, ongkos = $6,
				kurir_id = $7, status_jadwal = $8, alamat_asal = $9,
				desa_asal_kode = NULLIF($10, ''), alamat_tujuan = $11,
				desa_tujuan_kode = NULLIF($12, '')
			WHERE id = $1`, id, jenis, alamat, alamatArg, waktu, ongkosBaru,
			kurirArg, statusBaru, asal, desaAsal.String, tujuan, desaTujuan.String); err != nil {
			return err
		}
		statusBerubah = statusBaru != status
		return nil
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	j, err := ambilJadwal(ctx, app.DB, id)
	if err != nil {
		return core.TulisGalat(c, err)
	}
	hasil := j.json()
	if statusBerubah {
		// C2: siapkan pesan WhatsApp untuk pelanggan.
		if pesan, err := notifikasiwhatsapp.SiapkanPesan(app, c, transaksiID); err == nil {
			hasil["whatsapp"] = pesan
		}
	}
	return c.JSON(http.StatusOK, hasil)
}

// ubahStatus adalah jalur lama per transaksi; pembatalan lewat jalur
// ini memakai aturan yang sama dengan PATCH /api/deliveries/:id.
func ubahStatus(app *core.App, c echo.Context) error {
	id, err := core.IDParam(c, "id")
	if err != nil {
		return core.TulisGalat(c, err)
	}
	var req struct {
		JadwalID     *int64 `json:"jadwalId"`
		StatusJadwal string `json:"statusJadwal"`
	}
	if err := core.BindJSON(c, &req); err != nil {
		return core.TulisGalat(c, err)
	}
	switch req.StatusJadwal {
	case "TERJADWAL", "DALAM_PERJALANAN", "SELESAI", "DIBATALKAN":
	default:
		return core.TulisGalat(c, core.Validasi("statusJadwal tidak dikenal: %s", req.StatusJadwal))
	}
	ctx := c.Request().Context()
	var jadwalID int64
	var totalBaru, terbayar, ongkosDikembalikan int64
	err = app.DalamTransaksi(ctx, func(tx *sql.Tx) error {
		var status string
		var ongkos int64
		var cabangID sql.NullInt64
		query := `
			SELECT j.id, j.status_jadwal, j.ongkos, t.cabang_id
			FROM jadwal_antar_jemput j JOIN transaksi t ON t.id = j.transaksi_id
			WHERE j.transaksi_id = $1`
		args := []any{id}
		if req.JadwalID != nil {
			query += ` AND j.id = $2`
			args = append(args, *req.JadwalID)
		}
		query += ` ORDER BY j.id DESC LIMIT 1 FOR UPDATE OF j`
		err := tx.QueryRowContext(ctx, query, args...).
			Scan(&jadwalID, &status, &ongkos, &cabangID)
		if errors.Is(err, sql.ErrNoRows) {
			return core.TidakDitemukan("jadwal antar jemput")
		}
		if err != nil {
			return err
		}
		if err := periksaCabang(app, c, cabangID); err != nil {
			return err
		}
		if !transisiSah(status, req.StatusJadwal) {
			return core.Validasi("status jadwal %s tidak dapat diubah menjadi %s", status, req.StatusJadwal)
		}
		if status == req.StatusJadwal {
			// Idempoten: batal atau selesai yang diulang tidak
			// mengembalikan ongkos dua kali.
			return tx.QueryRowContext(ctx, `
				SELECT total_harga,
				       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = transaksi.id), 0)
				FROM transaksi WHERE id = $1`, id).Scan(&totalBaru, &terbayar)
		}
		if req.StatusJadwal == "DIBATALKAN" && ongkos > 0 {
			ongkosDikembalikan = ongkos
			var err error
			totalBaru, terbayar, err = sesuaikanOngkosTransaksi(ctx, tx, id, -ongkos)
			if err != nil {
				return err
			}
		} else {
			if err := tx.QueryRowContext(ctx, `
				SELECT total_harga,
				       COALESCE((SELECT SUM(jumlah_bayar) FROM pembayaran WHERE transaksi_id = transaksi.id), 0)
				FROM transaksi WHERE id = $1`, id).Scan(&totalBaru, &terbayar); err != nil {
				return err
			}
		}
		_, err = tx.ExecContext(ctx,
			`UPDATE jadwal_antar_jemput SET status_jadwal = $2 WHERE id = $1`,
			jadwalID, req.StatusJadwal)
		return err
	})
	if err != nil {
		return core.TulisGalat(c, err)
	}
	hasil := map[string]any{
		"idTransaksi": id, "idJadwal": jadwalID, "statusJadwal": req.StatusJadwal,
		"totalHarga": totalBaru, "totalTerbayar": terbayar,
		"sisaTagihan": sisaDari(terbayar, totalBaru),
	}
	if ongkosDikembalikan > 0 {
		hasil["ongkosDikembalikan"] = ongkosDikembalikan
	}
	// C2: siapkan pesan WhatsApp untuk pelanggan.
	if pesan, err := notifikasiwhatsapp.SiapkanPesan(app, c, id); err == nil {
		hasil["whatsapp"] = pesan
	}
	return c.JSON(http.StatusOK, hasil)
}

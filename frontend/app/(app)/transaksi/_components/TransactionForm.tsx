"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Checkbox from "../../../../components/Checkbox";
import Dropdown from "../../../../components/Dropdown";
import { EmptyCard, PageHeader } from "../../../../components/EmptyPage";
import { formatRupiah, formatWeightKg } from "../../../../lib/format";
import CustomerQuickDialog from "./CustomerQuickDialog";
import { isRecord, useApi } from "./api";
import { useMenuAccess } from "./useMenuAccess";
import type { Branch, CustomerOption, PaymentPayload, ServiceOption, Transaction, UserOption } from "./types";
import styles from "../transaksi.module.css";

type Line = { id: string; jenis: "KILOAN" | "SATUAN"; serviceId: string; amount: string };
type Method = PaymentPayload["metode"];

function newLine(jenis: "KILOAN" | "SATUAN"): Line {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, jenis, serviceId: "", amount: "" };
}

function bulat1(value: number): number {
  return Math.round(value * 10) / 10;
}

export default function TransactionForm() {
  const router = useRouter();
  const access = useMenuAccess("transaksi");
  const { apiGet, apiSend } = useApi();

  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [masterError, setMasterError] = useState("");

  const [mode, setMode] = useState<"KILOAN" | "SATUAN">("KILOAN");
  const [lines, setLines] = useState<Line[]>([{ id: "awal", jenis: "KILOAN", serviceId: "", amount: "" }]);
  const [customerId, setCustomerId] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [showCustomerDialog, setShowCustomerDialog] = useState(false);

  const [voucherInput, setVoucherInput] = useState("");
  const [voucherApplied, setVoucherApplied] = useState("");
  const [poin, setPoin] = useState("");

  const [antarAktif, setAntarAktif] = useState(false);
  const [antarJenis, setAntarJenis] = useState("PENGANTARAN");
  const [antarAlamat, setAntarAlamat] = useState("");
  const [antarJadwal, setAntarJadwal] = useState("");
  const [antarOngkos, setAntarOngkos] = useState("0");
  const [antarKurir, setAntarKurir] = useState("");
  const [cabangId, setCabangId] = useState("");

  const [skema, setSkema] = useState("BAYAR_LUNAS");
  const [metode, setMetode] = useState<Method>("TUNAI");
  const [dpAmount, setDpAmount] = useState("");
  const [uangDiterima, setUangDiterima] = useState("");
  const [namaPengirim, setNamaPengirim] = useState("");
  const [bankPengirim, setBankPengirim] = useState("");
  const [saldoJumlah, setSaldoJumlah] = useState("");
  const [saldoId, setSaldoId] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Transaction | null>(null);

  const fitur = access.config?.fiturOpsional ?? {};
  const isFitur = (key: string) => fitur[key] === true;
  const banyakCabang = isFitur("banyakCabang");
  const promoAktif = isFitur("promoDanVoucher");
  const poinAktif = isFitur("programLoyalitas");
  const antarFitur = isFitur("antarJemput");
  const transferAktif = isFitur("pembayaranTransfer");
  const qrisAktif = isFitur("pembayaranQris");
  const saldoAktif = isFitur("paketLanggananDanSaldoPelanggan");
  const skemaProduk = access.config?.skemaPembayaran ?? "BAYAR_LUNAS";
  const dpProduk = skemaProduk === "DP_DAN_PELUNASAN";
  const canCreate = access.permissions?.bisaBuat ?? false;

  useEffect(() => {
    if (access.status !== "ready") return;
    setSkema(dpProduk ? "DP_DAN_PELUNASAN" : "BAYAR_LUNAS");
  }, [access.status, dpProduk]);

  useEffect(() => {
    if (access.status !== "ready") return;
    let aktif = true;
    async function load() {
      setMasterError("");
      const [c, s] = await Promise.all([
        apiGet<{ data?: CustomerOption[] }>("/api/proxy/customers"),
        apiGet<{ data?: ServiceOption[] }>("/api/proxy/services?aktif=true"),
      ]);
      if (!aktif) return;
      if (c.ok && isRecord(c.data) && Array.isArray(c.data.data)) setCustomers(c.data.data);
      if (s.ok && isRecord(s.data) && Array.isArray(s.data.data)) {
        setServices((s.data.data as ServiceOption[]).filter((item) => item.statusAktif !== false));
      }
      if (!c.ok && c.status !== 401) setMasterError(c.pesan);
      else if (!s.ok && s.status !== 401) setMasterError(s.pesan);
    }
    void load();
    return () => { aktif = false; };
  }, [access.status, apiGet]);

  const canReadBranches = access.menu.some(
    (item) => item.kode === "cabang" && item.izin?.bisaBaca,
  );
  useEffect(() => {
    if (access.status !== "ready" || !banyakCabang || !canReadBranches) return;
    void apiGet<{ data?: Branch[] }>("/api/proxy/branches").then((res) => {
      if (res.ok && isRecord(res.data) && Array.isArray(res.data.data)) setBranches(res.data.data);
    });
  }, [access.status, banyakCabang, canReadBranches, apiGet]);

  useEffect(() => {
    if (!antarAktif || users.length > 0) return;
    void apiGet<{ data?: UserOption[] }>("/api/proxy/deliveries/couriers").then((res) => {
      if (res.ok && isRecord(res.data) && Array.isArray(res.data.data)) setUsers(res.data.data);
    });
  }, [antarAktif, users.length, apiGet]);

  const customerOptions = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    const filtered = q ? customers.filter((c) => `${c.nama} ${c.nomorTelepon}`.toLowerCase().includes(q)) : customers;
    const selected = customers.find((c) => String(c.idPelanggan) === customerId);
    const list = selected && !filtered.some((c) => c.idPelanggan === selected.idPelanggan) ? [selected, ...filtered] : filtered;
    return [
      { value: "", label: list.length ? "Pilih pelanggan" : "Tidak ada pelanggan" },
      ...list.map((c) => ({ value: String(c.idPelanggan), label: `${c.nama} — ${c.nomorTelepon}` })),
    ];
  }, [customers, customerQuery, customerId]);

  const layananOptions = useCallback((jenis: "KILOAN" | "SATUAN") => {
    const list = services.filter((s) => s.jenisLayanan === jenis);
    return [
      { value: "", label: list.length ? "Pilih layanan" : "Tidak ada layanan aktif" },
      ...list.map((s) => ({ value: String(s.idLayanan), label: `${s.namaLayanan} · ${formatRupiah(s.tarif)}/${jenis === "KILOAN" ? "kg" : "item"}` })),
    ];
  }, [services]);

  function layananDari(line: Line): ServiceOption | undefined {
    return services.find((s) => String(s.idLayanan) === line.serviceId);
  }

  function updateLine(id: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  }

  function hapusLine(id: string) {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.id !== id)));
  }

  function pilihMode(next: "KILOAN" | "SATUAN") {
    setMode(next);
    // Baris kosong mengikuti mode baru; baris yang sudah dipilih dibiarkan.
    setLines((prev) => prev.map((line) => (!line.serviceId && !line.amount ? { ...line, jenis: next } : line)));
  }

  const estimasiSubtotal = useMemo(
    () => lines.reduce((sum, line) => {
      const svc = layananDari(line);
      const jumlah = Number(line.amount);
      if (!svc || !Number.isFinite(jumlah) || jumlah <= 0) return sum;
      return sum + Math.round(jumlah * svc.tarif);
    }, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, services],
  );

  const estimasiOngkos = antarAktif ? Math.max(0, Math.round(Number(antarOngkos) || 0)) : 0;
  const estimasiTotal = estimasiSubtotal + estimasiOngkos;
  const bayarSekarang = skema === "DP_DAN_PELUNASAN" && dpProduk
    ? Math.max(0, Math.round(Number(dpAmount) || 0))
    : estimasiTotal;
  const kembalianPerkiraan = metode === "TUNAI"
    ? Math.round(Number(uangDiterima) || 0) - bayarSekarang
    : null;

  const metodeOptions = useMemo(() => {
    const list: { value: Method; label: string }[] = [{ value: "TUNAI", label: "Tunai" }];
    if (transferAktif) list.push({ value: "TRANSFER", label: "Transfer" });
    if (qrisAktif) list.push({ value: "QRIS", label: "QRIS" });
    if (saldoAktif) list.push({ value: "SALDO", label: "Saldo" });
    return list;
  }, [transferAktif, qrisAktif, saldoAktif]);

  useEffect(() => {
    if (!metodeOptions.some((option) => option.value === metode)) setMetode("TUNAI");
  }, [metodeOptions, metode]);

  function validate(): string | null {
    if (!customerId) return "Pilih pelanggan terlebih dahulu.";
    if (lines.length === 0) return "Tambahkan minimal satu layanan.";
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const svc = layananDari(line);
      if (!svc) return `Pilih layanan pada baris ${i + 1}.`;
      const jumlah = Number(line.amount);
      if (svc.jenisLayanan === "KILOAN") {
        if (!Number.isFinite(jumlah) || jumlah <= 0) return `Berat pada baris ${i + 1} harus lebih dari 0.`;
        if (Math.abs(bulat1(jumlah) - jumlah) > 0.0001) return `Berat pada baris ${i + 1} harus kelipatan 0,1 kg.`;
      } else if (!Number.isInteger(jumlah) || jumlah <= 0) {
        return `Jumlah pada baris ${i + 1} harus bilangan bulat lebih dari 0.`;
      }
    }
    if (poinAktif && poin.trim()) {
      const n = Number(poin);
      if (!Number.isInteger(n) || n <= 0) return "Poin yang ditukar harus bilangan bulat lebih dari 0.";
    }
    if (antarAktif) {
      if (!antarAlamat.trim()) return "Alamat antar jemput wajib diisi.";
      if (!antarJadwal) return "Jadwal antar jemput wajib diisi.";
    }
    if (dpProduk && skema === "DP_DAN_PELUNASAN") {
      const dp = Number(dpAmount);
      if (!Number.isFinite(dp) || dp <= 0) return "Jumlah DP harus lebih dari 0.";
    }
    if (metode === "TUNAI" && !(Number(uangDiterima) > 0)) return "Uang diterima wajib diisi.";
    if (metode === "TRANSFER" && (!namaPengirim.trim() || !bankPengirim.trim())) return "Nama dan bank pengirim wajib diisi untuk transfer.";
    if (metode === "SALDO" && !(Number(saldoJumlah) > 0)) return "Jumlah potong saldo wajib diisi.";
    return null;
  }

  function buildPayment(sisa: number): PaymentPayload {
    const payload: PaymentPayload = { metode };
    if (metode === "SALDO") {
      payload.jumlahBayar = Math.min(Math.max(1, Math.round(Number(saldoJumlah) || sisa)), sisa);
      if (saldoId.trim() && Number(saldoId) > 0) payload.saldoId = Math.round(Number(saldoId));
      return payload;
    }
    if (dpProduk && skema === "DP_DAN_PELUNASAN") {
      const dp = Math.round(Number(dpAmount) || 0);
      payload.jumlahBayar = dp > 0 ? Math.min(dp, sisa) : sisa;
    } else {
      payload.jumlahBayar = sisa;
      if (dpProduk) payload.skema = "BAYAR_LUNAS";
    }
    if (metode === "TUNAI") payload.uangDiterima = Math.round(Number(uangDiterima) || sisa);
    if (metode === "TRANSFER") {
      payload.namaPengirim = namaPengirim.trim();
      payload.bankPengirim = bankPengirim.trim();
    }
    return payload;
  }

  async function simpan(denganPembayaran: boolean) {
    if (!canCreate) return;
    const validation = validate();
    if (validation) { setError(validation); return; }
    setSaving(true);
    setError("");
    setCreated(null);

    const items = lines.map((line) => {
      const svc = layananDari(line)!;
      const jumlah = Number(line.amount);
      return svc.jenisLayanan === "KILOAN"
        ? { serviceId: svc.idLayanan, weightKg: bulat1(jumlah) }
        : { serviceId: svc.idLayanan, quantity: Math.round(jumlah) };
    });
    const payload: Record<string, unknown> = { customerId: Number(customerId), items };
    if (promoAktif && voucherApplied) payload.kodeVoucher = voucherApplied;
    if (poinAktif && poin.trim()) payload.tukarPoin = Math.round(Number(poin));
    if (antarAktif) {
      payload.antarJemput = {
        jenis: antarJenis,
        alamat: antarAlamat.trim(),
        waktuJadwal: `${antarJadwal}:00+07:00`,
        ongkos: Math.max(0, Math.round(Number(antarOngkos) || 0)),
        ...(antarKurir ? { kurirId: Number(antarKurir) } : {}),
      };
    }
    if (banyakCabang && cabangId) payload.cabangId = Number(cabangId);

    const createRes = await apiSend<Transaction>("/api/proxy/transactions", "POST", payload);
    if (!createRes.ok) {
      setSaving(false);
      if (createRes.status !== 401) setError(createRes.pesan);
      return;
    }
    const transaksi = createRes.data;

    if (denganPembayaran) {
      const payRes = await apiSend<unknown>(`/api/proxy/transactions/${transaksi.idTransaksi}/payments`, "POST", buildPayment(transaksi.sisaTagihan));
      if (!payRes.ok) {
        setSaving(false);
        if (payRes.status !== 401) {
          setError(`Transaksi ${transaksi.nomorNota} tersimpan, tetapi pembayaran gagal: ${payRes.pesan}`);
          setCreated(transaksi);
        }
        return;
      }
    }

    setSaving(false);
    router.replace(`/transaksi/${transaksi.idTransaksi}?baru=1${denganPembayaran ? "&cetak=1" : ""}`);
  }

  async function tambahPelanggan(body: { nama: string; nomorTelepon: string; alamat: string }) {
    const res = await apiSend<unknown>("/api/proxy/customers", "POST", body);
    return { ok: res.ok, pesan: res.ok ? undefined : res.pesan, data: res.ok ? res.data : undefined };
  }

  async function pelangganBaru(data: unknown, body: { nama: string; nomorTelepon: string }) {
    setShowCustomerDialog(false);
    if (isRecord(data) && typeof data.idPelanggan === "number") {
      const baru: CustomerOption = {
        idPelanggan: data.idPelanggan,
        nama: typeof data.nama === "string" ? data.nama : body.nama,
        nomorTelepon: typeof data.nomorTelepon === "string" ? data.nomorTelepon : body.nomorTelepon,
      };
      setCustomers((prev) => [baru, ...prev]);
      setCustomerId(String(baru.idPelanggan));
      return;
    }
    // Jawaban tanpa id: muat ulang lalu pilih berdasarkan nomor telepon.
    const res = await apiGet<{ data?: CustomerOption[] }>("/api/proxy/customers");
    if (res.ok && isRecord(res.data) && Array.isArray(res.data.data)) {
      const list = res.data.data as CustomerOption[];
      setCustomers(list);
      const cocok = list.find((c) => c.nomorTelepon === body.nomorTelepon);
      if (cocok) setCustomerId(String(cocok.idPelanggan));
    }
  }

  const kurirOptions = useMemo(() => [
    { value: "", label: "Tanpa kurir" },
    ...users.filter((u) => u.statusAktif !== false).map((u) => ({
      value: String(u.idPegawai),
      label: `${u.nama}${u.jabatan ? ` · ${u.jabatan}` : ""}`,
    })),
  ], [users]);

  const cabangOptions = useMemo(() => [
    { value: "", label: "Cabang pegawai (bawaan)" },
    ...branches.filter((b) => b.statusAktif !== false).map((b) => ({ value: String(b.idCabang), label: b.namaCabang })),
  ], [branches]);

  return (
    <div className={styles.page}>
      <nav className={styles.breadcrumb} aria-label="Breadcrumb">
        <button type="button" className={styles.backButton} onClick={() => router.push("/transaksi")}>← Kembali</button>
        <span className={styles.crumbSep}>/</span>
        <Link href="/transaksi" className={styles.crumbLink}>Transaksi</Link>
        <span className={styles.crumbSep}>/</span>
        <span className={styles.crumbNow}>Transaksi Baru</span>
      </nav>

      <PageHeader title="Transaksi Baru" />

      {access.status === "loading" ? (
        <section className={styles.panel}><div className={styles.stateBlock}><p className={styles.stateText}>Memuat formulir...</p></div></section>
      ) : access.status === "denied" ? (
        <EmptyCard><p>Anda tidak memiliki access ke halaman ini.</p></EmptyCard>
      ) : access.status === "error" ? (
        <EmptyCard>
          <div className={styles.stateBlock}>
            <p className={styles.errorText}>{access.error || "Halaman belum bisa dimuat. Coba lagi."}</p>
            <button type="button" className="btn btn-secondary" onClick={access.reload}>Coba lagi</button>
          </div>
        </EmptyCard>
      ) : !canCreate ? (
        <EmptyCard><p>Anda tidak memiliki izin membuat transaksi.</p></EmptyCard>
      ) : (
        <div className={styles.formLayout}>
          <div className={styles.formMain}>
            <section className={`${styles.panel} ${styles.formCardPanel}`}>
              <h2 className={styles.sectionTitle}>Data Pesanan</h2>

              <div className={styles.segmented} role="group" aria-label="Jenis layanan yang ditambahkan">
                <button type="button" className={`${styles.segment}${mode === "KILOAN" ? ` ${styles.segmentActive}` : ""}`} aria-pressed={mode === "KILOAN"} onClick={() => pilihMode("KILOAN")}>Kiloan</button>
                <button type="button" className={`${styles.segment}${mode === "SATUAN" ? ` ${styles.segmentActive}` : ""}`} aria-pressed={mode === "SATUAN"} onClick={() => pilihMode("SATUAN")}>Satuan</button>
              </div>

              <div className={styles.fieldRow}>
                <label className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Cari pelanggan</span>
                  <input className={styles.input} value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} placeholder="Nama atau nomor telepon" />
                </label>
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Pelanggan <span className={styles.requiredMark}>*</span></span>
                  <Dropdown label="" value={customerId} options={customerOptions} onSelect={setCustomerId} />
                </div>
              </div>
              <div className={styles.inlineActions}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCustomerDialog(true)}>Tambah Pelanggan</button>
                {masterError ? <span className={styles.errorText}>{masterError}</span> : null}
              </div>

              <div className={styles.fieldRow}>
                <div className={styles.readonlyField}>
                  <span className={styles.fieldLabel}>Pegawai penerima</span>
                  <span className={styles.readonlyValue}>{access.pegawai?.nama ?? "-"}</span>
                  <span className={styles.formHint}>Diambil dari sesi login, bukan input.</span>
                </div>
                <div className={styles.readonlyField}>
                  <span className={styles.fieldLabel}>Estimasi selesai</span>
                  <span className={styles.readonlyValue}>Dihitung server</span>
                  <span className={styles.formHint}>Dari durasi layanan terlama saat transaksi disimpan.</span>
                </div>
              </div>

              <div className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>Layanan <span className={styles.requiredMark}>*</span></span>
                <div className={styles.lineList}>
                  {lines.map((line, index) => {
                    const svc = layananDari(line);
                    return (
                      <div key={line.id} className={styles.lineCard}>
                        <div className={styles.lineHead}>
                          <span className={styles.lineTitle}>
                            Baris {index + 1}
                            <span className="badge badge-gray">{line.jenis === "KILOAN" ? "Kiloan" : "Satuan"}</span>
                          </span>
                          <button type="button" className={styles.lineRemove} onClick={() => hapusLine(line.id)} disabled={lines.length <= 1} aria-label={`Hapus baris ${index + 1}`}>Hapus</button>
                        </div>
                        <div className={styles.lineGrid}>
                          <Dropdown label="Layanan" value={line.serviceId} options={layananOptions(line.jenis)} onSelect={(value) => updateLine(line.id, { serviceId: value, amount: "" })} />
                          <label className={styles.fieldGroup}>
                            <span className={styles.fieldLabel}>{line.jenis === "KILOAN" ? "Berat (kg)" : "Jumlah (item)"}</span>
                            <input
                              className={styles.input}
                              type="number"
                              min={line.jenis === "KILOAN" ? 0.1 : 1}
                              step={line.jenis === "KILOAN" ? 0.1 : 1}
                              inputMode={line.jenis === "KILOAN" ? "decimal" : "numeric"}
                              value={line.amount}
                              onChange={(e) => updateLine(line.id, { amount: e.target.value })}
                              placeholder={line.jenis === "KILOAN" ? "Contoh: 3.5" : "Contoh: 2"}
                              disabled={!svc}
                            />
                          </label>
                        </div>
                        {svc ? (
                          <p className={styles.lineMeta}>
                            Tarif {formatRupiah(svc.tarif)} per {svc.jenisLayanan === "KILOAN" ? "kg" : "item"} · durasi {svc.durasiJam} jam
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className={styles.inlineActions}>
                  <button type="button" className="btn btn-secondary" onClick={() => setLines((prev) => [...prev, newLine(mode)])}>Tambah Layanan</button>
                </div>
              </div>

              <div className={styles.fieldRow}>
                {promoAktif ? (
                  <div className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Kode promo atau voucher</span>
                    <div className={styles.inlineField}>
                      <input className={styles.input} value={voucherInput} onChange={(e) => setVoucherInput(e.target.value)} placeholder="Contoh: HEMAT10" />
                      <button type="button" className="btn btn-secondary" onClick={() => setVoucherApplied(voucherInput.trim())} disabled={!voucherInput.trim()}>Pakai</button>
                    </div>
                    {voucherApplied ? (
                      <span className={styles.chip}>
                        Voucher {voucherApplied}
                        <button type="button" className={styles.chipRemove} onClick={() => { setVoucherApplied(""); setVoucherInput(""); }} aria-label="Hapus voucher">×</button>
                      </span>
                    ) : (
                      <span className={styles.formHint}>Satu voucher per transaksi, divalidasi server saat disimpan.</span>
                    )}
                  </div>
                ) : null}
                {poinAktif ? (
                  <label className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Tukar poin (opsional)</span>
                    <input className={styles.input} type="number" min={1} step={1} inputMode="numeric" value={poin} onChange={(e) => setPoin(e.target.value)} placeholder="Jumlah poin" />
                    <span className={styles.formHint}>1 poin = Rp100, maksimal separuh total. Dihitung server.</span>
                  </label>
                ) : null}
              </div>

              {antarFitur ? (
                <div className={styles.subSection}>
                  <Checkbox checked={antarAktif} onChange={setAntarAktif} label="Antar jemput" />
                  {antarAktif ? (
                    <div className={styles.form}>
                      <Dropdown label="Jenis" value={antarJenis} options={[{ value: "PENGANTARAN", label: "Pengantaran" }, { value: "PENJEMPUTAN", label: "Penjemputan" }]} onSelect={setAntarJenis} />
                      <label className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Alamat <span className={styles.requiredMark}>*</span></span>
                        <textarea className={styles.textarea} value={antarAlamat} onChange={(e) => setAntarAlamat(e.target.value)} placeholder="Alamat tujuan antar jemput" />
                      </label>
                      <div className={styles.fieldRow}>
                        <label className={styles.fieldGroup}>
                          <span className={styles.fieldLabel}>Waktu jadwal <span className={styles.requiredMark}>*</span></span>
                          <input className={styles.input} type="datetime-local" value={antarJadwal} onChange={(e) => setAntarJadwal(e.target.value)} />
                        </label>
                        <label className={styles.fieldGroup}>
                          <span className={styles.fieldLabel}>Ongkos (Rp)</span>
                          <input className={styles.input} type="number" min={0} step={500} inputMode="numeric" value={antarOngkos} onChange={(e) => setAntarOngkos(e.target.value)} />
                        </label>
                      </div>
                      <Dropdown label="Kurir (opsional)" value={antarKurir} options={kurirOptions} onSelect={setAntarKurir} />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {banyakCabang ? (
                <Dropdown label="Cabang transaksi" value={cabangId} options={cabangOptions} onSelect={setCabangId} />
              ) : null}
            </section>

            <section className={`${styles.panel} ${styles.formCardPanel}`}>
              <h2 className={styles.sectionTitle}>Pembayaran</h2>
              {dpProduk ? (
                <div className={styles.radioGroup} role="radiogroup" aria-label="Skema pembayaran">
                  <label className={styles.radioPill}>
                    <input type="radio" name="skema" value="DP_DAN_PELUNASAN" checked={skema === "DP_DAN_PELUNASAN"} onChange={() => setSkema("DP_DAN_PELUNASAN")} />
                    <span>DP dan Pelunasan</span>
                  </label>
                  <label className={styles.radioPill}>
                    <input type="radio" name="skema" value="BAYAR_LUNAS" checked={skema === "BAYAR_LUNAS"} onChange={() => setSkema("BAYAR_LUNAS")} />
                    <span>Bayar Lunas</span>
                  </label>
                </div>
              ) : (
                <p className={styles.formHint}>Skema produk: Bayar Lunas.</p>
              )}

              <div className={styles.radioGroup} role="radiogroup" aria-label="Metode pembayaran">
                {metodeOptions.map((option) => (
                  <label key={option.value} className={styles.radioPill}>
                    <input type="radio" name="metode" value={option.value} checked={metode === option.value} onChange={() => setMetode(option.value)} />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>

              {dpProduk && skema === "DP_DAN_PELUNASAN" ? (
                <label className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Jumlah DP (Rp) <span className={styles.requiredMark}>*</span></span>
                  <input className={styles.input} type="number" min={1} step={500} inputMode="numeric" value={dpAmount} onChange={(e) => setDpAmount(e.target.value)} placeholder="Kurang dari sisa tagihan" />
                  <span className={styles.formHint}>DP harus kurang dari sisa tagihan; pelunasan berikutnya menutup sisa. Divalidasi server.</span>
                </label>
              ) : null}

              {metode === "TUNAI" ? (
                <label className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Uang diterima (Rp) <span className={styles.requiredMark}>*</span></span>
                  <input className={styles.input} type="number" min={0} step={500} inputMode="numeric" value={uangDiterima} onChange={(e) => setUangDiterima(e.target.value)} placeholder="Uang tunai dari pelanggan" />
                  <span className={kembalianPerkiraan !== null && kembalianPerkiraan >= 0 ? styles.formHint : styles.formError}>
                    {kembalianPerkiraan === null
                      ? "Masukkan nominal untuk melihat perkiraan kembalian."
                      : kembalianPerkiraan >= 0
                        ? `Perkiraan kembalian: ${formatRupiah(kembalianPerkiraan)} (final dari server).`
                        : `Uang diterima kurang ${formatRupiah(Math.abs(kembalianPerkiraan))} dari perkiraan tagihan.`}
                  </span>
                </label>
              ) : null}

              {metode === "TRANSFER" ? (
                <div className={styles.fieldRow}>
                  <label className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Nama pengirim <span className={styles.requiredMark}>*</span></span>
                    <input className={styles.input} value={namaPengirim} onChange={(e) => setNamaPengirim(e.target.value)} placeholder="Nama pemilik rekening" />
                  </label>
                  <label className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Bank pengirim <span className={styles.requiredMark}>*</span></span>
                    <input className={styles.input} value={bankPengirim} onChange={(e) => setBankPengirim(e.target.value)} placeholder="Contoh: BCA" />
                  </label>
                  <p className={styles.formHint} style={{ gridColumn: "1 / -1" }}>Transfer dicatat setelah bukti pembayaran diverifikasi manual.</p>
                </div>
              ) : null}

              {metode === "QRIS" ? <p className={styles.formHint}>QRIS dicatat manual setelah pembayaran diterima.</p> : null}

              {metode === "SALDO" ? (
                <div className={styles.fieldRow}>
                  <label className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Jumlah potong saldo (Rp) <span className={styles.requiredMark}>*</span></span>
                    <input className={styles.input} type="number" min={1} step={500} inputMode="numeric" value={saldoJumlah} onChange={(e) => setSaldoJumlah(e.target.value)} placeholder="Nominal dari saldo pelanggan" />
                  </label>
                  <label className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>ID saldo (opsional)</span>
                    <input className={styles.input} type="number" min={1} inputMode="numeric" value={saldoId} onChange={(e) => setSaldoId(e.target.value)} placeholder="Kosongkan untuk saldo aktif" />
                  </label>
                </div>
              ) : null}
            </section>
          </div>

          <aside className={`${styles.panel} ${styles.summaryCard}`} aria-label="Ringkasan transaksi">
            <h2 className={styles.sectionTitle}>Ringkasan</h2>
            <div className={styles.summaryLines}>
              {lines.length === 0 ? <p className={styles.formHint}>Belum ada layanan.</p> : lines.map((line) => {
                const svc = layananDari(line);
                const jumlah = Number(line.amount);
                const subtotal = svc && Number.isFinite(jumlah) && jumlah > 0 ? Math.round(jumlah * svc.tarif) : 0;
                return (
                  <div key={line.id} className={styles.summaryLine}>
                    <span className={styles.summaryLineName}>
                      {svc?.namaLayanan ?? "Layanan belum dipilih"}
                      <span className={styles.summaryLineQty}>
                        {svc && Number.isFinite(jumlah) && jumlah > 0
                          ? svc.jenisLayanan === "KILOAN" ? ` · ${formatWeightKg(jumlah)}` : ` · ${jumlah} item`
                          : ""}
                      </span>
                    </span>
                    <span>{formatRupiah(subtotal)}</span>
                  </div>
                );
              })}
            </div>
            {antarAktif && estimasiOngkos > 0 ? (
              <div className={styles.summaryLine}><span>Ongkos antar jemput</span><span>{formatRupiah(estimasiOngkos)}</span></div>
            ) : null}
            <div className={styles.summaryDivider} />
            <div className={styles.summaryLine}><span>Skema</span><span>{dpProduk ? (skema === "DP_DAN_PELUNASAN" ? "DP dan Pelunasan" : "Bayar Lunas") : "Bayar Lunas"}</span></div>
            <div className={styles.summaryLine}><span>Metode</span><span>{metodeOptions.find((m) => m.value === metode)?.label ?? metode}</span></div>
            <div className={styles.summaryLine}><span>Dibayar sekarang</span><span>{formatRupiah(bayarSekarang)}</span></div>
            <div className={styles.summaryDivider} />
            <div className={styles.summaryTotal}>
              <span>Total Harga</span>
              <strong>{formatRupiah(estimasiTotal)}</strong>
            </div>
            <p className={styles.formHint}>Perkiraan dari tarif layanan. Total, diskon, poin, ongkos, dan estimasi selesai final dihitung server saat disimpan.</p>

            {created ? (
              <p className={styles.successText} role="status">
                Transaksi {created.nomorNota} tersimpan. <Link href={`/transaksi/${created.idTransaksi}`} className={styles.inlineLink}>Buka detail</Link>
              </p>
            ) : null}
            {error ? <p className={styles.formError} role="alert">{error}</p> : null}

            <div className={styles.summaryActions}>
              {created ? (
                <>
                  <Link href={`/transaksi/${created.idTransaksi}`} className="btn btn-primary">Buka Detail Transaksi</Link>
                  <Link href={`/transaksi/${created.idTransaksi}?cetak=1`} className="btn btn-secondary">Cetak Nota</Link>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-primary" onClick={() => void simpan(true)} disabled={saving} aria-busy={saving}>
                    {saving ? "Menyimpan..." : "Simpan dan Cetak Nota"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => void simpan(false)} disabled={saving}>
                    Simpan tanpa pembayaran
                  </button>
                </>
              )}
              <Link href="/transaksi" className="btn btn-secondary">Batal</Link>
            </div>
          </aside>
        </div>
      )}

      {showCustomerDialog ? (
        <CustomerQuickDialog
          onClose={() => setShowCustomerDialog(false)}
          onCreate={tambahPelanggan}
          onCreated={(data, body) => void pelangganBaru(data, body)}
        />
      ) : null}
    </div>
  );
}

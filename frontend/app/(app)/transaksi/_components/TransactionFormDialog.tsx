"use client";

import { useEffect, useMemo, useState } from "react";
import Checkbox from "../../../../components/Checkbox";
import Dropdown from "../../../../components/Dropdown";
import { formatRupiah } from "../../../../lib/format";
import Dialog from "./Dialog";
import type { CustomerOption, ServiceOption } from "./types";
import styles from "../transaksi.module.css";

type Line = { id: string; serviceId: string; amount: string };

type Props = {
  customers: CustomerOption[];
  services: ServiceOption[];
  onClose: () => void;
  onSaved: (result: unknown, options: { cetakNota: boolean }) => void;
  onUnauthorized: () => void;
};

function newLine(): Line {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, serviceId: "", amount: "" };
}

export default function TransactionFormDialog({ customers, services, onClose, onSaved, onUnauthorized }: Props) {
  const [customerId, setCustomerId] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [kodeVoucher, setKodeVoucher] = useState("");
  const [tukarPoin, setTukarPoin] = useState("");
  const [cetakNota, setCetakNota] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => `${c.nama} ${c.nomorTelepon}`.toLowerCase().includes(q));
  }, [customers, customerQuery]);

  const customerOptions = useMemo(() => {
    const opts = filteredCustomers.map((c) => ({ value: String(c.idPelanggan), label: `${c.nama} — ${c.nomorTelepon}` }));
    return [{ value: "", label: opts.length ? "Pilih pelanggan" : "Tidak ada pelanggan cocok" }, ...opts];
  }, [filteredCustomers]);

  // keep selected customer visible even if filtered out
  useEffect(() => {
    if (!customerId) return;
    if (filteredCustomers.some((c) => String(c.idPelanggan) === customerId)) return;
    const selected = customers.find((c) => String(c.idPelanggan) === customerId);
    if (selected) setCustomerQuery("");
  }, [customerId, filteredCustomers, customers]);

  const serviceOptions = useMemo(() => {
    return [{ value: "", label: "Pilih layanan" }, ...services.map((s) => ({
      value: String(s.idLayanan),
      label: `${s.namaLayanan} (${s.jenisLayanan === "KILOAN" ? "Kiloan" : "Satuan"})`,
    }))];
  }, [services]);

  function serviceById(id: string) { return services.find((s) => String(s.idLayanan) === id); }

  function updateLine(id: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }
  function removeLine(id: string) {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.id !== id)));
  }

  function validate(): string | null {
    if (!customerId) return "Pilih pelanggan terlebih dahulu.";
    if (lines.length === 0) return "Tambahkan minimal satu layanan.";
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const svc = serviceById(line.serviceId);
      if (!svc) return `Pilih layanan pada baris ${i + 1}.`;
      const n = Number(line.amount);
      if (svc.jenisLayanan === "KILOAN") {
        if (!Number.isFinite(n) || n <= 0) return `Berat pada baris ${i + 1} harus lebih dari 0.`;
        // ketelitian 0,1 kg
        const rounded = Math.round(n * 10) / 10;
        if (Math.abs(rounded - n) > 0.0001) return `Berat pada baris ${i + 1} harus kelipatan 0,1 kg.`;
      } else {
        if (!Number.isInteger(n) || n <= 0) return `Jumlah pada baris ${i + 1} harus bilangan bulat lebih dari 0.`;
      }
    }
    if (tukarPoin.trim()) {
      const p = Number(tukarPoin);
      if (!Number.isInteger(p) || p <= 0) return "Poin yang ditukar harus bilangan bulat lebih dari 0.";
    }
    return null;
  }

  async function submit() {
    const v = validate();
    if (v) { setError(v); return; }
    setSaving(true);
    setError("");
    try {
      const items = lines.map((line) => {
        const svc = serviceById(line.serviceId)!;
        if (svc.jenisLayanan === "KILOAN") {
          return { serviceId: svc.idLayanan, weightKg: Math.round(Number(line.amount) * 10) / 10 };
        }
        return { serviceId: svc.idLayanan, quantity: Math.round(Number(line.amount)) };
      });
      const payload: any = { customerId: Number(customerId), items };
      if (kodeVoucher.trim()) payload.kodeVoucher = kodeVoucher.trim();
      if (tukarPoin.trim()) payload.tukarPoin = Math.round(Number(tukarPoin));

      const response = await fetch("/api/proxy/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.status === 401) { onUnauthorized(); return; }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { setError((data as { pesan?: string }).pesan || "Transaksi belum bisa disimpan."); return; }
      onSaved(data, { cetakNota });
    } catch {
      setError("Server belum bisa dihubungi. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title="Transaksi Baru" onClose={onClose} dismissible={!saving} wide
      footer={<>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Batal</button>
        <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={saving} aria-busy={saving}>{saving ? "Menyimpan..." : "Simpan transaksi"}</button>
      </>}>
      <div className={styles.form}>
        <label className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Cari pelanggan</span>
          <input className={styles.input} value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} placeholder="Ketik nama atau nomor telepon" />
        </label>
        <Dropdown label="Pelanggan *" value={customerId} options={customerOptions} onSelect={setCustomerId} />
        {!customers.length ? <p className={styles.formHint}>Belum ada data pelanggan. Tambahkan pelanggan dulu dari menu Pelanggan.</p> : null}

        <div className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>Layanan <span className={styles.requiredMark}>*</span></span>
          <div className={styles.lineItems}>
            {lines.map((line, index) => {
              const svc = serviceById(line.serviceId);
              const isKiloan = svc?.jenisLayanan === "KILOAN";
              return (
                <div key={line.id} className={styles.lineRow}>
                  <div>
                    <Dropdown label={`Layanan ${index + 1}`} value={line.serviceId} options={serviceOptions} onSelect={(v) => updateLine(line.id, { serviceId: v, amount: "" })} />
                    {svc ? (
                      <p className={styles.lineMeta}>
                        Tarif: {formatRupiah(svc.tarif)} / {svc.jenisLayanan === "KILOAN" ? "kg" : "item"} · Estimasi {svc.durasiJam} jam
                      </p>
                    ) : null}
                  </div>
                  <label className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>{isKiloan ? "Berat (kg)" : "Jumlah"}</span>
                    <input
                      className={styles.input}
                      type="number"
                      min={isKiloan ? 0.1 : 1}
                      step={isKiloan ? 0.1 : 1}
                      inputMode={isKiloan ? "decimal" : "numeric"}
                      value={line.amount}
                      onChange={(e) => updateLine(line.id, { amount: e.target.value })}
                      placeholder={isKiloan ? "Contoh: 3.5" : "Contoh: 2"}
                      disabled={!svc}
                    />
                  </label>
                  <button type="button" className={styles.lineRemove} onClick={() => removeLine(line.id)} disabled={lines.length <= 1} aria-label={`Hapus baris ${index + 1}`}>
                    Hapus
                  </button>
                </div>
              );
            })}
          </div>
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => setLines((p) => [...p, newLine()])}>Tambah layanan</button>
          </div>
          <p className={styles.formHint}>Total harga, diskon, poin, dan ongkos dihitung oleh server saat transaksi disimpan. Tarif di atas hanya informasi dari data layanan.</p>
        </div>

        <div className={styles.fieldRow}>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Kode voucher (opsional)</span>
            <input className={styles.input} value={kodeVoucher} onChange={(e) => setKodeVoucher(e.target.value)} placeholder="Contoh: HEMAT10" />
          </label>
          <label className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Tukar poin (opsional)</span>
            <input className={styles.input} type="number" min={1} step={1} inputMode="numeric" value={tukarPoin} onChange={(e) => setTukarPoin(e.target.value)} placeholder="Jumlah poin" />
          </label>
        </div>

        <Checkbox
          checked={cetakNota}
          onChange={setCetakNota}
          label="Buka nota untuk dicetak setelah transaksi tersimpan"
        />

        {error ? <p className={styles.formError} role="alert">{error}</p> : null}
      </div>
    </Dialog>
  );
}

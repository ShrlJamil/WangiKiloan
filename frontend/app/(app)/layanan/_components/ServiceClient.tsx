"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "../../../../components/EmptyPage";
import Dropdown from "../../../../components/Dropdown";
import Checkbox from "../../../../components/Checkbox";
import { formatRupiah } from "../../../../lib/format";

type ServiceKind = "KILOAN" | "SATUAN";

type Service = {
  idLayanan: number;
  kodeLayanan: string;
  namaLayanan: string;
  jenisLayanan: ServiceKind;
  tarifPerKg: number;
  tarifPerItem: number;
  tarif: number;
  durasiJam: number;
  statusAktif: boolean;
};

type Draft = { price: string; duration: string; active: boolean };
type FormState = {
  id: number | null;
  name: string;
  kind: ServiceKind;
  price: string;
  duration: string;
  active: boolean;
};

const kindOptions = [
  { value: "SEMUA", label: "Semua jenis" },
  { value: "KILOAN", label: "Kiloan" },
  { value: "SATUAN", label: "Satuan" },
];
const statusOptions = [
  { value: "SEMUA", label: "Semua status" },
  { value: "AKTIF", label: "Aktif" },
  { value: "NONAKTIF", label: "Nonaktif" },
];

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

function priceLabel(service: Service): string {
  return service.jenisLayanan === "KILOAN" ? "Harga per kg" : "Harga per item";
}

async function readError(response: Response): Promise<string> {
  try {
    const data = await response.json();
    return data.pesan ?? "Permintaan gagal, coba lagi.";
  } catch {
    return "Permintaan gagal, coba lagi.";
  }
}

export default function ServiceClient({
  initialServices,
}: {
  initialServices?: Service[] | null;
}) {
  const [services, setServices] = useState<Service[]>(initialServices ?? []);
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() =>
    Object.fromEntries(
      (initialServices ?? []).map((service) => [
        service.idLayanan,
        {
          price: String(service.tarif),
          duration: String(service.durasiJam),
          active: service.statusAktif,
        },
      ]),
    ),
  );
  const [loading, setLoading] = useState(!initialServices);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState("SEMUA");
  const [statusFilter, setStatusFilter] = useState("SEMUA");
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [formError, setFormError] = useState("");
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3200);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/proxy/services", { cache: "no-store" });
      if (response.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      const list: Service[] = data.data ?? [];
      setServices(list);
      setDrafts(
        Object.fromEntries(
          list.map((service) => [
            service.idLayanan,
            {
              price: String(service.tarif),
              duration: String(service.durasiJam),
              active: service.statusAktif,
            },
          ]),
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data layanan gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  const initialLoadedRef = useRef(Boolean(initialServices));
  useEffect(() => {
    if (initialLoadedRef.current) {
      initialLoadedRef.current = false;
      return;
    }
    void load();
  }, [load]);

  useEffect(() => {
    if (openMenuId === null) return;
    const close = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest(".row-menu")) setOpenMenuId(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [openMenuId]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return services.filter((service) => {
      if (kindFilter !== "SEMUA" && service.jenisLayanan !== kindFilter) return false;
      if (statusFilter === "AKTIF" && !service.statusAktif) return false;
      if (statusFilter === "NONAKTIF" && service.statusAktif) return false;
      if (needle && !`${service.namaLayanan} ${service.kodeLayanan}`.toLowerCase().includes(needle))
        return false;
      return true;
    });
  }, [services, query, kindFilter, statusFilter]);

  const kiloan = visible.filter((service) => service.jenisLayanan === "KILOAN");
  const satuan = visible.filter((service) => service.jenisLayanan === "SATUAN");

  function updateDraft(id: number, patch: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));
  }

  function isDirty(service: Service): boolean {
    const draft = drafts[service.idLayanan];
    if (!draft) return false;
    return (
      Number(draft.price) !== service.tarif ||
      Number(draft.duration) !== service.durasiJam ||
      draft.active !== service.statusAktif
    );
  }

  async function patchService(id: number, body: Record<string, unknown>): Promise<boolean> {
    const response = await fetch(`/api/proxy/services/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 401) {
      window.location.href = "/login";
      return false;
    }
    if (!response.ok) throw new Error(await readError(response));
    return true;
  }

  async function saveRow(service: Service) {
    const draft = drafts[service.idLayanan];
    const price = Number(draft.price);
    const duration = Number(draft.duration);
    if (!price || price <= 0 || !duration || duration <= 0) {
      showToast("Tarif dan estimasi harus lebih dari 0.");
      return;
    }
    setSavingId(service.idLayanan);
    try {
      const body: Record<string, unknown> = {
        durasiJam: duration,
        statusAktif: draft.active,
      };
      if (service.jenisLayanan === "KILOAN") body.tarifPerKg = price;
      else body.tarifPerItem = price;
      if (await patchService(service.idLayanan, body)) {
        showToast(`Layanan ${service.namaLayanan} tersimpan.`);
        await load();
      }
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Layanan gagal disimpan.");
    } finally {
      setSavingId(null);
    }
  }

  async function toggleActive(service: Service) {
    setOpenMenuId(null);
    setSavingId(service.idLayanan);
    try {
      if (await patchService(service.idLayanan, { statusAktif: !service.statusAktif })) {
        showToast(
          service.statusAktif
            ? `Layanan ${service.namaLayanan} dinonaktifkan.`
            : `Layanan ${service.namaLayanan} diaktifkan.`,
        );
        await load();
      }
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Status layanan gagal diubah.");
    } finally {
      setSavingId(null);
    }
  }

  function openAdd(kind: ServiceKind) {
    setFormError("");
    setForm({ id: null, name: "", kind, price: "", duration: "24", active: true });
  }

  function openEdit(service: Service) {
    setOpenMenuId(null);
    setFormError("");
    setForm({
      id: service.idLayanan,
      name: service.namaLayanan,
      kind: service.jenisLayanan,
      price: String(service.tarif),
      duration: String(service.durasiJam),
      active: service.statusAktif,
    });
  }

  async function submitForm() {
    if (!form) return;
    const price = Number(form.price);
    const duration = Number(form.duration);
    if (!form.name.trim()) return setFormError("Nama layanan wajib diisi.");
    if (!price || price <= 0) return setFormError("Tarif harus lebih dari 0.");
    if (!duration || duration <= 0) return setFormError("Estimasi harus lebih dari 0 jam.");
    setSavingForm(true);
    setFormError("");
    try {
      const body: Record<string, unknown> = {
        namaLayanan: form.name.trim(),
        jenisLayanan: form.kind,
        durasiJam: duration,
        statusAktif: form.active,
      };
      if (form.kind === "KILOAN") body.tarifPerKg = price;
      else body.tarifPerItem = price;
      if (form.id === null) {
        const response = await fetch("/api/proxy/services", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (response.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (!response.ok) throw new Error(await readError(response));
        showToast(`Layanan ${form.name.trim()} ditambahkan.`);
      } else {
        if (!(await patchService(form.id, body))) return;
        showToast(`Layanan ${form.name.trim()} tersimpan.`);
      }
      setForm(null);
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Layanan gagal disimpan.");
    } finally {
      setSavingForm(false);
    }
  }

  function renderGroup(title: string, list: Service[]) {
    if (list.length === 0) return null;
    return (
      <section className="service-group" aria-label={title}>
        <h2>{title}</h2>
        <div className="service-list">
          {list.map((service) => {
            const draft = drafts[service.idLayanan] ?? {
              price: String(service.tarif),
              duration: String(service.durasiJam),
              active: service.statusAktif,
            };
            const dirty = isDirty(service);
            return (
              <article className="panel service-card" key={service.idLayanan}>
                <div className="service-name">
                  <div className="service-title">
                    <strong>{service.namaLayanan}</strong>
                    <span className={`badge ${service.statusAktif ? "badge-green" : "badge-gray"}`}>
                      {service.statusAktif ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                </div>
                <label className="field service-field">
                  <span className="service-field-prefix">{priceLabel(service)}</span>
                  <input
                    inputMode="numeric"
                    value={draft.price ? formatRupiah(Number(draft.price)) : ""}
                    onChange={(event) =>
                      updateDraft(service.idLayanan, { price: digitsOnly(event.target.value) })
                    }
                    aria-label={`${priceLabel(service)} ${service.namaLayanan}`}
                  />
                </label>
                <label className="field service-field">
                  <span className="service-field-prefix">Estimasi (jam)</span>
                  <input
                    inputMode="numeric"
                    value={draft.duration}
                    onChange={(event) =>
                      updateDraft(service.idLayanan, { duration: digitsOnly(event.target.value) })
                    }
                    aria-label={`Estimasi jam ${service.namaLayanan}`}
                  />
                </label>
                <Checkbox
                  className="service-active"
                  label="Aktif"
                  ariaLabel={`Aktif ${service.namaLayanan}`}
                  checked={draft.active}
                  onChange={(checked) => updateDraft(service.idLayanan, { active: checked })}
                />
                <button
                  type="button"
                  className="btn btn-secondary service-save"
                  disabled={!dirty || savingId === service.idLayanan}
                  onClick={() => void saveRow(service)}
                >
                  {savingId === service.idLayanan ? "Menyimpan" : "Simpan"}
                </button>
                <div className="row-menu">
                  <button
                    type="button"
                    className="dots-button row-menu-button"
                    aria-label={`Aksi ${service.namaLayanan}`}
                    aria-haspopup="menu"
                    aria-expanded={openMenuId === service.idLayanan}
                    onClick={() =>
                      setOpenMenuId(openMenuId === service.idLayanan ? null : service.idLayanan)
                    }
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="12" cy="5" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="12" cy="19" r="1.8" />
                    </svg>
                  </button>
                  {openMenuId === service.idLayanan && (
                    <div className="row-menu-list" role="menu">
                      <button type="button" role="menuitem" onClick={() => openEdit(service)}>
                        Sunting layanan
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void toggleActive(service)}
                      >
                        {service.statusAktif ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <>
      <PageHeader
        title="Layanan dan Tarif"
        action={
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={() => openAdd("KILOAN")}>
              Tambah Layanan Kiloan
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => openAdd("SATUAN")}>
              Tambah Item Satuan
            </button>
          </div>
        }
      />

      <div className="panel service-toolbar">
        <label className="field service-search">
          Cari layanan
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nama atau kode layanan"
          />
        </label>
        <Dropdown label="Jenis" value={kindFilter} options={kindOptions} onSelect={setKindFilter} />
        <Dropdown
          label="Status"
          value={statusFilter}
          options={statusOptions}
          onSelect={setStatusFilter}
        />
      </div>

      {loading ? (
        <section className="panel empty-card" aria-live="polite">
          <p>Memuat layanan…</p>
        </section>
      ) : error ? (
        <section className="panel empty-card service-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void load()}>
            Coba lagi
          </button>
        </section>
      ) : visible.length === 0 ? (
        <section className="panel empty-card">
          <p>
            {services.length === 0
              ? "Belum ada layanan. Tambahkan layanan kiloan atau item satuan pertama."
              : "Tidak ada layanan yang cocok dengan pencarian dan filter ini."}
          </p>
        </section>
      ) : (
        <>
          {renderGroup("Layanan Kiloan", kiloan)}
          {renderGroup("Layanan Satuan", satuan)}
        </>
      )}

      {form && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setForm(null)}>
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label={form.id === null ? "Tambah layanan" : "Sunting layanan"}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2>{form.id === null ? "Tambah layanan" : "Sunting layanan"}</h2>
            <label className="field">
              Nama layanan
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder={form.kind === "KILOAN" ? "Cuci Kiloan Reguler" : "Cuci Satuan Kemeja"}
                autoFocus
              />
            </label>
            <Dropdown
              label="Jenis layanan"
              value={form.kind}
              options={[
                { value: "KILOAN", label: "Kiloan" },
                { value: "SATUAN", label: "Satuan" },
              ]}
              onSelect={(value) => setForm({ ...form, kind: value as ServiceKind })}
            />
            <label className="field">
              {form.kind === "KILOAN" ? "Harga per kg" : "Harga per item"}
              <input
                inputMode="numeric"
                value={form.price ? formatRupiah(Number(form.price)) : ""}
                onChange={(event) => setForm({ ...form, price: digitsOnly(event.target.value) })}
                placeholder="Rp8.000"
              />
            </label>
            <label className="field">
              Estimasi (jam)
              <input
                inputMode="numeric"
                value={form.duration}
                onChange={(event) =>
                  setForm({ ...form, duration: digitsOnly(event.target.value) })
                }
              />
            </label>
            <Checkbox
              className="service-active"
              label="Aktif"
              checked={form.active}
              onChange={(checked) => setForm({ ...form, active: checked })}
            />
            {formError && (
              <p className="form-error" role="alert">
                {formError}
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setForm(null)}>
                Batal
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingForm}
                onClick={() => void submitForm()}
              >
                {savingForm ? "Menyimpan" : "Simpan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}

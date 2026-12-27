import { PageHeader, EmptyCard } from "../../../components/EmptyPage";
import { getProfile } from "../../../lib/server";
import { roleLabels } from "../../../lib/types";

// Page profil employee yang sedang masuk, data dari /api/auth/me.
export default async function Page() {
  const employee = await getProfile();
  if (!employee) {
    return (
      <>
        <PageHeader title="Profil" />
        <EmptyCard>
          <p>Profil tidak tersedia, coba masuk kembali.</p>
        </EmptyCard>
      </>
    );
  }
  const roles =
    employee.daftarPeran.map((p) => roleLabels[p] ?? p).join(", ") ||
    roleLabels[employee.peran] ||
    employee.peran;
  const rows: [string, string][] = [
    ["Nama", employee.nama],
    ["Nama Pengguna", employee.username],
    ["Peran", roles],
    ["Jabatan", employee.jabatan || "-"],
    ["Nomor telepon", employee.nomorTelepon || "-"],
  ];
  return (
    <>
      <PageHeader title="Profil" />
      <section className="panel profile-card">
        <dl>
          {rows.map(([label, value]) => (
            <div key={label} className="profile-row">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div className="profile-row">
            <dt>Status</dt>
            <dd>
              <span className={`badge ${employee.statusAktif ? "badge-green" : "badge-gray"}`}>
                {employee.statusAktif ? "Aktif" : "Nonaktif"}
              </span>
            </dd>
          </div>
        </dl>
      </section>
    </>
  );
}

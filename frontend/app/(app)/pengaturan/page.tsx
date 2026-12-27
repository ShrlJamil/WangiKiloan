import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import SettingsClient from "./_components/SettingsClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/pengaturan", "/api/pengaturan"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <SettingsClient />
    </>
  );
}

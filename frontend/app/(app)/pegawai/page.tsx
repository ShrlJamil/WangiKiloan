import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import EmployeeClient from "./_components/EmployeeClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/users", "/api/users"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <EmployeeClient />
    </>
  );
}

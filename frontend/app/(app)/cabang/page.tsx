import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import BranchClient from "./_components/BranchClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/branches", "/api/branches"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <BranchClient />
    </>
  );
}

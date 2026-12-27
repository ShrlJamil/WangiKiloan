import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import InventoryClient from "./_components/InventoryClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/inventory", "/api/inventory"], ["/api/proxy/inventory/movements", "/api/inventory/movements"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <InventoryClient />
    </>
  );
}

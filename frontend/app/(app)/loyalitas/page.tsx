import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import LoyaltyClient from "./_components/LoyaltyClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/loyalty", "/api/loyalty"], ["/api/proxy/loyalty/history", "/api/loyalty/history"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <LoyaltyClient />
    </>
  );
}

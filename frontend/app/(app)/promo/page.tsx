import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import PromoVoucherClient from "./_components/PromoVoucherClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/promotions", "/api/promotions"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <PromoVoucherClient />
    </>
  );
}

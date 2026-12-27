import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import DeliveryClient from "./_components/DeliveryClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/deliveries", "/api/deliveries"], ["/api/proxy/deliveries/couriers", "/api/deliveries/couriers"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <DeliveryClient />
    </>
  );
}

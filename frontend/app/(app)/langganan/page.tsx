import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import SubscriptionClient from "./_components/SubscriptionClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/subscriptions", "/api/subscriptions"], ["/api/proxy/subscriptions/packages", "/api/subscriptions/packages"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <SubscriptionClient />
    </>
  );
}

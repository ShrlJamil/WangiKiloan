import InitialDataCache from "../../../components/InitialDataCache";
import { getInitialEntries } from "../../../lib/server";
import ReminderClient from "./_components/ReminderClient";

// Data awal daftar diambil di server bersama halaman, fetch pertama
// tabel membaca cache klien tanpa perjalanan jaringan tambahan.
export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/reminders", "/api/reminders"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <ReminderClient />
    </>
  );
}

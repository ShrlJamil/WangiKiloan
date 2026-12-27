import { getConfig, getMenu, getProfile, serverApi } from "../../../lib/server";
import TransactionList from "./_components/TransactionList";

// Data awal transaksi dan izin menu diambil di server bersama
// halaman, tabel tampil tanpa fase Memuat data.
export default async function Page() {
  const [initialData, menu, config, pegawai] = await Promise.all([
    serverApi<{ data?: never[]; ringkasan?: never }>("/api/transactions?limit=100"),
    getMenu(),
    getConfig(),
    getProfile(),
  ]);
  const item = menu.find((entry) => entry.kode === "transaksi");
  return (
    <TransactionList
      initialData={initialData as never}
      initialAccess={{
        permissions: item?.izin ?? null,
        config: config as never,
        pegawai: pegawai as never,
        menu: menu as never,
      }}
    />
  );
}

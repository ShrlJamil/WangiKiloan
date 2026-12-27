import { getConfig, getMenu, serverApi } from "../../../lib/server";
import CustomerClient from "./_components/CustomerClient";

// Data awal pelanggan dan izin menu diambil di server bersama halaman.
export default async function Page() {
  const [result, menu, config] = await Promise.all([
    serverApi<{ data?: never[] }>("/api/customers"),
    getMenu(),
    getConfig(),
  ]);
  const item = menu.find((entry) => entry.kode === "pelanggan");
  return (
    <CustomerClient
      initialCustomers={(result?.data as never[] | undefined) ?? null}
      initialPermissions={item?.izin ?? null}
      initialConfig={config as never}
    />
  );
}

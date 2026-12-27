import { getConfig, getMenu, serverApi } from "../../../lib/server";
import PickupClient from "./_components/PickupClient";

// Data awal tiga tab pengambilan diambil di server bersama halaman.
export default async function Page() {
  const [ready, unpaid, pickedToday, menu, config] = await Promise.all([
    serverApi<{ data?: never[] }>("/api/transactions?status=SIAP_DIAMBIL&limit=100"),
    serverApi<{ data?: never[] }>("/api/transactions?limit=100"),
    serverApi<{ data?: never[] }>("/api/transactions?status=SUDAH_DIAMBIL&limit=100"),
    getMenu(),
    getConfig(),
  ]);
  const item = menu.find((entry) => entry.kode === "pengambilan");
  const hasInitial = Boolean(ready && unpaid && pickedToday);
  return (
    <PickupClient
      initialLists={
        hasInitial
          ? {
              ready: (ready?.data ?? []) as never[],
              unpaid: (unpaid?.data ?? []) as never[],
              pickedToday: (pickedToday?.data ?? []) as never[],
            }
          : null
      }
      initialPermissions={item?.izin ?? null}
      initialConfig={config as never}
    />
  );
}

import { serverApi } from "../../../lib/server";
import ServiceClient from "./_components/ServiceClient";

// Data awal layanan diambil di server bersama halaman.
export default async function Page() {
  const result = await serverApi<{ data?: unknown[] }>("/api/services");
  return (
    <ServiceClient
      initialServices={(result?.data as never[] | undefined) ?? null}
    />
  );
}

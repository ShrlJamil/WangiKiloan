import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import Kerangka from "../../components/Kerangka";
import { ambilCabang, ambilMenu, ambilProfil } from "../../lib/server";

export default async function LayoutAplikasi({
  children,
}: {
  children: ReactNode;
}) {
  const [pegawai, menu, cabangMentah] = await Promise.all([
    ambilProfil(),
    ambilMenu(),
    ambilCabang(),
  ]);
  if (!pegawai) redirect("/login");
  const cabang = menu.some((item) => item.kode === "cabang")
    ? cabangMentah
    : [];
  return (
    <Kerangka menu={menu} pegawai={pegawai} cabang={cabang}>
      {children}
    </Kerangka>
  );
}

import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import AppShell from "../../components/AppShell";
import { getBranches, getConfig, getMenu, getProfile } from "../../lib/server";

export default async function AppLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [employee, menu, fetchedBranches, config] = await Promise.all([
    getProfile(),
    getMenu(),
    getBranches(),
    getConfig(),
  ]);
  if (!employee) redirect("/login");
  const branches = menu.some((item) => item.kode === "cabang")
    ? fetchedBranches
    : [];
  return (
    <AppShell menu={menu} employee={employee} branches={branches} config={config}>
      {children}
    </AppShell>
  );
}

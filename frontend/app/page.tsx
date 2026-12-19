import { redirect } from "next/navigation";
import { ambilMenu, ambilToken } from "../lib/server";

export default async function HalamanUtama() {
  if (!(await ambilToken())) redirect("/login");
  const menu = await ambilMenu();
  redirect(menu[0]?.path ?? "/login");
}

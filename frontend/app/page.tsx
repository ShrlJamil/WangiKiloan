import { redirect } from "next/navigation";
import { getMenu, getToken } from "../lib/server";

export default async function HomePage() {
  if (!(await getToken())) redirect("/login");
  const menu = await getMenu();
  redirect(menu[0]?.path ?? "/login");
}

import InitialDataCache from "../../../../components/InitialDataCache";
import { getInitialEntries } from "../../../../lib/server";
import RoleMenuClient from "./_components/RoleMenuClient";

export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/role-menus", "/api/role-menus"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <RoleMenuClient />
    </>
  );
}

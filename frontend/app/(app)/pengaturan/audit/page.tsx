import InitialDataCache from "../../../../components/InitialDataCache";
import { getInitialEntries } from "../../../../lib/server";
import AuditLogClient from "./_components/AuditLogClient";

export default async function Page() {
  const entries = await getInitialEntries([["/api/proxy/audit-logs?limit=10&offset=0", "/api/audit-logs?limit=10&offset=0"], ["/api/proxy/users", "/api/users"]]);
  return (
    <>
      <InitialDataCache entries={entries} />
      <AuditLogClient />
    </>
  );
}

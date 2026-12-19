import type { ReactNode } from "react";

export function PageHeader({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      {action}
    </div>
  );
}

export function EmptyCard({ children }: { children: ReactNode }) {
  return <section className="panel empty-card">{children}</section>;
}

// Placeholder halaman menu. Ganti isi komponen halaman dengan tampilan
// fitur aslinya, ambil data lewat /api/proxy/... sesuai docs/api.md.
export default function EmptyPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyCard>
        <p>Halaman {title} siap diisi.</p>
      </EmptyCard>
    </>
  );
}

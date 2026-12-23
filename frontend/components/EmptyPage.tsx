import type { ReactNode } from "react";

export function PageHeader({
  title,
  action,
  leading,
}: {
  title: string;
  action?: ReactNode;
  leading?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div className="page-header-title">
        {leading}
        <h1>{title}</h1>
      </div>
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

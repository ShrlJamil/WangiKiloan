import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WangiKiloan",
  description: "Sistem pengelolaan laundry kiloan",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}

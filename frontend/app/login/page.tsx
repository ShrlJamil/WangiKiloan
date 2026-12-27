import { apiBaseUrl } from "../../lib/server";
import LoginForm from "./_components/LoginForm";

// Nama dan logo gerai dari GET /api/config publik supaya halaman
// login mengikuti Pengaturan Gerai, logo bawaan bila belum diunggah.
async function getBranding(): Promise<{ storeName: string; storeLogo: string }> {
  try {
    const response = await fetch(`${apiBaseUrl()}/api/config`, {
      next: { revalidate: 30 },
    });
    if (!response.ok) return { storeName: "WangiKiloan", storeLogo: "" };
    const data = (await response.json()) as {
      namaGerai?: string;
      logoGerai?: string;
    };
    return {
      storeName: data.namaGerai?.trim() || "WangiKiloan",
      storeLogo: data.logoGerai ?? "",
    };
  } catch {
    return { storeName: "WangiKiloan", storeLogo: "" };
  }
}

export default async function LoginPage() {
  const { storeName, storeLogo } = await getBranding();
  return <LoginForm storeName={storeName} storeLogo={storeLogo} />;
}

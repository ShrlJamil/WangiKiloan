"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import Icon from "../../../components/Icon";

export default function LoginForm({
  storeName,
  storeLogo,
}: {
  storeName: string;
  storeLogo: string;
}) {
  const router = useRouter();
  const [error, setGalat] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const logoSrc = storeLogo || "/logo.svg";
  const isDefaultName = storeName === "WangiKiloan";
  const currentYear = new Date().getFullYear();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const username = String(formData.get("username") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    if (!username || !password) {
      setGalat("Isi username dan kata sandi terlebih dahulu.");
      return;
    }
    setSubmitting(true);
    setGalat("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          kataSandi: password,
          perangkat: navigator.userAgent.slice(0, 120),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setGalat(data.pesan ?? "Nama pengguna atau kata sandi salah.");
        setSubmitting(false);
        return;
      }
      // Tombol tetap memproses sampai halaman berpindah, supaya klik
      // pertama tidak terasa gagal saat dashboard masih dimuat.
      router.push(data.tujuan ?? "/transaksi");
    } catch {
      setGalat("Server belum bisa dihubungi. Coba lagi sebentar.");
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-panel" aria-hidden="true">
        <div className="brand brand-light">
          <span className="brand-mark">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoSrc}
              alt=""
              onError={(event) => {
                event.currentTarget.src = "/logo.svg";
              }}
            />
          </span>
          {storeName}
        </div>
        <div className="login-panel-text">
          <p>Laundry bersih, rapi, dan tepat waktu.</p>
          <span>Sistem pengelolaan laundry kiloan untuk pegawai gerai.</span>
        </div>
      </section>
      <section className="login-side">
        <form className="login-card" onSubmit={handleSubmit}>
          <div className="login-brand">
            {isDefaultName ? (
              <>
                Wangi<span>Kiloan</span>
              </>
            ) : (
              storeName
            )}
          </div>
          <h1>Login Pegawai</h1>
          <label className="field">
            <span>Nama Pengguna</span>
            <input
              autoFocus
              name="username"
              autoComplete="username"
              placeholder="Masukkan nama pengguna"
            />
          </label>
          <label className="field">
            <span>Kata Sandi</span>
            <span className="password-input">
              <input
                name="password"
                type={passwordVisible ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Masukkan kata sandi"
              />
              <button
                type="button"
                aria-label={
                  passwordVisible
                    ? "Sembunyikan kata sandi"
                    : "Tampilkan kata sandi"
                }
                onClick={() => setPasswordVisible((visible) => !visible)}
              >
                <Icon name="eye" size={19} />
              </button>
            </span>
          </label>
          {error && (
            <p role="alert" className="login-error">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
          >
            {submitting ? "Memproses..." : "Masuk"}
          </button>
          <p className="login-footer">
            © {currentYear} {storeName}, Sistem Manajemen Laundry Kiloan
          </p>
        </form>
      </section>
    </main>
  );
}

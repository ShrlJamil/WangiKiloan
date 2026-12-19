"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import Ikon from "../../components/Ikon";

export default function HalamanLogin() {
  const router = useRouter();
  const [galat, setGalat] = useState("");
  const [memproses, setMemproses] = useState(false);
  const [kataSandiTerlihat, setKataSandiTerlihat] = useState(false);

  async function masuk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nilai = new FormData(event.currentTarget);
    const username = String(nilai.get("username") ?? "").trim();
    const kataSandi = String(nilai.get("kataSandi") ?? "");
    if (!username || !kataSandi) {
      setGalat("Isi username dan kata sandi terlebih dahulu.");
      return;
    }
    setMemproses(true);
    setGalat("");
    try {
      const respons = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          kataSandi,
          perangkat: navigator.userAgent.slice(0, 120),
        }),
      });
      const data = await respons.json().catch(() => ({}));
      if (!respons.ok) {
        setGalat(data.pesan ?? "Username atau kata sandi salah.");
        return;
      }
      router.push(data.tujuan ?? "/");
      router.refresh();
    } catch {
      setGalat("Server belum bisa dihubungi. Coba lagi sebentar.");
    } finally {
      setMemproses(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-panel" aria-hidden="true">
        <div className="brand brand-terang">
          <span className="brand-mark"><img src="/logo.svg" alt="" /></span>
          WangiKiloan
        </div>
        <div className="login-panel-teks">
          <p>Laundry bersih, rapi, dan tepat waktu.</p>
          <span>Sistem pengelolaan laundry kiloan untuk pegawai gerai.</span>
        </div>
      </section>
      <section className="login-sisi">
        <form className="login-card" onSubmit={masuk}>
          <div className="login-brand">
            Wangi<span>Kiloan</span>
          </div>
          <h1>Login Pegawai</h1>
          <label className="field">
            <span>Username</span>
            <input
              autoFocus
              name="username"
              autoComplete="username"
              placeholder="Masukkan username"
            />
          </label>
          <label className="field">
            <span>Kata Sandi</span>
            <span className="input-mata">
              <input
                name="kataSandi"
                type={kataSandiTerlihat ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Masukkan kata sandi"
              />
              <button
                type="button"
                aria-label={
                  kataSandiTerlihat
                    ? "Sembunyikan kata sandi"
                    : "Tampilkan kata sandi"
                }
                onClick={() => setKataSandiTerlihat((nilai) => !nilai)}
              >
                <Ikon nama="mata" ukuran={19} />
              </button>
            </span>
          </label>
          {galat && (
            <p role="alert" className="login-galat">
              {galat}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={memproses}
          >
            {memproses ? "Memproses..." : "Masuk"}
          </button>
          <p className="login-kaki">
            © 2026 WangiKiloan, Sistem Manajemen Laundry Kiloan
          </p>
        </form>
      </section>
    </main>
  );
}

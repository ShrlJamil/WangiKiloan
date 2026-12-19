"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { memo } from "react";
import Ikon from "./Ikon";
import Dropdown from "./Dropdown";
import { labelPeran, type Cabang, type ItemMenu, type Pegawai } from "../lib/tipe";

function inisial(nama: string): string {
  return nama
    .split(" ")
    .slice(0, 2)
    .map((kata) => kata[0]?.toUpperCase() ?? "")
    .join("");
}

// Animasi semantik per nama ikon menu, dipetakan di globals.css.
const IkonMenu = memo(function IkonMenu({
  nama,
  ukuran,
}: {
  nama: string;
  ukuran?: number;
}) {
  return (
    <span className="nav-ikon" data-anim={nama} aria-hidden="true">
      <Ikon nama={nama} ukuran={ukuran} />
    </span>
  );
});

export default function Kerangka({
  menu,
  pegawai,
  cabang,
  children,
}: {
  menu: ItemMenu[];
  pegawai: Pegawai;
  cabang: Cabang[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const navRef = useRef<HTMLElement>(null);
  const bottomRef = useRef<HTMLElement>(null);
  const pillSebelumnya = useRef<number | null>(null);
  const [pill, setPill] = useState(0);
  const [pillDurasi, setPillDurasi] = useState(220);
  const [indikatorBawah, setIndikatorBawah] = useState({ kiri: 8, lebar: 0 });
  const [cabangAktif, setCabangAktif] = useState<string>("");
  const [lembarTerbuka, setLembarTerbuka] = useState(false);
  const [menuAkunTerbuka, setMenuAkunTerbuka] = useState(false);
  const [lembarMenutup, setLembarMenutup] = useState(false);
  // Selected optimistis: pill dan indikator bawah bergerak begitu menu
  // diklik, tidak menunggu respons RSC dari server. Pathname asli
  // mengambil alih begitu navigasi selesai.
  const [pathTujuan, setPathTujuan] = useState<string | null>(null);
  const [terbuka, setTerbuka] = useState<Record<string, boolean>>({});
  const [compact, setCompact] = useState(false);
  const pathTampil = pathTujuan ?? pathname;

  const daun = menu.filter((item) => !item.induk);
  const pathAktif = daun
    .filter(
      (item) =>
        pathTampil === item.path || pathTampil.startsWith(`${item.path}/`),
    )
    .sort((a, b) => b.path.length - a.path.length)[0]?.path;
  const aktif = (item: ItemMenu) => item.path === pathAktif;

  useLayoutEffect(() => {
    const sinkron = () => {
      const aktifEl =
        navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
      const indukEl = aktifEl?.closest(".nav-grup")?.querySelector<HTMLElement>(".nav-induk");
      const tujuan =
        (compact && aktifEl?.classList.contains("nav-anak") && indukEl
          ? indukEl
          : aktifEl
        )?.offsetTop ?? -100;
      const sebelum = pillSebelumnya.current;
      if (sebelum !== null && sebelum !== tujuan) {
        const jarak = Math.abs(tujuan - sebelum);
        setPillDurasi(Math.min(275, Math.max(220, 200 + jarak * 0.35)));
      }
      pillSebelumnya.current = tujuan;
      setPill(tujuan);
      const aktifBawah =
        bottomRef.current?.querySelector<HTMLElement>(".bottom-item.active");
      if (aktifBawah) {
        setIndikatorBawah((sebelumnya) =>
          sebelumnya.kiri === aktifBawah.offsetLeft &&
          sebelumnya.lebar === aktifBawah.offsetWidth
            ? sebelumnya
            : { kiri: aktifBawah.offsetLeft, lebar: aktifBawah.offsetWidth },
        );
      }
    };
    sinkron();
    const pengamat = new ResizeObserver(sinkron);
    if (navRef.current) pengamat.observe(navRef.current);
    if (bottomRef.current) pengamat.observe(bottomRef.current);
    return () => pengamat.disconnect();
  }, [pathAktif, menu, terbuka, compact]);

  useEffect(() => {
    try {
      const sesi = window.sessionStorage.getItem("wk_menu_terbuka");
      if (sesi) setTerbuka(JSON.parse(sesi) as Record<string, boolean>);
    } catch {
      // Keadaan dropdown hanya kenyamanan sesi, abaikan bila rusak.
    }
  }, []);

  useEffect(() => {
    const indukAktif = daun.find((item) => aktif(item))?.indukKode;
    if (indukAktif) {
      setTerbuka((sebelumnya) =>
        sebelumnya[indukAktif]
          ? sebelumnya
          : { ...sebelumnya, [indukAktif]: true },
      );
    }
    // aktif berubah mengikuti pathAktif.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathAktif]);

  useEffect(() => {
    setCompact(window.localStorage.getItem("wk_sidebar_compact") === "1");
  }, []);

  function alihkanCompact() {
    setCompact((sebelumnya) => {
      window.localStorage.setItem("wk_sidebar_compact", sebelumnya ? "0" : "1");
      return !sebelumnya;
    });
  }

  useEffect(() => {
    const tersimpan = window.localStorage.getItem("wk_cabang_aktif");
    if (tersimpan) setCabangAktif(tersimpan);
    else if (pegawai.cabangId) setCabangAktif(String(pegawai.cabangId));
    else if (cabang[0]) setCabangAktif(String(cabang[0].idCabang));
  }, [cabang, pegawai.cabangId]);

  useEffect(() => {
    setLembarTerbuka(false);
    setLembarMenutup(false);
    setPathTujuan((tujuan) => (tujuan === pathname ? null : tujuan));
  }, [pathname]);

  function klikMenu(
    event: React.MouseEvent,
    item: ItemMenu,
    tutup = false,
  ) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    setPathTujuan(item.path);
    if (tutup) {
      setLembarTerbuka(false);
      setLembarMenutup(false);
    }
  }

  function tutupLembar() {
    setLembarMenutup(true);
    window.setTimeout(() => {
      setLembarTerbuka(false);
      setLembarMenutup(false);
    }, 230);
  }

  async function keluar() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  const peranTampil =
    pegawai.daftarPeran.map((peran) => labelPeran[peran] ?? peran).join(", ") ||
    labelPeran[pegawai.peran] ||
    pegawai.peran;

  const pemilihCabang =
    cabang.length > 0 ? (
      <div className="branch-picker">
        <Dropdown
          label="Cabang Aktif"
          nilai={cabangAktif}
          pilihan={cabang.map((item) => ({
            nilai: String(item.idCabang),
            label: item.namaCabang,
          }))}
          onPilih={(nilai) => {
            setCabangAktif(nilai);
            window.localStorage.setItem("wk_cabang_aktif", nilai);
          }}
        />
      </div>
    ) : null;

  const profil = (
    <div className="staff">
      <div className="avatar" aria-hidden="true">
        {inisial(pegawai.nama)}
      </div>
      <div className="staff-nama">
        <strong>{pegawai.nama}</strong>
        <span>{peranTampil}</span>
      </div>
      <div className="menu-akun">
        <button
          type="button"
          className="tombol-titik-tiga"
          aria-label="Menu akun"
          aria-haspopup="menu"
          aria-expanded={menuAkunTerbuka}
          onClick={() => setMenuAkunTerbuka((t) => !t)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setMenuAkunTerbuka(false);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="12" cy="19" r="1.8" />
          </svg>
        </button>
        {menuAkunTerbuka && (
          <>
            <button
              type="button"
              className="menu-akun-latar"
              aria-label="Tutup menu akun"
              onClick={() => setMenuAkunTerbuka(false)}
            />
            <div className="menu-akun-daftar" role="menu">
              <Link
                href="/profil"
                role="menuitem"
                onClick={() => setMenuAkunTerbuka(false)}
              >
                Profil
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuAkunTerbuka(false);
                  void keluar();
                }}
              >
                Keluar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  function alihkanDropdown(kode: string) {
    setTerbuka((sebelumnya) => {
      const berikut = { ...sebelumnya, [kode]: !sebelumnya[kode] };
      try {
        window.sessionStorage.setItem(
          "wk_menu_terbuka",
          JSON.stringify(berikut),
        );
      } catch {
        // Abaikan, keadaan tetap hidup di state.
      }
      return berikut;
    });
  }

  // Pohon menu dari API: baris atas adalah daun tanpa induk dan menu
  // pengelompok, terurut urutan. Anak tampil menjorok di dropdownnya.
  function pohonMenu(daunTampil: ItemMenu[]) {
    const kodeDaun = new Set(daunTampil.map((item) => item.kode));
    return menu
      .filter(
        (item) =>
          (item.induk &&
            daunTampil.some((anak) => anak.indukKode === item.kode)) ||
          (!item.induk && !item.indukKode && kodeDaun.has(item.kode)),
      )
      .map((item) => ({
        item,
        anak: item.induk
          ? daunTampil.filter((anak) => anak.indukKode === item.kode)
          : [],
      }));
  }

  function tautanMenu(item: ItemMenu, tutup = false, anak = false) {
    return (
      <Link
        key={item.kode}
        href={item.path}
        prefetch
        aria-current={aktif(item) ? "page" : undefined}
        aria-label={item.label}
        title={compact && !tutup ? item.label : undefined}
        className={`${aktif(item) ? "nav-item active" : "nav-item"}${anak ? " nav-anak" : ""}`}
        onClick={(event) => klikMenu(event, item, tutup)}
      >
        <IkonMenu nama={item.ikon} />
        <span className="nav-label">{item.label}</span>
      </Link>
    );
  }

  function daftarMenu(daunTampil: ItemMenu[], tutup = false) {
    return pohonMenu(daunTampil).map(({ item, anak }) =>
      item.induk ? (
        <div key={item.kode} className="nav-grup">
          <button
            type="button"
            aria-expanded={compact && !tutup ? false : Boolean(terbuka[item.kode])}
            aria-label={item.label}
            title={compact && !tutup ? item.label : undefined}
            className={`nav-item nav-induk${anak.some(aktif) ? " berisi-aktif" : ""}`}
            onClick={() => {
              if (compact && !tutup) {
                setCompact(false);
                window.localStorage.setItem("wk_sidebar_compact", "0");
                if (!terbuka[item.kode]) alihkanDropdown(item.kode);
              } else {
                alihkanDropdown(item.kode);
              }
            }}
          >
            <IkonMenu nama={item.ikon} />
            <span className="nav-label">{item.label}</span>
            <span
              className={`nav-chevron${terbuka[item.kode] ? " terbuka" : ""}`}
              aria-hidden="true"
            >
              <Ikon nama="chevron-down" ukuran={16} />
            </span>
          </button>
          <div
            className={`nav-anak-wadah${terbuka[item.kode] ? " terbuka" : ""}`}
          >
            <div className="nav-anak-dalam">
              {anak.map((anakItem) => tautanMenu(anakItem, tutup, true))}
            </div>
          </div>
        </div>
      ) : (
        tautanMenu(item, tutup)
      ),
    );
  }

  const menuUtama = daun.slice(0, 4);
  const menuSisa = daun.slice(4);

  return (
    <div className={`app-shell${compact ? " compact" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><img src="/logo.svg" alt="" /></span>
          <span className="brand-nama">WangiKiloan</span>
          <button
            type="button"
            className="tombol-hamburger"
            aria-label={compact ? "Perbesar sidebar" : "Perkecil sidebar"}
            aria-expanded={!compact}
            title={compact ? "Perbesar sidebar" : "Perkecil sidebar"}
            onClick={alihkanCompact}
          >
            <Ikon nama="menu" ukuran={20} />
          </button>
        </div>
        {pemilihCabang}
        <nav
          ref={navRef}
          aria-label="Menu utama"
          style={
            {
              "--pill": `${pill}px`,
              "--pill-durasi": `${pillDurasi}ms`,
            } as CSSProperties
          }
        >
          <span
            className="nav-indicator"
            aria-hidden="true"
          />
          {daftarMenu(daun)}
        </nav>
        {profil}
      </aside>

      <main className="content">
        <div className="page-content" key={pathname}>{children}</div>
      </main>

      <nav ref={bottomRef} className="bottom-nav" aria-label="Menu utama">
        <span
          className="bottom-indicator"
          aria-hidden="true"
          style={{
            transform: `translateX(${indikatorBawah.kiri - 8}px)`,
            width: indikatorBawah.lebar,
          }}
        />
        {menuUtama.map((item) => (
          <Link
            key={item.kode}
            href={item.path}
            prefetch
            aria-current={aktif(item) ? "page" : undefined}
            className={`${aktif(item) ? "bottom-item active" : "bottom-item"}`}
            onClick={(event) => klikMenu(event, item)}
          >
            <IkonMenu nama={item.ikon} ukuran={21} />
            <span className="nav-label">{item.labelPendek || item.label}</span>
          </Link>
        ))}
        <button
          type="button"
          className={
            menuSisa.some(aktif) ? "bottom-item active" : "bottom-item"
          }
          aria-expanded={lembarTerbuka}
          onClick={() => (lembarTerbuka ? tutupLembar() : setLembarTerbuka(true))}
        >
          <IkonMenu nama="lainnya" ukuran={21} />
          <span className="nav-label">Lainnya</span>
        </button>
      </nav>

      {lembarTerbuka && (
        <div
          className={lembarMenutup ? "lembar-latar menutup" : "lembar-latar"}
          role="presentation"
          onClick={tutupLembar}
        >
          <section
            className={lembarMenutup ? "lembar-menu menutup" : "lembar-menu"}
            aria-label="Menu lainnya"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="brand">
              <span className="brand-mark" aria-hidden="true"><img src="/logo.svg" alt="" /></span>
              WangiKiloan
            </div>
            {pemilihCabang}
            <div className="lembar-daftar">
              {daftarMenu(menuSisa, true)}
            </div>
            {profil}
          </section>
        </div>
      )}
    </div>
  );
}

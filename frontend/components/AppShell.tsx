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
import Icon from "./Icon";
import Dropdown from "./Dropdown";
import { roleLabels, type Branch, type ItemMenu, type Employee } from "../lib/types";
import { primeSessionCache } from "../lib/session-cache";
import { installDataCache, prefetchMenuData } from "../lib/data-cache";

installDataCache();

function initials(name: string): string {
  return name
    .split(" ")
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

// Animasi semantik per name ikon menu, dipetakan di globals.css.
const MenuIcon = memo(function MenuIcon({
  name,
  size,
}: {
  name: string;
  size?: number;
}) {
  return (
    <span className="nav-icon" data-anim={name} aria-hidden="true">
      <Icon name={name} size={size} />
    </span>
  );
});

export default function AppShell({
  menu,
  employee,
  branches,
  config,
  children,
}: {
  menu: ItemMenu[];
  employee: Employee;
  branches: Branch[];
  config?: Record<string, unknown> | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const navRef = useRef<HTMLElement>(null);
  const bottomRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const previousPill = useRef<number | null>(null);
  const pillAnimation = useRef<number | null>(null);
  const [pill, setPill] = useState(0);
  const [pillDuration, setPillDuration] = useState(220);
  const [bottomIndicator, setBottomIndicator] = useState({ left: 8, width: 0 });
  const [activeBranch, setActiveBranch] = useState<string>("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [sheetClosing, setSheetClosing] = useState(false);
  // Selected optimistis: pill dan indikator bawah bergerak begitu menu
  // diklik, tidak menunggu respons RSC dari server. Pathname asli
  // mengambil alih begitu navigasi selesai.
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [compact, setCompact] = useState(false);
  // Nama dan logo gerai dari config, diperbarui seketika saat
  // Pengaturan Gerai disimpan lewat peristiwa wk-branding.
  const configStoreName =
    typeof config?.namaGerai === "string" ? config.namaGerai.trim() : "";
  const configStoreLogo =
    typeof config?.logoGerai === "string" ? config.logoGerai : "";
  const [storeName, setStoreName] = useState(configStoreName || "WangiKiloan");
  const [storeLogo, setStoreLogo] = useState(configStoreLogo);
  useEffect(() => {
    setStoreName(configStoreName || "WangiKiloan");
    setStoreLogo(configStoreLogo);
  }, [configStoreName, configStoreLogo]);
  useEffect(() => {
    function handleBranding(event: Event) {
      const detail = (
        event as CustomEvent<{ namaGerai?: string; logoGerai?: string }>
      ).detail;
      if (!detail) return;
      if (typeof detail.namaGerai === "string") {
        setStoreName(detail.namaGerai.trim() || "WangiKiloan");
      }
      if (typeof detail.logoGerai === "string") {
        setStoreLogo(detail.logoGerai);
      }
    }
    window.addEventListener("wk-branding", handleBranding);
    return () => window.removeEventListener("wk-branding", handleBranding);
  }, []);
  const displayPath = pendingPath ?? pathname;

  // Layout server sudah mengambil menu, profil, cabang, dan config.
  // Tanam ke cache sesi sebelum efek halaman berjalan supaya halaman
  // tidak mengambil ulang data yang sama lewat proxy tiap pindah menu.
  const primedSessionRef = useRef("");
  const primeKey = `${employee.idPegawai}:${menu.length}:${branches.length}:${config ? 1 : 0}:${configStoreName}:${configStoreLogo.length}`;
  if (primedSessionRef.current !== primeKey) {
    primedSessionRef.current = primeKey;
    primeSessionCache("/api/proxy/menu", { data: menu });
    primeSessionCache("/api/proxy/auth/me", employee);
    primeSessionCache("/api/proxy/branches", { data: branches });
    if (config) primeSessionCache("/api/proxy/config", config);
  }

  const leafItems = menu.filter((item) => !item.induk);
  const activePath = leafItems
    .filter(
      (item) =>
        displayPath === item.path || displayPath.startsWith(`${item.path}/`),
    )
    .sort((a, b) => b.path.length - a.path.length)[0]?.path;
  const isActive = (item: ItemMenu) => item.path === activePath;

  useLayoutEffect(() => {
    const getPillTargetTop = () => {
      const activeElement =
        navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
      const parentElement = activeElement
        ?.closest(".nav-group")
        ?.querySelector<HTMLElement>(".nav-parent");
      // Anak aktif yang grupnya tertutup (accordion membuka grup lain)
      // tidak terlihat, jadi pill menunjuk tombol grup induknya.
      const activeChildHidden =
        activeElement?.classList.contains("nav-child") &&
        parentElement?.getAttribute("aria-expanded") !== "true";
      return (
        (activeChildHidden && parentElement ? parentElement : activeElement)
          ?.offsetTop ?? -100
      );
    };

    const syncBottomIndicator = () => {
      const activeBottomItem =
        bottomRef.current?.querySelector<HTMLElement>(".bottom-item.active");
      if (activeBottomItem) {
        setBottomIndicator((previous) =>
          previous.left === activeBottomItem.offsetLeft &&
          previous.width === activeBottomItem.offsetWidth
            ? previous
            : {
                left: activeBottomItem.offsetLeft,
                width: activeBottomItem.offsetWidth,
              },
        );
      }
    };

    const finishPill = (targetTop: number) => {
      previousPill.current = targetTop;
      setPill(targetTop);
      // Lepas gaya inline sesudah React menulis posisi akhir yang sama,
      // supaya pill tidak berkedip balik ke posisi state lama.
      window.requestAnimationFrame(() => {
        if (pillAnimation.current === null && pillRef.current) {
          pillRef.current.style.removeProperty("transform");
          pillRef.current.style.removeProperty("transition");
        }
      });
    };

    const syncPill = (animate = true) => {
      syncBottomIndicator();
      const targetTop = getPillTargetTop();
      const previous = previousPill.current;
      if (previous === null || !animate || previous === targetTop) {
        if (pillAnimation.current !== null) {
          window.cancelAnimationFrame(pillAnimation.current);
          pillAnimation.current = null;
        }
        finishPill(targetTop);
        return;
      }

      // Posisi induk bisa ikut bergeser selama grup accordion membuka dan
      // menutup. Interpolasi pill dibaca ulang terhadap target hidup di
      // tiap frame, jadi pill bergerak bersamaan ke induk dan tidak
      // tertinggal di koordinat lama saat animasi grup selesai.
      if (pillAnimation.current !== null) {
        window.cancelAnimationFrame(pillAnimation.current);
      }
      const distance = Math.abs(targetTop - previous);
      const duration = Math.min(275, Math.max(240, 200 + distance * 0.35));
      setPillDuration(duration);
      const startedAt = performance.now();
      const startTop = previous;
      if (pillRef.current) pillRef.current.style.transition = "none";

      const step = (now: number) => {
        const progress = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const liveTargetTop = getPillTargetTop();
        const currentTop = startTop + (liveTargetTop - startTop) * eased;
        previousPill.current = currentTop;
        if (pillRef.current) {
          pillRef.current.style.transform = `translateY(${currentTop}px)`;
        }
        if (progress < 1) {
          pillAnimation.current = window.requestAnimationFrame(step);
        } else {
          pillAnimation.current = null;
          finishPill(liveTargetTop);
        }
      };
      pillAnimation.current = window.requestAnimationFrame(step);
    };

    syncPill();
    const observer = new ResizeObserver(() => {
      // Observer juga menembak sesaat setelah observe. Bila animasi pill
      // sedang jalan, loop frame-nya sudah membaca target hidup.
      if (pillAnimation.current === null) syncPill(false);
    });
    if (navRef.current) observer.observe(navRef.current);
    if (bottomRef.current) observer.observe(bottomRef.current);
    return () => observer.disconnect();
  }, [activePath, menu, openGroup, compact]);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem("wk_menu_terbuka");
      if (stored) {
        const parsed = JSON.parse(stored) as Record<string, boolean> | string;
        // Format lama bisa menyimpan banyak grup terbuka. Accordion hanya
        // memulihkan satu grup pertama yang terbuka.
        setOpenGroup(
          typeof parsed === "string"
            ? parsed
            : (Object.keys(parsed).find((code) => parsed[code]) ?? null),
        );
      }
    } catch {
      // Keadaan dropdown hanya kenyamanan stored, abaikan bila rusak.
    }
  }, []);

  useEffect(() => {
    const activeParentCode = leafItems.find((item) => isActive(item))?.indukKode;
    if (activeParentCode) setOpenGroup(activeParentCode);
    // isActive berubah mengikuti activePath.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath]);

  useEffect(() => {
    setCompact(window.localStorage.getItem("wk_sidebar_compact") === "1");
  }, []);

  // Mode dev Next mengompilasi rute saat pertama dibuka (700+ modul,
  // sekitar 1 detik per menu sesudah rute pertama), dan prefetch bawaan
  // mati di dev. Panaskan rute menu lain satu per satu di latar sesudah
  // halaman awal tenang, supaya klik pertama ke menu lain tidak menunggu
  // kompilasi. Berurutan dan berjeda supaya tidak berebut CPU dengan
  // halaman aktif seperti prefetch semua link sekaligus. Produksi tidak
  // perlu: semua rute sudah terkompilasi saat build.
  const leafPathsKey = leafItems.map((item) => item.path).join(",");
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    const paths = leafPathsKey.split(",").filter(Boolean);
    let index = 0;
    let timer = 0;
    const warmNext = () => {
      if (document.visibilityState !== "visible") {
        timer = window.setTimeout(warmNext, 1000);
        return;
      }
      while (index < paths.length && paths[index] === window.location.pathname) {
        index += 1;
      }
      if (index >= paths.length) return;
      router.prefetch(paths[index]);
      index += 1;
      timer = window.setTimeout(warmNext, 700);
    };
    timer = window.setTimeout(warmNext, 2000);
    return () => window.clearTimeout(timer);
    // router stabil; leafPathsKey berubah hanya bila menu berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leafPathsKey]);

  function toggleCompact() {
    setCompact((previous) => {
      window.localStorage.setItem("wk_sidebar_compact", previous ? "0" : "1");
      return !previous;
    });
  }

  useEffect(() => {
    const storedBranch = window.localStorage.getItem("wk_cabang_aktif");
    if (storedBranch) setActiveBranch(storedBranch);
    else if (employee.cabangId) setActiveBranch(String(employee.cabangId));
    else if (branches[0]) setActiveBranch(String(branches[0].idCabang));
  }, [branches, employee.cabangId]);

  // Halaman Cabang dapat mengganti Cabang Aktif tanpa memuat ulang shell.
  useEffect(() => {
    function handleBranchChange(event: Event) {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === "string" && detail) setActiveBranch(detail);
    }
    window.addEventListener("wk:ganti-cabang", handleBranchChange);
    return () => window.removeEventListener("wk:ganti-cabang", handleBranchChange);
  }, []);

  useEffect(() => {
    setSheetOpen(false);
    setSheetClosing(false);
    setPendingPath((targetTop) => (targetTop === pathname ? null : targetTop));
  }, [pathname]);

  function handleMenuClick(
    event: React.MouseEvent,
    item: ItemMenu,
    closeOnClick = false,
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
    setPendingPath(item.path);
    if (closeOnClick) {
      setSheetOpen(false);
      setSheetClosing(false);
    }
  }

  function closeSheet() {
    setSheetClosing(true);
    window.setTimeout(() => {
      setSheetOpen(false);
      setSheetClosing(false);
    }, 230);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  const displayRoles =
    employee.daftarPeran.map((role) => roleLabels[role] ?? role).join(", ") ||
    roleLabels[employee.peran] ||
    employee.peran;

  const branchPicker =
    branches.length > 0 ? (
      <div className="branch-picker">
        <Dropdown
          label="Cabang Aktif"
          value={activeBranch}
          options={branches.map((item) => ({
            value: String(item.idCabang),
            label: item.namaCabang,
          }))}
          onSelect={(value) => {
            setActiveBranch(value);
            window.localStorage.setItem("wk_cabang_aktif", value);
          }}
        />
      </div>
    ) : null;

  const profileCard = (
    <div className="staff">
      <div className="avatar" aria-hidden="true">
        {initials(employee.nama)}
      </div>
      <div className="staff-name">
        <strong>{employee.nama}</strong>
        <span>{displayRoles}</span>
      </div>
      <div className="account-menu">
        <button
          type="button"
          className="dots-button"
          aria-label="Menu akun"
          aria-haspopup="menu"
          aria-expanded={accountMenuOpen}
          onClick={() => setAccountMenuOpen((t) => !t)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setAccountMenuOpen(false);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="12" cy="19" r="1.8" />
          </svg>
        </button>
        {accountMenuOpen && (
          <>
            <button
              type="button"
              className="account-menu-backdrop"
              aria-label="Tutup menu akun"
              onClick={() => setAccountMenuOpen(false)}
            />
            <div className="account-menu-list" role="menu">
              <Link
                href="/profileCard"
                role="menuitem"
                onClick={() => setAccountMenuOpen(false)}
              >
                Profil
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAccountMenuOpen(false);
                  void handleLogout();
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

  function toggleGroup(code: string) {
    setOpenGroup((previous) => {
      // Accordion: membuka satu grup menutup grup lain yang terbuka.
      const next = previous === code ? null : code;
      try {
        window.sessionStorage.setItem(
          "wk_menu_terbuka",
          JSON.stringify(next ? { [next]: true } : {}),
        );
      } catch {
        // Abaikan, keadaan tetap hidup di state.
      }
      return next;
    });
  }

  // Pohon menu dari API: baris atas adalah leafItems tanpa induk dan menu
  // pengelompok, terurut urutan. Anak tampil menjorok di dropdownnya.
  function buildMenuTree(visibleLeafItems: ItemMenu[]) {
    const leafCodes = new Set(visibleLeafItems.map((item) => item.kode));
    return menu
      .filter(
        (item) =>
          (item.induk &&
            visibleLeafItems.some((childrenItems) => childrenItems.indukKode === item.kode)) ||
          (!item.induk && !item.indukKode && leafCodes.has(item.kode)),
      )
      .map((item) => ({
        item,
        childrenItems: item.induk
          ? visibleLeafItems.filter((childrenItems) => childrenItems.indukKode === item.kode)
          : [],
      }));
  }

  function renderMenuLink(item: ItemMenu, closeOnClick = false, childrenItems = false) {
    return (
      <Link
        key={item.kode}
        href={item.path}
        prefetch={false}
        aria-current={isActive(item) ? "page" : undefined}
        aria-label={item.label}
        title={compact && !closeOnClick ? item.label : undefined}
        className={`${isActive(item) ? "nav-item active" : "nav-item"}${childrenItems ? " nav-child" : ""}`}
        onClick={(event) => handleMenuClick(event, item, closeOnClick)}
        onMouseEnter={() => { router.prefetch(item.path); prefetchMenuData(item.path); }}
        onFocus={() => { router.prefetch(item.path); prefetchMenuData(item.path); }}
      >
        <MenuIcon name={item.ikon} />
        <span className="nav-label">{item.label}</span>
      </Link>
    );
  }

  function renderMenuList(visibleLeafItems: ItemMenu[], closeOnClick = false) {
    return buildMenuTree(visibleLeafItems).map(({ item, childrenItems }) =>
      item.induk ? (
        <div key={item.kode} className="nav-group">
          <button
            type="button"
            aria-expanded={compact && !closeOnClick ? false : openGroup === item.kode}
            aria-label={item.label}
            title={compact && !closeOnClick ? item.label : undefined}
            className={`nav-item nav-parent${childrenItems.some(isActive) ? " has-active" : ""}${childrenItems.some(isActive) && ((compact && !closeOnClick) || openGroup !== item.kode) ? " active-closed" : ""}`}
            onClick={() => {
              if (compact && !closeOnClick) {
                setCompact(false);
                window.localStorage.setItem("wk_sidebar_compact", "0");
                if (openGroup !== item.kode) toggleGroup(item.kode);
              } else {
                toggleGroup(item.kode);
              }
            }}
          >
            <MenuIcon name={item.ikon} />
            <span className="nav-label">{item.label}</span>
            <span
              className={`nav-chevron${openGroup === item.kode ? " open" : ""}`}
              aria-hidden="true"
            >
              <Icon name="chevron-down" size={16} />
            </span>
          </button>
          <div
            className={`nav-children-wrap${openGroup === item.kode ? " open" : ""}`}
          >
            <div className="nav-children-inner">
              {childrenItems.map((childItem) => renderMenuLink(childItem, closeOnClick, true))}
            </div>
          </div>
        </div>
      ) : (
        renderMenuLink(item, closeOnClick)
      ),
    );
  }

  const primaryMenuItems = leafItems.slice(0, 4);
  const remainingMenuItems = leafItems.slice(4);

  return (
    <div className={`app-shell${compact ? " compact" : ""}`}>
      {pendingPath && pendingPath !== pathname ? (
        <span className="nav-progress" aria-hidden="true" />
      ) : null}
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><img src={storeLogo || "/logo.svg"} alt="" onError={(event) => { event.currentTarget.src = "/logo.svg"; }} /></span>
          <span className="brand-name">{storeName}</span>
          <button
            type="button"
            className="hamburger-button"
            aria-label={compact ? "Perbesar sidebar" : "Perkecil sidebar"}
            aria-expanded={!compact}
            title={compact ? "Perbesar sidebar" : "Perkecil sidebar"}
            onClick={toggleCompact}
          >
            <Icon name="menu" size={20} />
          </button>
        </div>
        {branchPicker}
        <nav
          ref={navRef}
          aria-label="Menu utama"
          style={
            {
              "--pill": `${pill}px`,
              "--pill-duration": `${pillDuration}ms`,
            } as CSSProperties
          }
        >
          <span
            ref={pillRef}
            className="nav-indicator"
            aria-hidden="true"
          />
          {renderMenuList(leafItems)}
        </nav>
        {profileCard}
      </aside>

      <main className="content">
        <div className="page-content" key={pathname}>{children}</div>
      </main>

      <nav ref={bottomRef} className="bottom-nav" aria-label="Menu utama">
        <span
          className="bottom-indicator"
          aria-hidden="true"
          style={{
            transform: `translateX(${bottomIndicator.left - 8}px)`,
            width: bottomIndicator.width,
          }}
        />
        {primaryMenuItems.map((item) => (
          <Link
            key={item.kode}
            href={item.path}
            prefetch={false}
            aria-current={isActive(item) ? "page" : undefined}
            className={`${isActive(item) ? "bottom-item active" : "bottom-item"}`}
            onClick={(event) => handleMenuClick(event, item)}
            onMouseEnter={() => { router.prefetch(item.path); prefetchMenuData(item.path); }}
            onFocus={() => { router.prefetch(item.path); prefetchMenuData(item.path); }}
          >
            <MenuIcon name={item.ikon} size={21} />
            <span className="nav-label">{item.labelPendek || item.label}</span>
          </Link>
        ))}
        <button
          type="button"
          className={
            remainingMenuItems.some(isActive) ? "bottom-item active" : "bottom-item"
          }
          aria-expanded={sheetOpen}
          onClick={() => (sheetOpen ? closeSheet() : setSheetOpen(true))}
        >
          <MenuIcon name="lainnya" size={21} />
          <span className="nav-label">Lainnya</span>
        </button>
      </nav>

      {sheetOpen && (
        <div
          className={sheetClosing ? "sheet-backdrop closing" : "sheet-backdrop"}
          role="presentation"
          onClick={closeSheet}
        >
          <section
            className={sheetClosing ? "sheet-menu closing" : "sheet-menu"}
            aria-label="Menu lainnya"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="brand">
              <span className="brand-mark" aria-hidden="true"><img src={storeLogo || "/logo.svg"} alt="" onError={(event) => { event.currentTarget.src = "/logo.svg"; }} /></span>
              {storeName}
            </div>
            {branchPicker}
            <div className="sheet-list">
              {renderMenuList(remainingMenuItems, true)}
            </div>
            {profileCard}
          </section>
        </div>
      )}
    </div>
  );
}

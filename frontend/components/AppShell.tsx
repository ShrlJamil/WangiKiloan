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
  children,
}: {
  menu: ItemMenu[];
  employee: Employee;
  branches: Branch[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const navRef = useRef<HTMLElement>(null);
  const bottomRef = useRef<HTMLElement>(null);
  const previousPill = useRef<number | null>(null);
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
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [compact, setCompact] = useState(false);
  const displayPath = pendingPath ?? pathname;

  const leafItems = menu.filter((item) => !item.induk);
  const activePath = leafItems
    .filter(
      (item) =>
        displayPath === item.path || displayPath.startsWith(`${item.path}/`),
    )
    .sort((a, b) => b.path.length - a.path.length)[0]?.path;
  const isActive = (item: ItemMenu) => item.path === activePath;

  useLayoutEffect(() => {
    const syncPill = () => {
      const activeElement =
        navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
      const parentElement = activeElement?.closest(".nav-group")?.querySelector<HTMLElement>(".nav-parent");
      const targetTop =
        (compact && activeElement?.classList.contains("nav-child") && parentElement
          ? parentElement
          : activeElement
        )?.offsetTop ?? -100;
      const previous = previousPill.current;
      if (previous !== null && previous !== targetTop) {
        const distance = Math.abs(targetTop - previous);
        setPillDuration(Math.min(275, Math.max(220, 200 + distance * 0.35)));
      }
      previousPill.current = targetTop;
      setPill(targetTop);
      const activeBottomItem =
        bottomRef.current?.querySelector<HTMLElement>(".bottom-item.active");
      if (activeBottomItem) {
        setBottomIndicator((previous) =>
          previous.left === activeBottomItem.offsetLeft &&
          previous.width === activeBottomItem.offsetWidth
            ? previous
            : { left: activeBottomItem.offsetLeft, width: activeBottomItem.offsetWidth },
        );
      }
    };
    syncPill();
    const observer = new ResizeObserver(syncPill);
    if (navRef.current) observer.observe(navRef.current);
    if (bottomRef.current) observer.observe(bottomRef.current);
    return () => observer.disconnect();
  }, [activePath, menu, openGroups, compact]);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem("wk_menu_terbuka");
      if (stored) setOpenGroups(JSON.parse(stored) as Record<string, boolean>);
    } catch {
      // Keadaan dropdown hanya kenyamanan stored, abaikan bila rusak.
    }
  }, []);

  useEffect(() => {
    const activeParentCode = leafItems.find((item) => isActive(item))?.indukKode;
    if (activeParentCode) {
      setOpenGroups((previous) =>
        previous[activeParentCode]
          ? previous
          : { ...previous, [activeParentCode]: true },
      );
    }
    // isActive berubah mengikuti activePath.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath]);

  useEffect(() => {
    setCompact(window.localStorage.getItem("wk_sidebar_compact") === "1");
  }, []);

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
          label="Branch Aktif"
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
    setOpenGroups((previous) => {
      const next = { ...previous, [code]: !previous[code] };
      try {
        window.sessionStorage.setItem(
          "wk_menu_terbuka",
          JSON.stringify(next),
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
        prefetch
        aria-current={isActive(item) ? "page" : undefined}
        aria-label={item.label}
        title={compact && !closeOnClick ? item.label : undefined}
        className={`${isActive(item) ? "nav-item active" : "nav-item"}${childrenItems ? " nav-child" : ""}`}
        onClick={(event) => handleMenuClick(event, item, closeOnClick)}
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
            aria-expanded={compact && !closeOnClick ? false : Boolean(openGroups[item.kode])}
            aria-label={item.label}
            title={compact && !closeOnClick ? item.label : undefined}
            className={`nav-item nav-parent${childrenItems.some(isActive) ? " has-active" : ""}`}
            onClick={() => {
              if (compact && !closeOnClick) {
                setCompact(false);
                window.localStorage.setItem("wk_sidebar_compact", "0");
                if (!openGroups[item.kode]) toggleGroup(item.kode);
              } else {
                toggleGroup(item.kode);
              }
            }}
          >
            <MenuIcon name={item.ikon} />
            <span className="nav-label">{item.label}</span>
            <span
              className={`nav-chevron${openGroups[item.kode] ? " open" : ""}`}
              aria-hidden="true"
            >
              <Icon name="chevron-down" size={16} />
            </span>
          </button>
          <div
            className={`nav-children-wrap${openGroups[item.kode] ? " open" : ""}`}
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
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><img src="/logo.svg" alt="" /></span>
          <span className="brand-name">WangiKiloan</span>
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
            prefetch
            aria-current={isActive(item) ? "page" : undefined}
            className={`${isActive(item) ? "bottom-item active" : "bottom-item"}`}
            onClick={(event) => handleMenuClick(event, item)}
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
              <span className="brand-mark" aria-hidden="true"><img src="/logo.svg" alt="" /></span>
              WangiKiloan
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

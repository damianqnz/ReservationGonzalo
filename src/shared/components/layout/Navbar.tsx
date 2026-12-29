"use client";

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useSession, signOut } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import Link from "next/link";
import { LOCALE_COOKIE, COOKIE_MAX_AGE } from "@/i18n/config";
import {
  BookOpen,
  ChevronDown,
  HelpCircle,
  Info,
  LayoutDashboard,
  LogIn,
  LogOut,
  Settings,
  UserCircle,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LANGUAGES = [
  { code: "PT", flag: "🇵🇹", label: "Português" },
  { code: "EN", flag: "🇬🇧", label: "English" },
  { code: "ES", flag: "🇪🇸", label: "Español" },
] as const;

type LangCode = (typeof LANGUAGES)[number]["code"];

type NavKey = "navWalk" | "navRooms" | "navAvailability" | "navReviews" | "navFaq";

const NAV_ITEMS: ReadonlyArray<{
  key: NavKey;
  href: string;
  /** Value of the `data-spy` attribute of the matching home section. */
  spy?: string;
  /** Pathname on which the item is the current page. */
  path?: string;
}> = [
  { key: "navWalk", href: "/#recorrido", spy: "#recorrido" },
  { key: "navRooms", href: "/#habitaciones", spy: "#habitaciones" },
  { key: "navAvailability", href: "/#reservar", spy: "#reservar" },
  { key: "navReviews", href: "/#avaliacoes", spy: "#avaliacoes" },
  { key: "navFaq", href: "/faqs", path: "/faqs" },
];

const STAGGER_DELAYS = ["delay-[100ms]", "delay-[150ms]", "delay-[200ms]", "delay-[250ms]", "delay-[300ms]"] as const;

const DESKTOP_QUERY = "(min-width: 1024px)";

function persistLocaleCookie(code: LangCode) {
  document.cookie = `${LOCALE_COOKIE}=${code.toLowerCase()}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

// ---------------------------------------------------------------------------
// User avatar
// ---------------------------------------------------------------------------

function UserAvatar({
  image,
  name,
  role,
}: {
  image?: string | null;
  name?: string | null;
  role?: string | null;
}) {
  const t = useTranslations("Layout.Nav");
  const initial = name?.charAt(0).toUpperCase() ?? "?";
  const isOwnerOrAdmin = role === "OWNER" || role === "ADMIN";

  if (image) {
    return (
      <Image
        src={image}
        alt={name ?? t("userAvatar")}
        width={32}
        height={32}
        className="w-8 h-8 rounded-full object-cover"
      />
    );
  }

  if (!role) {
    return <UserCircle className="w-8 h-8 text-text-muted" />;
  }

  return (
    <span
      className={`w-8 h-8 rounded-full ${
        isOwnerOrAdmin ? "bg-primary text-background" : "bg-wash-strong text-text-main"
      } text-[13px] font-bold flex items-center justify-center`}
    >
      {initial}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Account items (shared by the popover and the fullscreen menu)
// ---------------------------------------------------------------------------

type AccountItem = {
  key: string;
  label: string;
  icon: ReactNode;
  href?: string;
  onSelect?: () => void;
  danger?: boolean;
  separatorBefore?: boolean;
};

function useAccount() {
  const { data: session } = useSession();
  const t = useTranslations("Layout.Nav");

  const role = session?.user?.role;
  const isOwnerOrAdmin = role === "OWNER" || role === "ADMIN";
  const isGuest = role === "GUEST";
  const isLoggedIn = !!session;
  const userName = session?.user?.name ?? "";
  const userEmail = session?.user?.email ?? "";
  const badgeLabel =
    role === "OWNER" ? t("badgeOwner") : role === "ADMIN" ? t("badgeAdmin") : null;

  const items: AccountItem[] = [];

  if (isOwnerOrAdmin) {
    items.push(
      { key: "dashboard", label: t("dashboard"), href: "/dashboard", icon: <LayoutDashboard size={18} /> },
      { key: "profile", label: t("profile"), href: "/dashboard/settings", icon: <Settings size={18} /> },
      {
        key: "signOut",
        label: t("signOut"),
        icon: <LogOut size={18} />,
        danger: true,
        separatorBefore: true,
        onSelect: () => void signOut({ callbackUrl: "/login" }),
      },
    );
  }

  if (isGuest || !isLoggedIn) {
    items.push(
      { key: "about", label: t("about"), href: "/about", icon: <Info size={18} /> },
      {
        key: "myBookings",
        label: t("myBookings"),
        href: isGuest ? `/portal?email=${encodeURIComponent(userEmail)}` : "/login?tab=guest",
        icon: <BookOpen size={18} />,
      },
    );
    if (!isLoggedIn) {
      items.push({
        key: "signIn",
        label: t("signIn"),
        href: "/login",
        icon: <LogIn size={18} />,
        separatorBefore: true,
      });
    }
    if (isGuest) {
      items.push({
        key: "signOut",
        label: t("signOut"),
        icon: <LogOut size={18} />,
        danger: true,
        separatorBefore: true,
        onSelect: () => void signOut({ callbackUrl: "/" }),
      });
    }
  }

  return { session, role, isLoggedIn, userName, userEmail, badgeLabel, items };
}

// ---------------------------------------------------------------------------
// User menu (desktop popover)
// ---------------------------------------------------------------------------

function UserMenu() {
  const t = useTranslations("Layout.Nav");
  const { session, role, isLoggedIn, userName, userEmail, badgeLabel, items } = useAccount();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const itemClass = (danger?: boolean) =>
    `w-full flex items-center gap-2 px-4 py-2.5 text-[14px] hover:bg-wash-strong transition-colors ${
      danger ? "text-red-300" : "text-text-main"
    }`;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={t("userMenu")}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full text-text-main hover:opacity-90 transition-opacity"
      >
        <UserAvatar image={session?.user?.image} name={session?.user?.name} role={role} />
        {badgeLabel && (
          <span className="hidden sm:inline text-[10px] font-medium bg-primary/80 text-background px-2 py-0.5 rounded-full">
            {badgeLabel}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-4 min-w-[200px] rounded-2xl bg-background/95 text-text-main ring-1 ring-line backdrop-blur-xl shadow-md py-1 z-50
            animate-in fade-in slide-in-from-top-1 duration-150"
        >
          {isLoggedIn && (
            <div className="px-4 py-2 text-[12px] text-text-muted font-medium truncate border-b border-line">
              {userName || userEmail}
            </div>
          )}
          {items.map((item) => (
            <div key={item.key}>
              {item.separatorBefore && <div className="border-t border-line my-1" />}
              {item.href ? (
                <Link
                  href={item.href}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={itemClass(item.danger)}
                >
                  {item.icon}
                  {item.label}
                </Link>
              ) : (
                <button
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    item.onSelect?.();
                  }}
                  className={itemClass(item.danger)}
                >
                  {item.icon}
                  {item.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Language selector (desktop popover)
// ---------------------------------------------------------------------------

function LanguageSelector({
  activeLang,
  onSelect,
}: {
  activeLang: LangCode;
  onSelect: (code: LangCode) => void;
}) {
  const t = useTranslations("Layout.Nav");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 items-center gap-1 rounded-full px-2 text-[13px] font-bold text-text-muted hover:text-text-main transition-colors"
        aria-label={t("languageSelector")}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {activeLang}
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute right-0 mt-4 w-44 rounded-2xl bg-background/95 ring-1 ring-line backdrop-blur-xl shadow-md py-1 z-50"
        >
          {LANGUAGES.map((lang) => (
            <li key={lang.code} role="option" aria-selected={activeLang === lang.code}>
              <button
                onClick={() => {
                  setOpen(false);
                  onSelect(lang.code);
                }}
                className={`w-full flex items-center gap-2 px-3 py-2 text-[14px] hover:bg-wash-strong transition-colors ${
                  activeLang === lang.code ? "font-bold text-text-main" : "text-text-muted"
                }`}
              >
                <span>{lang.flag}</span>
                <span>{lang.code}</span>
                <span className="text-text-muted font-normal">— {lang.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fullscreen mobile menu content: account links
// ---------------------------------------------------------------------------

function MobileAccount({ onNavigate }: { onNavigate: () => void }) {
  const t = useTranslations("Layout.Nav");
  const { isLoggedIn, userName, userEmail, items } = useAccount();
  const rowClass = (danger?: boolean) =>
    `flex items-center gap-3 py-2 text-base ${danger ? "text-red-300" : "text-text-muted hover:text-text-main"} transition-colors`;

  return (
    <ul className="flex flex-col">
      {isLoggedIn && (
        <li className="py-2 text-sm text-text-muted truncate">{userName || userEmail}</li>
      )}
      <li>
        <Link href="/faqs" onClick={onNavigate} className={rowClass()}>
          <HelpCircle size={18} />
          {t("help")}
        </Link>
      </li>
      {items.map((item) => (
        <li key={item.key}>
          {item.href ? (
            <Link href={item.href} onClick={onNavigate} className={rowClass(item.danger)}>
              {item.icon}
              {item.label}
            </Link>
          ) : (
            <button
              onClick={() => {
                onNavigate();
                item.onSelect?.();
              }}
              className={`${rowClass(item.danger)} w-full`}
            >
              {item.icon}
              {item.label}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Navbar
// ---------------------------------------------------------------------------

export default function Navbar() {
  const t = useTranslations("Layout.Nav");
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const isHome = pathname === "/";
  const activeLang: LangCode =
    LANGUAGES.find((lang) => lang.code === locale.toUpperCase())?.code ?? "PT";

  const [menuOpen, setMenuOpen] = useState(false);
  const [spy, setSpy] = useState<string | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const linkRefs = useRef<Array<HTMLAnchorElement | null>>([]);

  const spyActive = isHome ? spy : null;
  const activeIndex = NAV_ITEMS.findIndex(
    (item) => (item.spy && item.spy === spyActive) || (item.path && item.path === pathname),
  );

  function handleSelectLang(code: LangCode) {
    persistLocaleCookie(code);
    router.refresh();
  }

  function closeMenu() {
    setMenuOpen(false);
  }

  /** Closes the menu, then scrolls to the section when the link targets the current page. */
  function handleMenuLink(e: ReactMouseEvent<HTMLAnchorElement>, href: string) {
    closeMenu();
    const hash = href.split("#")[1];
    if (!isHome || !hash) return;
    e.preventDefault();
    requestAnimationFrame(() => {
      document.getElementById(hash)?.scrollIntoView();
    });
  }

  /** On the home, scrolls to the search block and focuses its first control; elsewhere the href navigates. */
  function handleBookClick(e: ReactMouseEvent<HTMLAnchorElement>) {
    if (!isHome) return;
    const target = document.getElementById("reservar");
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView();
    target
      .querySelector<HTMLElement>("button:not([disabled]), a[href], input:not([disabled])")
      ?.focus({ preventScroll: true });
  }

  // Scrollspy over the [data-spy] sections of the home.
  useEffect(() => {
    if (!isHome) return;
    const targets = document.querySelectorAll<HTMLElement>("[data-spy]");
    if (targets.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const value = (entry.target as HTMLElement).dataset.spy ?? null;
          if (entry.isIntersecting) setSpy(value);
          else setSpy((prev) => (prev === value ? null : prev));
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [isHome]);

  // Sliding indicator behind the active desktop link.
  useEffect(() => {
    const indicator = indicatorRef.current;
    const list = listRef.current;
    if (!indicator || !list) return;
    const place = () => {
      const link = activeIndex >= 0 ? linkRefs.current[activeIndex] : null;
      if (!link) {
        indicator.style.opacity = "0";
        return;
      }
      indicator.style.opacity = "1";
      indicator.style.width = `${link.offsetWidth}px`;
      indicator.style.translate = `${link.offsetLeft}px 0`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeIndex]);

  // Fullscreen menu: inert page, scroll lock, focus.
  useEffect(() => {
    if (!menuOpen) return;
    const main = document.getElementById("conteudo") ?? document.querySelector("main");
    const footer = document.querySelector("footer");
    const inertTargets = [main, footer].filter((el): el is HTMLElement => el instanceof HTMLElement);
    inertTargets.forEach((el) => el.setAttribute("inert", ""));
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // The panel is still visibility:hidden in this commit; focus once it is painted visible.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        menuRef.current?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
      });
    });
    const toggle = toggleRef.current;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        toggle?.focus();
      }
    };
    const media = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    media.addEventListener("change", onChange);

    return () => {
      cancelAnimationFrame(frame);
      inertTargets.forEach((el) => el.removeAttribute("inert"));
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      media.removeEventListener("change", onChange);
    };
  }, [menuOpen]);

  return (
    <>
      <a
        href="#conteudo"
        className="fixed top-4 left-4 z-[60] -translate-y-24 rounded-full bg-primary px-4 py-2 text-sm font-medium text-background transition-transform focus-visible:translate-y-0"
      >
        {t("skip")}
      </a>

      <header className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-6 lg:justify-start lg:px-8 xl:px-20">
        <div
          className="pointer-events-auto flex w-max items-center gap-4 rounded-full bg-background/95 p-2 pl-5 ring-1 ring-line backdrop-blur-xl lg:gap-5"
        >
          <Link
            href="/"
            aria-label="Casa M&O, voltar ao início"
            className="flex h-9 items-center font-display text-lg font-bold tracking-tight text-text-main"
          >
            Casa M&amp;O
          </Link>

          <nav aria-label={t("mainNav")} className="relative hidden lg:block">
            <span
              ref={indicatorRef}
              aria-hidden="true"
              className="absolute left-0 top-0 h-9 w-0 rounded-full bg-wash opacity-0 transition-[translate,width,opacity] duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]"
            />
            <ul ref={listRef} className="relative flex items-center text-sm">
              {NAV_ITEMS.map((item, i) => (
                <li key={item.key}>
                  <Link
                    ref={(el) => {
                      linkRefs.current[i] = el;
                    }}
                    href={item.href}
                    aria-current={activeIndex === i ? "true" : undefined}
                    className="flex h-9 items-center rounded-full px-3 text-text-muted transition-colors duration-700 hover:text-text-main aria-[current=true]:text-text-main"
                  >
                    {t(item.key)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/#reservar"
              onClick={handleBookClick}
              className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
              {t("navBook")}
            </Link>

            <div className="hidden items-center gap-2 lg:flex">
              <LanguageSelector activeLang={activeLang} onSelect={handleSelectLang} />
              <UserMenu />
            </div>

            <button
              ref={toggleRef}
              type="button"
              aria-controls="menu"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? t("menuClose") : t("menuOpen")}
              onClick={() => setMenuOpen((v) => !v)}
              className="relative size-9 rounded-full lg:hidden"
            >
              <span
                aria-hidden="true"
                className={`absolute left-1/2 top-1/2 h-px w-5 -translate-x-1/2 bg-text-main transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  menuOpen ? "translate-y-0 rotate-45" : "-translate-y-[3px]"
                }`}
              />
              <span
                aria-hidden="true"
                className={`absolute left-1/2 top-1/2 h-px w-5 -translate-x-1/2 bg-text-main transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  menuOpen ? "translate-y-0 -rotate-45" : "translate-y-[3px]"
                }`}
              />
            </button>
          </div>
        </div>
      </header>

      {!isHome && <div aria-hidden="true" className="h-20" />}

      <div
        id="menu"
        ref={menuRef}
        data-open={menuOpen ? "" : undefined}
        inert={!menuOpen}
        className="group/menu invisible fixed inset-0 z-40 flex flex-col justify-between overflow-y-auto bg-background/85 px-4 pb-12 pt-32 opacity-0 backdrop-blur-3xl transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] data-[open]:visible data-[open]:opacity-100 lg:hidden"
      >
        <nav aria-label={t("mainNav")}>
          <ul className="flex flex-col gap-2">
            {NAV_ITEMS.map((item, i) => (
              <li
                key={item.key}
                className={`translate-y-12 opacity-0 transition-[opacity,translate] duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-[open]/menu:translate-y-0 group-data-[open]/menu:opacity-100 ${STAGGER_DELAYS[i]}`}
              >
                <Link
                  href={item.href}
                  aria-current={activeIndex === i ? "true" : undefined}
                  onClick={(e) => handleMenuLink(e, item.href)}
                  className="block font-display text-4xl text-text-muted aria-[current=true]:text-text-main"
                >
                  {t(item.key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-10 flex flex-col gap-6">
          <Link
            href="/#reservar"
            onClick={(e) => handleMenuLink(e, "/#reservar")}
            className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 text-base font-medium text-background"
          >
            {t("navBook")}
          </Link>

          <div role="group" aria-label={t("languageSelector")} className="flex gap-2">
            {LANGUAGES.map((lang) => (
              <button
                key={lang.code}
                type="button"
                aria-pressed={activeLang === lang.code}
                onClick={() => handleSelectLang(lang.code)}
                className={`h-9 rounded-full px-4 text-sm font-bold transition-colors ${
                  activeLang === lang.code
                    ? "bg-surface text-text-main"
                    : "bg-wash-strong text-text-muted hover:text-text-main"
                }`}
              >
                {lang.code}
              </button>
            ))}
          </div>

          <MobileAccount onNavigate={closeMenu} />
        </div>
      </div>
    </>
  );
}

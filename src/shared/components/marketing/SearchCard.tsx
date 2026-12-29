"use client";

import { useEffect, useRef, useState } from "react";
import { DayPicker, type DateRange } from "react-day-picker";
import { enGB, es, pt } from "react-day-picker/locale";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays, ChevronDown, Loader2, Minus, Plus, Search, Users, X } from "lucide-react";
import "react-day-picker/style.css";
import type { SearchProperty } from "@/shared/components/marketing/SearchResultsModal";

// Lazy-import the modal to avoid SSR issues
import dynamic from "next/dynamic";
const SearchResultsModal = dynamic(
  () => import("@/shared/components/marketing/SearchResultsModal"),
  { ssr: false },
);

// ─── Helpers ──────────────────────────────────────────────────────────────────

const DAY_PICKER_LOCALES = { pt, en: enGB, es } as const;
const TWO_MONTH_QUERY = "(min-width: 700px)";
const DESKTOP_PANEL_ESTIMATE = 440;
const NAVBAR_OFFSET = 112;

function useTwoMonthCalendar(): boolean {
  const [isWide, setIsWide] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(TWO_MONTH_QUERY);
    const update = () => setIsWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return isWide;
}

function formatShortDate(d: Date, locale: string): string {
  const month = new Intl.DateTimeFormat(locale, { month: "short" })
    .format(d)
    .replace(/\.$/, "")
    .toLowerCase();
  return `${String(d.getDate()).padStart(2, "0")} ${month}`;
}

function nightsBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

const FIELD_CLASS =
  "flex w-full items-center gap-4 rounded-2xl border border-line bg-wash px-5 py-4 text-left transition-colors duration-300 hover:bg-wash-strong";

const STEPPER_CLASS =
  "flex size-10 items-center justify-center rounded-full border border-line text-text-main transition-colors hover:bg-wash disabled:cursor-not-allowed disabled:opacity-30";

// ─── Component ────────────────────────────────────────────────────────────────

export default function SearchCard() {
  const t = useTranslations("Home.search");
  const locale = useLocale() as keyof typeof DAY_PICKER_LOCALES;

  // ── Date range state ────────────────────────────────────────────────────────
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [datePickerOpenUp, setDatePickerOpenUp] = useState(false);
  const [unavailableDates, setUnavailableDates] = useState<Date[]>([]);
  const dateRef = useRef<HTMLDivElement>(null);
  const dateTriggerRef = useRef<HTMLButtonElement>(null);
  const isTwoMonthCalendar = useTwoMonthCalendar();

  // ── Guests state ────────────────────────────────────────────────────────────
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [guestsOpen, setGuestsOpen] = useState(false);
  const guestsRef = useRef<HTMLDivElement>(null);

  // ── Search state ────────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchProperty[] | null>(null);

  // ── Fetch unavailable dates on mount ────────────────────────────────────────
  useEffect(() => {
    async function loadUnavailable() {
      try {
        // Fetch the first active property to get its blocked dates
        const propRes = await fetch("/api/properties?limit=1");
        if (!propRes.ok) return;
        const propData = await propRes.json();
        const firstId = propData?.data?.properties?.[0]?.id;
        if (!firstId) return;

        const res = await fetch(`/api/availability?propertyId=${firstId}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data?.data?.unavailableDates) {
          setUnavailableDates(data.data.unavailableDates.map((iso: string) => new Date(iso)));
        }
      } catch {
        // Non-critical — silently ignore
      }
    }
    loadUnavailable();
  }, []);

  // ── Close dropdowns on outside click ────────────────────────────────────────
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dateRef.current && !dateRef.current.contains(e.target as Node)) {
        setDatePickerOpen(false);
      }
      if (guestsRef.current && !guestsRef.current.contains(e.target as Node)) {
        setGuestsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // ── Close the date picker with Escape and restore focus ─────────────────────
  useEffect(() => {
    if (!datePickerOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDatePickerOpen(false);
        dateTriggerRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [datePickerOpen]);

  function closeDatePicker(returnFocus = false) {
    setDatePickerOpen(false);
    if (returnFocus) dateTriggerRef.current?.focus();
  }

  function openDatePicker() {
    const trigger = dateTriggerRef.current;
    if (trigger && window.innerWidth >= 700) {
      let rect = trigger.getBoundingClientRect();
      let spaceBelow = window.innerHeight - rect.bottom - 16;
      let spaceAbove = rect.top - 16;

      if (spaceBelow < DESKTOP_PANEL_ESTIMATE && spaceAbove < DESKTOP_PANEL_ESTIMATE) {
        window.scrollTo({ top: window.scrollY + rect.top - NAVBAR_OFFSET, behavior: "auto" });
        rect = trigger.getBoundingClientRect();
        spaceBelow = window.innerHeight - rect.bottom - 16;
        spaceAbove = rect.top - 16;
      }

      setDatePickerOpenUp(
        spaceBelow < DESKTOP_PANEL_ESTIMATE && spaceAbove > spaceBelow,
      );
    } else {
      setDatePickerOpenUp(false);
    }

    setDatePickerOpen(true);
    setGuestsOpen(false);
  }

  // ── Derived values ───────────────────────────────────────────────────────────
  // A complete range requires both dates AND they must be different days
  const hasRange =
    !!(dateRange?.from &&
    dateRange?.to &&
    dateRange.from.getTime() !== dateRange.to.getTime())
  const nights = hasRange ? nightsBetween(dateRange!.from!, dateRange!.to!) : 0;
  const totalGuests = adults + children;

  const dateLabel = hasRange
    ? t("dateRange", {
        from: formatShortDate(dateRange!.from!, locale),
        to: formatShortDate(dateRange!.to!, locale),
        nights,
      })
    : dateRange?.from
      ? `${formatShortDate(dateRange.from, locale)} → ?`
      : t("checkInOut");

  const guestsLabel =
    children > 0
      ? t("guestsWithChildren", { adults, children })
      : t("guestsOnly", { adults });

  // ── Search ───────────────────────────────────────────────────────────────────
  async function handleSearch() {
    if (!hasRange) return;

    setLoading(true);
    try {
      const params = new URLSearchParams({
        checkIn: dateRange!.from!.toISOString(),
        checkOut: dateRange!.to!.toISOString(),
        guests: String(totalGuests),
      });
      const res = await fetch(`/api/properties/search?${params.toString()}`);
      const data = await res.json();
      setResults(data?.data?.properties ?? []);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="rounded-3xl bg-surface p-6 shadow-soft ring-1 ring-line sm:p-8">
        <div className="flex flex-col gap-4">
          {/* ── Dates ──────────────────────────────────────────────────── */}
          <div ref={dateRef} className="relative">
            <button
              ref={dateTriggerRef}
              type="button"
              onClick={() => {
                if (datePickerOpen) {
                  closeDatePicker();
                } else {
                  openDatePicker();
                }
              }}
              aria-expanded={datePickerOpen}
              className={`${FIELD_CLASS} ${dateRange?.from ? "pr-16" : ""}`}
            >
              <CalendarDays size={20} className="shrink-0 text-primary" aria-hidden="true" />
              <span className="flex min-w-0 flex-col">
                <span className="font-body text-xs font-medium uppercase tracking-[0.2em] text-text-muted">
                  {t("dates")}
                </span>
                <span
                  className={`mt-1 truncate font-body text-base ${
                    dateRange?.from ? "text-text-main" : "text-text-muted"
                  }`}
                >
                  {dateLabel}
                </span>
              </span>
            </button>
            {dateRange?.from && (
              <button
                type="button"
                onClick={() => setDateRange(undefined)}
                className="absolute right-3 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-wash hover:text-text-main"
                aria-label={t("clearDates")}
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}

            {datePickerOpen && (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => closeDatePicker()}
                  className="fixed inset-0 z-[65] bg-background/70 backdrop-blur-sm min-[700px]:hidden"
                />
                <div
                  role="dialog"
                  aria-label={t("datePickerTitle")}
                  className={`rdp-custom fixed inset-x-0 bottom-0 z-[70] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-3xl border-t border-line bg-surface p-4 pb-6 shadow-soft min-[700px]:absolute min-[700px]:inset-x-auto min-[700px]:left-1/2 min-[700px]:max-h-[calc(100dvh-6rem)] min-[700px]:w-[min(39rem,calc(100vw-2rem))] min-[700px]:-translate-x-1/2 min-[700px]:rounded-2xl min-[700px]:border min-[700px]:border-line min-[700px]:p-4 min-[700px]:pb-4 ${
                    datePickerOpenUp
                      ? "min-[700px]:bottom-full min-[700px]:top-auto min-[700px]:mb-3"
                      : "min-[700px]:bottom-auto min-[700px]:top-full min-[700px]:mt-3"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="font-display text-base text-text-main">{t("datePickerTitle")}</p>
                    <button
                      type="button"
                      onClick={() => closeDatePicker(true)}
                      aria-label={t("closeCalendar")}
                      className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line text-text-muted transition-colors hover:bg-wash hover:text-text-main"
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  </div>
                  <DayPicker
                    mode="range"
                    selected={dateRange}
                    onSelect={(range) => {
                      setDateRange(range);
                      // Only close when both dates are set AND they're different days
                      if (
                        range?.from &&
                        range?.to &&
                        range.from.getTime() !== range.to.getTime()
                      ) {
                        setDatePickerOpen(false);
                      }
                    }}
                    numberOfMonths={isTwoMonthCalendar ? 2 : 1}
                    pagedNavigation
                    locale={DAY_PICKER_LOCALES[locale] ?? pt}
                    disabled={[
                      { before: new Date() },
                      ...unavailableDates,
                    ]}
                    showOutsideDays={false}
                  />
                </div>
              </>
            )}
          </div>

          {/* ── Guests ──────────────────────────────────────────────────── */}
          <div ref={guestsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setGuestsOpen((v) => !v);
                setDatePickerOpen(false);
              }}
              aria-expanded={guestsOpen}
              className={FIELD_CLASS}
            >
              <Users size={20} className="shrink-0 text-primary" aria-hidden="true" />
              <span className="flex min-w-0 flex-col">
                <span className="font-body text-xs font-medium uppercase tracking-[0.2em] text-text-muted">
                  {t("guests")}
                </span>
                <span className="mt-1 truncate font-body text-base text-text-main">{guestsLabel}</span>
              </span>
              <ChevronDown
                size={18}
                aria-hidden="true"
                className={`ml-auto shrink-0 text-text-muted transition-transform duration-300 ${
                  guestsOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {guestsOpen && (
              <div className="absolute inset-x-0 top-full z-50 mt-3 space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-soft">
                {/* Adults */}
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-body text-base text-text-main">{t("adults")}</p>
                    <p className="font-body text-sm text-text-muted">{t("adultsAge")}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setAdults((v) => Math.max(1, v - 1))}
                      disabled={adults <= 1}
                      className={STEPPER_CLASS}
                      aria-label={t("lessAdults")}
                    >
                      <Minus size={16} aria-hidden="true" />
                    </button>
                    <span className="w-6 text-center font-body text-base text-text-main">{adults}</span>
                    <button
                      type="button"
                      onClick={() => setAdults((v) => Math.min(10, v + 1))}
                      disabled={adults >= 10}
                      className={STEPPER_CLASS}
                      aria-label={t("moreAdults")}
                    >
                      <Plus size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Children */}
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-body text-base text-text-main">{t("children")}</p>
                    <p className="font-body text-sm text-text-muted">{t("childrenAge")}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setChildren((v) => Math.max(0, v - 1))}
                      disabled={children <= 0}
                      className={STEPPER_CLASS}
                      aria-label={t("lessChildren")}
                    >
                      <Minus size={16} aria-hidden="true" />
                    </button>
                    <span className="w-6 text-center font-body text-base text-text-main">{children}</span>
                    <button
                      type="button"
                      onClick={() => setChildren((v) => Math.min(5, v + 1))}
                      disabled={children >= 5}
                      className={STEPPER_CLASS}
                      aria-label={t("moreChildren")}
                    >
                      <Plus size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ── Search button ───────────────────────────────────────────── */}
          <button
            type="button"
            onClick={handleSearch}
            disabled={!hasRange || loading}
            className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-body text-base font-medium text-background transition-opacity duration-300 hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                {t("searching")}
              </>
            ) : (
              <>
                <Search size={18} aria-hidden="true" />
                {t("search")}
              </>
            )}
          </button>
        </div>
      </div>

      {/* ── Results modal ──────────────────────────────────────────────────── */}
      {results !== null && (
        <SearchResultsModal
          properties={results}
          checkIn={dateRange?.from}
          checkOut={dateRange?.to}
          guests={totalGuests}
          nights={nights}
          onClose={() => setResults(null)}
          onChangeDates={() => {
            setResults(null);
            setDatePickerOpen(true);
          }}
        />
      )}
    </>
  );
}

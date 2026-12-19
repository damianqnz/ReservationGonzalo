"use client";

import { useEffect, useRef, useState } from "react";
import { DayPicker, type DateRange } from "react-day-picker";
import { enGB, es, pt } from "react-day-picker/locale";
import { useLocale, useTranslations } from "next-intl";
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

// ─── Component ────────────────────────────────────────────────────────────────

export default function SearchCard() {
  const t = useTranslations("Home.search");
  const locale = useLocale() as keyof typeof DAY_PICKER_LOCALES;

  // ── Date range state ────────────────────────────────────────────────────────
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [unavailableDates, setUnavailableDates] = useState<Date[]>([]);
  const dateRef = useRef<HTMLDivElement>(null);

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
      <section className="relative z-10 px-4 md:px-6 -mt-10">
        <div className="bg-surface rounded-[1rem] p-4 md:px-8 shadow-soft max-w-[860px] mx-auto">
          <div className="space-y-3">

            {/* ── Dates ──────────────────────────────────────────────────── */}
            <div ref={dateRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setDatePickerOpen((v) => !v);
                  setGuestsOpen(false);
                }}
                className={`w-full flex items-center gap-3 p-4 rounded-[0.5rem] border border-white/10 bg-surface hover:bg-surface/80 transition-colors text-left group ${
                  dateRange?.from ? "pr-12" : ""
                }`}
              >
                <span className="material-symbols-outlined text-text-muted group-hover:text-primary transition-colors">
                  calendar_month
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="text-[12px] font-semibold text-text-muted uppercase tracking-wider">
                    {t("dates")}
                  </span>
                  <span
                    className={`text-[15px] font-medium mt-0.5 truncate ${
                      dateRange?.from ? "text-text-main" : "text-text-muted"
                    }`}
                  >
                    {dateLabel}
                  </span>
                </div>
              </button>
              {dateRange?.from && (
                <button
                  type="button"
                  onClick={() => setDateRange(undefined)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted hover:text-primary transition-colors flex-shrink-0"
                  aria-label={t("clearDates")}
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              )}

              {datePickerOpen && (
                <div className="absolute left-0 right-0 mt-2 z-50 bg-surface rounded-xl border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.4)] p-3 rdp-custom">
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
                    numberOfMonths={2}
                    pagedNavigation
                    locale={DAY_PICKER_LOCALES[locale] ?? pt}
                    disabled={[
                      { before: new Date() },
                      ...unavailableDates,
                    ]}
                    showOutsideDays={false}
                  />
                </div>
              )}
            </div>

            {/* ── Guests ─────────────────────────────────────────────────── */}
            <div ref={guestsRef} className="relative">
              <button
                onClick={() => {
                  setGuestsOpen((v) => !v);
                  setDatePickerOpen(false);
                }}
                className="w-full flex items-center gap-3 p-4 rounded-[0.5rem] border border-white/10 bg-surface hover:bg-surface/80 transition-colors text-left group"
              >
                <span className="material-symbols-outlined text-text-muted group-hover:text-primary transition-colors">
                  group
                </span>
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-text-muted uppercase tracking-wider">
                    {t("guests")}
                  </span>
                  <span className="text-[15px] font-medium text-text-main mt-0.5">
                    {guestsLabel}
                  </span>
                </div>
                <span className="ml-auto material-symbols-outlined text-[18px] text-text-muted">
                  {guestsOpen ? "expand_less" : "expand_more"}
                </span>
              </button>

              {guestsOpen && (
                <div className="absolute left-0 right-0 mt-2 z-50 bg-surface rounded-xl border border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.4)] p-4 space-y-4">
                  {/* Adults */}
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[14px] font-medium text-text-main">{t("adults")}</p>
                      <p className="text-[12px] text-text-muted">{t("adultsAge")}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setAdults((v) => Math.max(1, v - 1))}
                        disabled={adults <= 1}
                        className="w-8 h-8 rounded-full border border-white/10 flex items-center justify-center text-text-main hover:bg-surface transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        aria-label={t("lessAdults")}
                      >
                        <span className="material-symbols-outlined text-[18px]">remove</span>
                      </button>
                      <span className="w-5 text-center text-[15px] font-semibold text-text-main">
                        {adults}
                      </span>
                      <button
                        onClick={() => setAdults((v) => Math.min(10, v + 1))}
                        disabled={adults >= 10}
                        className="w-8 h-8 rounded-full border border-white/10 flex items-center justify-center text-text-main hover:bg-surface transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        aria-label={t("moreAdults")}
                      >
                        <span className="material-symbols-outlined text-[18px]">add</span>
                      </button>
                    </div>
                  </div>

                  {/* Children */}
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[14px] font-medium text-text-main">{t("children")}</p>
                      <p className="text-[12px] text-text-muted">{t("childrenAge")}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setChildren((v) => Math.max(0, v - 1))}
                        disabled={children <= 0}
                        className="w-8 h-8 rounded-full border border-white/10 flex items-center justify-center text-text-main hover:bg-surface transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        aria-label={t("lessChildren")}
                      >
                        <span className="material-symbols-outlined text-[18px]">remove</span>
                      </button>
                      <span className="w-5 text-center text-[15px] font-semibold text-text-main">
                        {children}
                      </span>
                      <button
                        onClick={() => setChildren((v) => Math.min(5, v + 1))}
                        disabled={children >= 5}
                        className="w-8 h-8 rounded-full border border-white/10 flex items-center justify-center text-text-main hover:bg-surface transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        aria-label={t("moreChildren")}
                      >
                        <span className="material-symbols-outlined text-[18px]">add</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* ── Search button ───────────────────────────────────────────── */}
            <button
              onClick={handleSearch}
              disabled={!hasRange || loading}
              className="w-full h-12 bg-primary hover:bg-primary/90 text-background font-display font-semibold text-[15px] rounded-[0.5rem] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  {t("searching")}
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[20px]">search</span>
                  {t("search")}
                </>
              )}
            </button>
          </div>
        </div>
      </section>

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

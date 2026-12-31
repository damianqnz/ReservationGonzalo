"use client";

import { useState, useEffect, useRef, type ComponentType } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type { ImageCategory } from "@/generated/prisma/enums";
import PropertyMapWrapper from "@/domains/property/components/PropertyMapWrapper";
import PropertyGallery from "@/domains/property/components/PropertyGallery";
import FiscalFields from "@/domains/invoicing/components/FiscalFields";
import { buildFiscalDataSchema } from "@/domains/invoicing/validations/fiscalSchema";
import StayDayPicker from "@/domains/calendar/components/StayDayPicker";
import { isCompleteStay, isStayFree } from "@/domains/calendar/lib/stayRange";
import { enGB as rdpEn, es as rdpEs, pt as rdpPt } from "react-day-picker/locale";
import "react-day-picker/dist/style.css";
import Image from "next/image";
import { enUS as dfEn, es as dfEs, pt as dfPt } from "date-fns/locale";
import {
  Star,
  Check,
  Bath,
  DoorOpen,
  Users,
  Shirt,
  Sofa,
  Bed,
  PawPrint,
  Baby,
  X,
  CalendarX,
  ScrollText,
  Info,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  FileText,
  Key,
  Home,
  MessageSquare,
  Share2,
  Mail,
  Copy,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { format } from "date-fns";
import { formatMoney } from "@/shared/utils/money";
import type { StayQuote } from "@/domains/pricing/types";
import { sileo } from 'sileo';

// ─── Types ────────────────────────────────────────────────────────────────────

interface PropertyData {
  id: string;
  title: string;
  slug: string;
  description: string;
  type: string;
  address: string;
  city: string;
  country: string;
  maxGuests: number;
  bedrooms: number;
  bathrooms: number;
  beds: number;
  area: number | null;
  pricePerNight: number;
  cleaningFee: number;
  securityDeposit: number;
  checkInTime: string;
  checkOutTime: string;
  cancellationPolicy: string;
  minNights: number;
  maxNights: number;
  currency: string;
  airbnbUrl: string | null;
  bookingUrl: string | null;
  images: { id: string; url: string; publicId: string; alt: string | null; order: number; isCover: boolean; category: ImageCategory }[];
  reviews: {
    id: string;
    guestName: string;
    rating: number;
    comment: string | null;
    ownerReply: string | null;
    source: string;
    date: string | null;
  }[];
  owner: { id: string; name: string | null; image: string | null; createdAt: string };
  licenseNumber: string | null;
  hostDescription: string | null;
  spaceDescription: string | null;
  accessInfo: string | null;
  interactionInfo: string | null;
  additionalInfo: string | null;
  parkingInfo: string | null;
  extraServices: string | null;
  smokingAllowed: boolean;
  houseRules: string | null;
  cancellationDays: number | null;
  pricingRules: { type: string; value: number; isPercentage: boolean }[];
  avgRating: number | null;
  reviewCount: number;
  lat: number | null;
  lng: number | null;
  hasRooms: boolean;
  floors: number | null;
  hasElevator: boolean;
  towelsIncluded: boolean;
  arrivalType: string | null;
  petsAllowed: boolean;
  childrenAllowed: boolean;
  bedsConfig: string | null;
  bathroomType: string | null;
  services: string[];
  rooms: {
    id: string;
    name: string;
    description: string | null;
    type: string;
    maxGuests: number;
    bedrooms: number;
    bathrooms: number;
    beds: number;
    pricePerNight: number;
    bedsList: string | null;
    bathroomType: string | null;
    services: string[];
    images: { url: string; alt: string | null; isCover: boolean; category: ImageCategory }[];
  }[];
}

export interface StayLimit {
  kind: "min" | "max";
  nights: number;
}

interface Props {
  /** Nights no guest can book, per room id and for "property" (YYYY-MM-DD) */
  unavailableDates?: Record<string, string[]>;
  property: PropertyData;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  adults?: number;
  childCount?: number;
  nights?: number;
  quotes: Record<string, StayQuote>;
  stayLimits?: Record<string, StayLimit>;
  offerableRoomIds: string[];
  propertyOfferable: boolean;
  initialRoomId?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function formatBedsList(beds: string[]): string {
  if (beds.length === 0) return ''
  const counts = beds.reduce<Record<string, number>>((acc, bed) => {
    acc[bed] = (acc[bed] || 0) + 1
    return acc
  }, {})
  return Object.entries(counts)
    .map(([type, count]) => (count === 1 ? type : `${count}× ${type}`))
    .join(', ')
}

// ─── Constants / maps ─────────────────────────────────────────────────────────

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function AccordionItem({
  title,
  icon: Icon,
  children,
  isOpen,
  onClick,
}: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
  isOpen: boolean;
  onClick: () => void;
}) {
  return (
    <div className="border-b border-white/10">
      <button
        type="button"
        onClick={onClick}
        className="w-full flex justify-between items-center py-4 text-left group"
      >
        <div className="flex items-center gap-3">
          <Icon
            size={20}
            className={`transition-colors ${
              isOpen ? "text-primary" : "text-text-muted group-hover:text-primary"
            }`}
          />
          <span
            className={`font-medium text-[15px] transition-colors ${
              isOpen ? "text-text-main" : "text-text-muted group-hover:text-primary"
            }`}
          >
            {title}
          </span>
        </div>
        {isOpen ? (
          <ChevronUp size={20} className="text-text-muted" />
        ) : (
          <ChevronDown size={20} className="text-text-muted" />
        )}
      </button>
      <div
        className={`overflow-hidden transition-all duration-300 ease-in-out ${
          isOpen ? "max-h-[1000px] opacity-100 pb-5" : "max-h-0 opacity-0"
        }`}
      >
        <div className="text-[14px] text-text-main leading-relaxed">
          {children}
        </div>
      </div>
    </div>
  );
}

type LucideIcon = ComponentType<{ size?: number; className?: string }>;

type SupportedLocale = "pt" | "en" | "es";

const DATE_FNS_LOCALES = { pt: dfPt, en: dfEn, es: dfEs } as const;
const DAY_PICKER_LOCALES = { pt: rdpPt, en: rdpEn, es: rdpEs } as const;

const TYPE_LABEL_KEYS: Record<string, string> = {
  APARTMENT: "apartment",
  HOUSE: "house",
  VILLA: "villa",
  STUDIO: "studio",
  ROOM: "room",
  SINGLE: "single",
  DOUBLE: "double",
  TWIN: "twin",
  SUITE: "suite",
  JUNIOR_SUITE: "juniorSuite",
  FAMILY: "family",
  ENTIRE_PLACE: "entirePlace",
};

const AVATAR_COLORS = ['var(--color-primary)', '#34d399', '#fbbf24', '#a78bfa', '#f472b6', '#60a5fa'];

function formatShortDate(iso: string, locale: SupportedLocale): string {
  if (!iso) return "";
  const d = new Date(iso);
  const month = new Intl.DateTimeFormat(locale, {
    month: "long",
    timeZone: "UTC",
  }).format(d);
  return `${d.getUTCDate()} ${month}`;
}

function formatDayMonth(d: Date, locale: SupportedLocale): string {
  const month = new Intl.DateTimeFormat(locale, { month: "long" }).format(d);
  return `${d.getDate()} ${month}`;
}

/** Returns YYYY-MM-DD using local time (avoids UTC off-by-one in negative-offset zones). */
function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Parses the calendar date part of an ISO string as a local Date. */
function parseDateParamLocal(iso: string | undefined): Date | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

// ─── Country list ─────────────────────────────────────────────────────────────

const PRIORITY_COUNTRY_CODES = [
  "PT", "ES", "FR", "DE", "GB", "IT", "NL", "BE", "CH", "BR",
] as const;

const OTHER_COUNTRY_CODES = [
  "AD", "AO", "AR", "AT", "AU", "CA", "CL", "CN", "CO", "CV", "CZ", "DK",
  "EE", "FI", "GR", "HR", "HU", "IE", "IL", "IN", "IS", "JP", "KR", "LT",
  "LU", "LV", "MA", "MX", "MZ", "NO", "NZ", "PE", "PL", "RO", "RU", "SE",
  "SG", "SI", "SK", "ST", "TL", "TR", "UA", "US", "UY", "VE", "ZA",
] as const;

// ─── Guest modal schema ───────────────────────────────────────────────────────

function buildGuestSchema(t: (key: string, values?: Record<string, string | number>) => string, maxGuests: number) {
  const fiscalSchema = buildFiscalDataSchema({
    name: t("fiscal.validation.name"),
    taxNumber: t("fiscal.validation.taxNumber"),
    country: t("fiscal.validation.country"),
    tooLong: t("fiscal.validation.tooLong"),
  });

  return z
    .object({
      guestName: z.string().min(2, t("validation.nameMin")),
      guestEmail: z.string().email(t("validation.emailInvalid")),
      guestPhone: z.string().optional(),
      adults: z.number().int().min(1, t("validation.adultsMin")),
      children: z.number().int().min(0, t("validation.childrenMin")),
      guestMessage: z.string().max(500, t("validation.messageMax")).optional(),
      guestCountry: z.string().min(2, t("validation.countryRequired")),
      acceptedTerms: z.boolean().refine((v) => v === true, {
        message: t("validation.termsRequired"),
      }),
      acceptedPrivacy: z.boolean().refine((v) => v === true, {
        message: t("validation.privacyRequired"),
      }),
      acceptedMarketing: z.boolean().optional(),
      wantsNif: z.boolean(),
      fiscal: z.object({
        name: z.string(),
        taxNumber: z.string(),
        address: z.string(),
        postalCode: z.string(),
        city: z.string(),
        country: z.string(),
      }),
    })
    .refine((values) => values.adults + values.children <= maxGuests, {
      path: ["adults"],
      message: t("validation.guestCountMax", { count: maxGuests }),
    })
    .superRefine(
      (values, ctx) => {
        if (!values.wantsNif) return;
        const parsed = fiscalSchema.safeParse(values.fiscal);
        for (const issue of parsed.error?.issues ?? []) {
          ctx.addIssue({ code: "custom", path: ["fiscal", ...issue.path], message: issue.message });
        }
      },
      // Fiscal errors show together with the rest, not only once everything else is valid.
      { when: () => true },
    );
}
type GuestFormValues = z.infer<ReturnType<typeof buildGuestSchema>>;

// ─── Star rating helper ───────────────────────────────────────────────────────

function StarRating({ rating, size = 'sm' }: { rating: number; size?: 'sm' | 'md' | 'lg' }) {
  const sizeMap = {
    sm: 12, // w-3
    md: 16, // w-4
    lg: 20, // w-5
  };
  const iconSize = sizeMap[size];

  return (
    <div className="flex items-center gap-0.5">
      {Array.from({ length: 5 }).map((_, i) => {
        const isFilled = i < Math.floor(rating);
        const isHalf = !isFilled && i < rating;
        
        return (
          <Star
            key={i}
            size={iconSize}
            fill={isFilled || isHalf ? "#F59E0B" : "none"}
            stroke={isFilled || isHalf ? "#F59E0B" : "var(--color-text-muted)"}
            className={isHalf ? "opacity-70" : ""} // Approximation of half star
          />
        );
      })}
    </div>
  );
}

const SOURCE_LABELS: Record<string, string> = {
  AIRBNB: "Airbnb",
  BOOKING: "Booking.com",
};

const SOURCE_CLASSES: Record<string, string> = {
  AIRBNB: "bg-orange-500/10 text-orange-400 border-orange-500/30",
  BOOKING: "bg-blue-500/10 text-blue-400 border-blue-500/30",
  MANUAL: "bg-white/5 text-text-main border-white/10",
};


// ─── Date Range Picker Card (shared by body section + overlay panel) ─────────

interface DateRangePickerCardProps {
  localCheckIn: Date | null;
  localCheckOut: Date | null;
  localAdults: number;
  localChildren: number;
  onAdultsChange: (adults: number) => void;
  onChildrenChange: (children: number) => void;
  blocked: string[];
  onSelect: (from: Date | null, to: Date | null) => void;
  onConfirm: () => void;
  onClear: () => void;
}

function DateRangePickerCard({
  blocked,
  localCheckIn,
  localCheckOut,
  localAdults,
  localChildren,
  onAdultsChange,
  onChildrenChange,
  onSelect,
  onConfirm,
  onClear,
}: DateRangePickerCardProps) {
  const t = useTranslations("Property.datePicker");
  const locale = useLocale() as SupportedLocale;

  const localNights =
    localCheckIn && localCheckOut
      ? Math.round(
        (localCheckOut.getTime() - localCheckIn.getTime()) / 86_400_000,
      )
      : null;

  const complete = isCompleteStay({
    from: localCheckIn ? localDateStr(localCheckIn) : undefined,
    to: localCheckOut ? localDateStr(localCheckOut) : undefined,
  });

  const statusText = !localCheckIn
    ? t("selectCheckIn")
    : !localCheckOut || !complete
      ? t("selectCheckOut")
      : t("rangeStatus", {
          from: formatDayMonth(localCheckIn, locale),
          to: formatDayMonth(localCheckOut, locale),
          nights: localNights ?? 0,
        });

  return (
    <div className="space-y-4">
      <div className="flex justify-center overflow-x-auto max-[359px]:-mx-2.5">
        <StayDayPicker
          blocked={blocked}
          from={localCheckIn}
          to={localCheckOut}
          onChange={onSelect}
          locale={DAY_PICKER_LOCALES[locale]}
          unavailableLabel={t("unavailable")}
        />
      </div>
      <p
        className={`text-center text-[14px] min-h-[20px] ${complete
            ? "text-green-400 font-medium"
            : "text-text-muted"
          }`}
      >
        {statusText}
      </p>
      <div className="space-y-3 rounded-xl border border-line bg-surface px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="property-adults" className="text-[14px] font-medium text-text-main">
            {t("adults")}
          </label>
          <input
            id="property-adults"
            type="number"
            min={1}
            max={50}
            value={localAdults}
            onChange={(e) => {
              const next = parseInt(e.target.value, 10);
              onAdultsChange(!isNaN(next) && next >= 1 ? next : 1);
            }}
            className="w-20 h-10 rounded-lg border border-line bg-background px-3 text-center text-[14px] text-text-main focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="property-children" className="flex flex-col text-[14px] font-medium text-text-main">
            {t("children")}
            <span className="text-[11px] font-normal text-text-muted">{t("childrenAge")}</span>
          </label>
          <input
            id="property-children"
            type="number"
            min={0}
            max={50}
            value={localChildren}
            onChange={(e) => {
              const next = parseInt(e.target.value, 10);
              onChildrenChange(!isNaN(next) && next >= 0 ? next : 0);
            }}
            className="w-20 h-10 rounded-lg border border-line bg-background px-3 text-center text-[14px] text-text-main focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onClear}
          className="flex-1 h-11 border border-white/10 rounded-lg text-[14px] font-medium text-text-muted hover:bg-surface transition-colors"
        >
          {t("clear")}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={!complete}
          className="flex-1 h-11 bg-primary hover:bg-primary/90 text-background rounded-lg text-[14px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {t("confirm")}
        </button>
      </div>
    </div>
  );
}

// ─── Date Picker Panel (full-screen overlay from sticky bar) ──────────────────

function DatePickerPanel({
  localCheckIn,
  localCheckOut,
  localAdults,
  localChildren,
  onAdultsChange,
  onChildrenChange,
  onSelect,
  onConfirm,
  onClear,
  onClose,
  blocked,
}: {
  blocked: string[];
  localCheckIn: Date | null;
  localCheckOut: Date | null;
  localAdults: number;
  localChildren: number;
  onAdultsChange: (adults: number) => void;
  onChildrenChange: (children: number) => void;
  onSelect: (from: Date | null, to: Date | null) => void;
  onConfirm: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("Property.datePicker");
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div
        className="absolute inset-0 bg-text-main/50 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative w-full sm:max-w-lg bg-surface sm:rounded-2xl rounded-t-2xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col animate-in fade-in slide-in-from-bottom-4 duration-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <h2 className="font-display font-semibold text-[17px] text-text-main">
            {t("panelTitle")}
          </h2>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-surface transition-colors text-text-muted"
            aria-label={t("close")}
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="overflow-y-auto flex-1 px-4 py-5">
          <DateRangePickerCard
            blocked={blocked}
            localCheckIn={localCheckIn}
            localCheckOut={localCheckOut}
            localAdults={localAdults}
            localChildren={localChildren}
            onAdultsChange={onAdultsChange}
            onChildrenChange={onChildrenChange}
            onSelect={onSelect}
            onConfirm={onConfirm}
            onClear={onClear}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Guest Modal ──────────────────────────────────────────────────────────────

export function GuestModal({
  property,
  checkIn,
  checkOut,
  defaultAdults,
  defaultChildren,
  maxGuests,
  selectedRoomId,
  selectedRoomName,
  onClose,
}: {
  property: PropertyData;
  checkIn: string;
  checkOut: string;
  defaultAdults: number;
  defaultChildren: number;
  maxGuests: number;
  selectedRoomId?: string;
  selectedRoomName?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const t = useTranslations("Property.guestForm");
  const [apiError, setApiError] = useState<string | null>(null);
  const guestSchema = buildGuestSchema(t, maxGuests);

  const {
    register,
    handleSubmit,
    control,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<GuestFormValues>({
    resolver: zodResolver(guestSchema),
    defaultValues: {
      adults: defaultAdults,
      children: defaultChildren,
      guestCountry: "PT",
      acceptedTerms: false,
      acceptedPrivacy: false,
      acceptedMarketing: false,
      wantsNif: false,
      fiscal: { name: "", taxNumber: "", address: "", postalCode: "", city: "", country: "" },
    },
  });

  const wantsNif = useWatch({ control, name: "wantsNif" });

  function prefillFiscal(event: { target: { checked: boolean } }) {
    if (!event.target.checked) return;
    if (!getValues("fiscal.name").trim()) setValue("fiscal.name", getValues("guestName") ?? "");
    if (!getValues("fiscal.country")) setValue("fiscal.country", getValues("guestCountry"));
  }

  const countryOptions = (
    <>
      {PRIORITY_COUNTRY_CODES.map((code) => (
        <option key={code} value={code}>{t(`countries.${code}`)}</option>
      ))}
      <option disabled>──────────────</option>
      {OTHER_COUNTRY_CODES.map((code) => (
        <option key={code} value={code}>{t(`countries.${code}`)}</option>
      ))}
    </>
  );

  async function onSubmit(values: GuestFormValues) {
    setApiError(null);
    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          checkIn,
          checkOut,
          guestName: values.guestName,
          guestEmail: values.guestEmail,
          guestPhone: values.guestPhone || undefined,
          guestCount: values.adults + values.children,
          adults: values.adults,
          children: values.children,
          guestMessage: values.guestMessage || undefined,
          roomId: selectedRoomId,
          guestCountry: values.guestCountry,
          acceptedTerms: values.acceptedTerms,
          acceptedPrivacy: values.acceptedPrivacy,
          acceptedMarketing: values.acceptedMarketing ?? false,
          fiscal: values.wantsNif ? values.fiscal : undefined,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : t("errorFallback");
        setApiError(msg);
        return;
      }

      router.push(`/checkout?bookingId=${data.data.id}`);
    } catch {
      setApiError(t("errorConnection"));
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div
        className="absolute inset-0 bg-text-main/50 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative w-full sm:max-w-md bg-surface sm:rounded-2xl rounded-t-2xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col animate-in fade-in slide-in-from-bottom-4 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <h2 className="font-display font-semibold text-[17px] text-text-main">
            {t("title")} {selectedRoomName ? `— ${selectedRoomName}` : ""}
          </h2>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-surface transition-colors text-text-muted"
            aria-label={t("close")}
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="overflow-y-auto flex-1 px-5 py-4 space-y-4"
        >
          {/* Name */}
          <div>
            <label className="block text-[13px] font-semibold text-text-main mb-1">
              {t("fullName")} <span className="text-primary">*</span>
            </label>
            <input
              {...register("guestName")}
              placeholder={t("namePlaceholder")}
              className="w-full h-11 px-3 rounded-lg border border-white/10 bg-surface text-[14px] text-text-main placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
            />
            {errors.guestName && (
              <p className="text-[12px] text-red-400 mt-1">{errors.guestName.message}</p>
            )}
          </div>

          {/* Email */}
          <div>
            <label className="block text-[13px] font-semibold text-text-main mb-1">
              {t("email")} <span className="text-primary">*</span>
            </label>
            <input
              {...register("guestEmail")}
              type="email"
              placeholder={t("emailPlaceholder")}
              className="w-full h-11 px-3 rounded-lg border border-white/10 bg-surface text-[14px] text-text-main placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
            />
            {errors.guestEmail && (
              <p className="text-[12px] text-red-400 mt-1">{errors.guestEmail.message}</p>
            )}
          </div>

          {/* Phone */}
          <div>
            <label className="block text-[13px] font-semibold text-text-main mb-1">
              {t("phone")}
            </label>
            <input
              {...register("guestPhone")}
              type="tel"
              placeholder={t("phonePlaceholder")}
              className="w-full h-11 px-3 rounded-lg border border-white/10 bg-surface text-[14px] text-text-main placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
            />
          </div>

          {/* Guest count: adults + children (<= 12) */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-text-main mb-1">
                {t("adults")} <span className="text-primary">*</span>
              </label>
              <input
                {...register("adults", { valueAsNumber: true })}
                type="number"
                min={1}
                max={maxGuests}
                className="w-full h-11 px-3 rounded-lg border border-white/10 bg-surface text-[14px] text-text-main focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
              />
              {errors.adults && (
                <p className="text-[12px] text-red-400 mt-1">{errors.adults.message}</p>
              )}
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-text-main mb-1">
                {t("children")}
              </label>
              <input
                {...register("children", { valueAsNumber: true })}
                type="number"
                min={0}
                max={maxGuests}
                className="w-full h-11 px-3 rounded-lg border border-white/10 bg-surface text-[14px] text-text-main focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
              />
              <p className="text-[11px] text-text-muted mt-1">{t("childrenAge")}</p>
              {errors.children && (
                <p className="text-[12px] text-red-400 mt-1">{errors.children.message}</p>
              )}
            </div>
            <p className="col-span-2 text-[11px] text-text-muted">
              {t("maxGuests", { count: maxGuests })}
            </p>
          </div>

          {/* Message */}
          <div>
            <label className="block text-[13px] font-semibold text-text-main mb-1">
              {t("message")}
            </label>
            <textarea
              {...register("guestMessage")}
              rows={3}
              placeholder={t("messagePlaceholder")}
              className="w-full px-3 py-2.5 rounded-lg border border-white/10 bg-surface text-[14px] text-text-main placeholder:text-text-muted resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
            />
            {errors.guestMessage && (
              <p className="text-[12px] text-red-400 mt-1">{errors.guestMessage.message}</p>
            )}
          </div>

          {/* Country */}
          <div>
            <label className="block text-[13px] font-semibold text-text-main mb-1">
              {t("country")} <span className="text-primary">*</span>
            </label>
            <select
              {...register("guestCountry")}
              className="w-full h-11 px-3 rounded-lg border border-white/10 bg-surface text-[14px] text-text-main focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition"
            >
              <option value="" disabled>{t("countryPlaceholder")}</option>
              {countryOptions}
            </select>
            {errors.guestCountry && (
              <p className="text-[12px] text-red-400 mt-1">{errors.guestCountry.message}</p>
            )}
          </div>

          <FiscalFields
            enabled={wantsNif}
            toggle={register("wantsNif", { onChange: prefillFiscal })}
            field={(name) => register(`fiscal.${name}`)}
            errors={errors.fiscal}
            countryOptions={countryOptions}
          />

          {/* RGPD checkboxes */}
          <div className="space-y-3 pt-1">
            <div className="flex items-start gap-3">
              <input
                {...register("acceptedTerms")}
                id="acceptedTerms"
                type="checkbox"
                className="mt-0.5 w-4 h-4 shrink-0 rounded border-white/10 text-primary focus:ring-primary/30 cursor-pointer"
              />
              <label htmlFor="acceptedTerms" className="text-[13px] text-text-main leading-snug cursor-pointer">
                {t("acceptTermsPrefix")}{" "}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline hover:text-primary/80"
                >
                  {t("acceptTermsLink")}
                </a>{" "}
                <span className="text-primary">*</span>
              </label>
            </div>
            {errors.acceptedTerms && (
              <p className="text-[12px] text-red-400 -mt-1 ml-7">{errors.acceptedTerms.message}</p>
            )}

            <div className="flex items-start gap-3">
              <input
                {...register("acceptedPrivacy")}
                id="acceptedPrivacy"
                type="checkbox"
                className="mt-0.5 w-4 h-4 shrink-0 rounded border-white/10 text-primary focus:ring-primary/30 cursor-pointer"
              />
              <label htmlFor="acceptedPrivacy" className="text-[13px] text-text-main leading-snug cursor-pointer">
                {t("acceptPrivacyPrefix")}{" "}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline hover:text-primary/80"
                >
                  {t("acceptPrivacyLink")}
                </a>{" "}
                <span className="text-primary">*</span>
              </label>
            </div>
            {errors.acceptedPrivacy && (
              <p className="text-[12px] text-red-400 -mt-1 ml-7">{errors.acceptedPrivacy.message}</p>
            )}

            <div className="flex items-start gap-3">
              <input
                {...register("acceptedMarketing")}
                id="acceptedMarketing"
                type="checkbox"
                className="mt-0.5 w-4 h-4 shrink-0 rounded border-white/10 text-primary focus:ring-primary/30 cursor-pointer"
              />
              <label htmlFor="acceptedMarketing" className="text-[13px] text-text-muted leading-snug cursor-pointer">
                {t("acceptMarketing")}
              </label>
            </div>
          </div>

          {apiError && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2.5 text-[13px] text-red-400">
              {apiError}
            </div>
          )}
        </form>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-white/10 flex gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 border border-white/10 rounded-lg text-[14px] font-medium text-text-muted hover:bg-surface transition-colors"
          >
            {t("cancel")}
          </button>
          <button
            onClick={handleSubmit(onSubmit)}
            disabled={isSubmitting}
            className="flex-1 h-11 bg-primary hover:bg-primary/90 text-background rounded-lg text-[14px] font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                {t("submitting")}
              </>
            ) : (
              t("submit")
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Share Modal ─────────────────────────────────────────────────────────────
function ShareModal({
  isOpen,
  onClose,
  propertyTitle,
  propertyUrl,
}: {
  isOpen: boolean;
  onClose: () => void;
  propertyTitle: string;
  propertyUrl: string;
}) {
  const t = useTranslations("Property.shareModal");
  const [copied, setCopied] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(propertyUrl);
    setCopied(true);
    sileo.success({ title: t('copiedToast') });
    setTimeout(() => setCopied(false), 2000);
  };

  const shareOptions = [
    {
      name: "WhatsApp",
      icon: (
        <div className="w-10 h-10 flex items-center justify-center">
          <svg viewBox="0 0 24 24" fill="#25D366" xmlns="http://www.w3.org/2000/svg" className="w-8 h-8">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
          </svg>
        </div>
      ),
      url: `https://wa.me/?text=${encodeURIComponent(`🏠 ${propertyTitle}\n${propertyUrl}`)}`
    },
    {
      name: "Facebook",
      icon: (
        <div className="w-10 h-10 flex items-center justify-center">
          <svg viewBox="0 0 24 24" fill="#1877F2" xmlns="http://www.w3.org/2000/svg" className="w-8 h-8">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
          </svg>
        </div>
      ),
      url: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(propertyUrl)}`
    },
    {
      name: "Telegram",
      icon: (
        <div className="w-10 h-10 flex items-center justify-center">
          <svg viewBox="0 0 24 24" fill="#0088CC" xmlns="http://www.w3.org/2000/svg" className="w-8 h-8">
            <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
          </svg>
        </div>
      ),
      url: `https://t.me/share/url?url=${encodeURIComponent(propertyUrl)}&text=${encodeURIComponent(propertyTitle)}`
    },
    {
      name: "X",
      icon: (
        <div className="w-10 h-10 flex items-center justify-center">
          <svg viewBox="0 0 24 24" fill="#000000" xmlns="http://www.w3.org/2000/svg" className="w-8 h-8">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.746l7.73-8.835L1.254 2.25H8.08l4.253 5.622 5.911-5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
          </svg>
        </div>
      ),
      url: `https://twitter.com/intent/tweet?text=${encodeURIComponent(propertyTitle)}&url=${encodeURIComponent(propertyUrl)}`
    },
    {
      name: "Email",
      icon: (
        <div className="w-10 h-10 flex items-center justify-center bg-white/5 rounded-full">
          <Mail className="w-5 h-5 text-text-main" />
        </div>
      ),
      url: `mailto:?subject=${encodeURIComponent(`🏠 ${propertyTitle}`)}&body=${encodeURIComponent(t('emailBody', { url: propertyUrl }))}`
    }
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        ref={modalRef}
        className="bg-surface w-full max-w-[400px] rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
      >
        <div className="p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-text-main">{t("title")}</h2>
              <p className="text-sm text-text-muted truncate max-w-[280px]">{propertyTitle}</p>
            </div>
            <button 
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/5 transition-colors"
            >
              <X size={20} className="text-text-muted" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-4">
            {shareOptions.map((option) => (
              <a 
                key={option.name}
                href={option.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2 p-3 rounded-2xl hover:bg-white/5 transition-all group"
              >
                <div className="group-hover:scale-110 transition-transform">
                  {option.icon}
                </div>
                <span className="text-xs font-medium text-text-main">{option.name}</span>
              </a>
            ))}
          </div>

          <div className="space-y-3 pt-4 border-t border-white/10">
            <p className="text-sm font-semibold text-text-main">{t("copyLabel")}</p>
            <div className="flex gap-2">
              <div className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 flex items-center min-w-0">
                <span className="text-sm text-text-muted truncate">{propertyUrl}</span>
              </div>
              <button 
                onClick={handleCopy}
                className="shrink-0 bg-primary text-background px-4 py-2 rounded-xl text-sm font-bold hover:bg-primary/90 transition-all flex items-center gap-2"
              >
                {copied ? <CheckCircle2 size={16} /> : <Copy size={16} />}
                {copied ? t('copied') : t('copy')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function PropertyDetailsClient({
  property,
  checkIn,
  checkOut,
  guests,
  adults,
  childCount,
  nights,
  quotes,
  stayLimits = {},
  offerableRoomIds,
  propertyOfferable,
  initialRoomId,
  unavailableDates,
}: Props) {
  const t = useTranslations("Property");
  const locale = useLocale() as SupportedLocale;
  const dateFnsLocale = DATE_FNS_LOCALES[locale];
  const typeLabel = (type: string) => {
    const key = TYPE_LABEL_KEYS[type];
    return key ? t(`type.${key}`) : type;
  };
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(initialRoomId ?? null);

  const propertyUrl = typeof window !== 'undefined'
    ? window.location.href
    : `${process.env.NEXT_PUBLIC_SITE_URL}/property/${property.slug}`;

  // ── Date picker state ────────────────────────────────────────────────────────
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [localCheckIn, setLocalCheckIn] = useState<Date | null>(null);
  const [localCheckOut, setLocalCheckOut] = useState<Date | null>(null);
  const defaultAdults = adults ?? guests ?? 1;
  const defaultChildren = childCount ?? 0;
  const [localAdults, setLocalAdults] = useState(defaultAdults);
  const [localChildren, setLocalChildren] = useState(defaultChildren);
  const [showAllServices, setShowAllServices] = useState(false);
  const [hostDescExpanded, setHostDescExpanded] = useState(false);
  const [reviewsExpanded, setReviewsExpanded] = useState(false);
  const [openFaq, setOpenFaq] = useState<string | null>(null);

  // Close date picker panel on Escape key
  useEffect(() => {
    if (!showDatePicker) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setShowDatePicker(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showDatePicker]);

  function handleRangeSelect(from: Date | null, to: Date | null) {
    setLocalCheckIn(from);
    setLocalCheckOut(to);
  }

  function handleClearDates() {
    setLocalCheckIn(null);
    setLocalCheckOut(null);
  }

  function openDatePicker() {
    setLocalAdults(adults ?? guests ?? 1);
    setLocalChildren(childCount ?? 0);
    const hasValidDates = !!(checkIn && checkOut && nights) &&
      isStayFree(new Set(blockedNights), { from: checkIn.slice(0, 10), to: checkOut.slice(0, 10) });
    setLocalCheckIn(hasValidDates ? parseDateParamLocal(checkIn) : null);
    setLocalCheckOut(hasValidDates ? parseDateParamLocal(checkOut) : null);
    setShowDatePicker(true);
  }

  function handleConfirmDates() {
    if (!localCheckIn || !localCheckOut) return;
    const ci = localDateStr(localCheckIn);
    const co = localDateStr(localCheckOut);
    const nextAdults = Math.max(1, localAdults);
    const nextChildren = Math.max(0, localChildren);
    router.push(
      `/property/${property.slug}?checkIn=${ci}&checkOut=${co}&adults=${nextAdults}&children=${nextChildren}`,
    );
    setShowDatePicker(false);
  }

  const hasDates = !!(checkIn && checkOut && nights);
  const offerableSet = new Set(offerableRoomIds);
  const displayedRooms = property.rooms.filter((room) => offerableSet.has(room.id));
  const hasOfferableUnit = property.hasRooms ? displayedRooms.length > 0 : propertyOfferable;
  const money = (amount: number) => formatMoney(amount, property.currency, locale);
  const formatPrice = (price: number) =>
    price > 0 ? money(price) : t("priceOnRequest");
  const tLinks = useTranslations("Guest.reviews.links");
  const listingLinks = [
    { key: "airbnb", href: property.airbnbUrl?.trim() },
    { key: "booking", href: property.bookingUrl?.trim() },
  ].filter((link): link is { key: string; href: string } => Boolean(link.href));

  // Derived selected room data
  const selectedRoom = displayedRooms.find((r) => r.id === selectedRoomId);
  const quoteKey = property.hasRooms ? selectedRoom?.id : "property";
  const quote = hasDates && quoteKey ? quotes[quoteKey] : undefined;
  const blockedNights = unavailableDates?.[quoteKey ?? "property"] ?? [];
  const nightlyPrice = (room: PropertyData["rooms"][number]) =>
    (hasDates ? quotes[room.id]?.pricePerNight : undefined) ?? room.pricePerNight;
  // With dates but no room chosen yet, only the cheapest offered room is a real price.
  const fromPrice =
    hasDates && !selectedRoom && property.hasRooms && displayedRooms.length > 0
      ? Math.min(...displayedRooms.map(nightlyPrice))
      : undefined;
  const currentPricePerNight =
    quote?.pricePerNight ??
    (selectedRoom ? nightlyPrice(selectedRoom) : (fromPrice ?? property.pricePerNight));

  // With no room chosen, a limit is the answer only when every offered room refuses the stay.
  const roomLimits = displayedRooms.flatMap((room) => stayLimits[room.id] ?? []);
  const stayLimit =
    stayLimits.property ??
    (selectedRoom
      ? stayLimits[selectedRoom.id]
      : roomLimits.length === displayedRooms.length
        ? roomLimits.sort((a, b) => a.nights - b.nights)[0]
        : undefined);
  const stayLimitText = stayLimit && t(`stayLimit.${stayLimit.kind}`, { count: stayLimit.nights });

  const handleBookNow = () => {
    if (!hasOfferableUnit) {
      openDatePicker();
      return;
    }
    if (property.hasRooms && !selectedRoom) {
      const el = document.getElementById("room-selector");
      if (el) el.scrollIntoView({ behavior: "smooth" });
      return;
    }
    setModalOpen(true);
  };

  return (
    <div className="bg-background text-text-main antialiased pb-24">
      {/* ── App Bar ─────────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 bg-surface/80 backdrop-blur-md border-b border-white/10">
        <div className="container-main py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/" aria-label={t("back")} className="p-2 -ml-2">
            <span className="material-symbols-outlined text-text-main">arrow_back</span>
          </Link>
          <h1 className="text-[16px] font-display font-semibold text-text-main line-clamp-1">
            {property.title}
          </h1>
        </div>
        <div className="flex gap-1">
          <button onClick={() => setShareModalOpen(true)} aria-label={t("share")} className="p-2">
            <span className="material-symbols-outlined text-text-main">share</span>
          </button>
          {/* TODO: Implement save/wishlist feature
          <button aria-label="Guardar" className="p-2">
            <span className="material-symbols-outlined text-text-main">favorite_border</span>
          </button>
          */}
        </div>
        </div>
      </header>

      <main>
        {/* ── Gallery ─────────────────────────────────────────────────────── */}
        <PropertyGallery
          images={property.images}
          propertyTitle={property.title}
        />

        {/* ── Breadcrumb ──────────────────────────────────────────────────── */}
        <div className="container-main pt-4 pb-1 flex items-center gap-1.5 text-[12px] text-text-muted flex-wrap">
          <Link href="/" className="hover:text-primary transition-colors">GonzaloReservation</Link>
          {property.owner.name && (
            <>
              <span className="material-symbols-outlined text-[12px]">chevron_right</span>
              <button
                onClick={() => {
                  document.getElementById("host-section")?.scrollIntoView({ behavior: "smooth" });
                }}
                className="hover:text-primary transition-colors"
              >
                {t("hostLabel", { name: property.owner.name })}
              </button>
            </>
          )}
        </div>

        {/* ── Price Banner ────────────────────────────────────────────────── */}
        {property.pricingRules.length > 0 && (() => {
          const longStay = property.pricingRules.find((r) => r.type === "LONG_STAY_DISCOUNT");
          const weekendMarkup = property.pricingRules.find((r) => r.type === "WEEKEND_MARKUP");
          if (!longStay && !weekendMarkup) return null;
          return (
            <div className="container-main py-3">
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 flex flex-wrap gap-3 items-center">
                <span className="material-symbols-outlined text-amber-400 text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>local_offer</span>
                <div className="flex flex-wrap gap-4 text-[13px]">
                  {longStay && (
                    <span className="text-amber-300 font-medium">
                      {longStay.isPercentage
                        ? t("price.longStayPercent", { value: longStay.value })
                        : t("price.longStayFixed", { value: money(longStay.value) })}{" "}
                      {t("price.longStaySuffix")}
                    </span>
                  )}
                  {weekendMarkup && (
                    <span className="text-amber-300 font-medium">
                      {t("price.weekendSpecial")}
                      {weekendMarkup.isPercentage ? ` (+${weekendMarkup.value}%)` : ` (+${money(weekendMarkup.value)})`}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* ── Rating Row ──────────────────────────────────────────────────── */}
        {property.avgRating !== null && (
          <div className="container-main pb-2">
            <button
              onClick={() => {
                document.getElementById("reviews-section")?.scrollIntoView({ behavior: "smooth" });
              }}
              className="inline-flex items-center gap-2 bg-green-500/10 hover:bg-green-500/15 transition-colors px-4 py-2 rounded-full"
            >
              <StarRating rating={property.avgRating} size="sm" />
              <span className="text-[14px] font-bold">{property.avgRating}</span>
              <span className="text-[13px] text-text-muted">·</span>
              <span className="text-[13px] text-text-muted underline underline-offset-2">
                {t("reviews.count", { count: property.reviewCount })}
              </span>
            </button>
          </div>
        )}

        {/* ── Title + Specs ───────────────────────────────────────────────── */}
        <div className="container-main pt-4 pb-2 space-y-2">
          <h1 className="text-2xl md:text-3xl font-bold text-text-main leading-tight">
            {property.title}
          </h1>
          {(() => {
            const parts: string[] = []
            if (property.area) parts.push(`${property.area} m²`)
            parts.push(t("specs.bedrooms", { count: property.bedrooms }))
            if (property.floors) parts.push(t("specs.floors", { count: property.floors }))
            if (property.hasElevator) parts.push(t("specs.elevator"))
            else if (property.floors && property.floors > 1) parts.push(t("specs.stairs"))
            return (
              <p className="text-sm text-text-muted">{parts.join(" · ")}</p>
            )
          })()}
        </div>

        {/* ── Quick Info Cards ────────────────────────────────────────────── */}
        {(() => {
          const sofaService = property.services.find(
            (s) => s.toLowerCase().includes("sofá") || s.toLowerCase().includes("sofa")
          )

          // Beds cards
          const bedCards: { label: string; value: string }[] = []
          if (property.hasRooms && property.rooms.length > 0) {
            for (const room of property.rooms) {
              const beds = parseJsonArray(room.bedsList)
              if (beds.length > 0) {
                bedCards.push({ label: room.name, value: formatBedsList(beds) })
              }
            }
          } else {
            const beds = parseJsonArray(property.bedsConfig)
            if (beds.length > 0) {
              bedCards.push({ label: t("quickInfo.beds"), value: formatBedsList(beds) })
            }
          }

          // Bathroom cards
          const bathroomCards: { label: string; value: string }[] = []
          const bathroomTypeLabel = (type: string) =>
            type === "private"
              ? t("quickInfo.private")
              : type === "shared"
                ? t("quickInfo.shared")
                : type
          if (property.hasRooms && property.rooms.length > 0) {
            property.rooms.forEach((room, i) => {
              if (room.bathroomType) {
                const label = bathroomTypeLabel(room.bathroomType)
                bathroomCards.push({
                  label: bathroomCards.length > 0
                    ? t("quickInfo.bathroomNumbered", { number: i + 1 })
                    : t("quickInfo.bathroom"),
                  value: `${capitalize(label)} (${room.name})`,
                })
              }
            })
          } else if (property.bathroomType) {
            const label = bathroomTypeLabel(property.bathroomType)
            bathroomCards.push({
              label: t("quickInfo.bathroom"),
              value: `${capitalize(label)}`,
            })
          }

          const cards = [
            // 1. Arrival type
            ...(property.arrivalType ? [{
              icon: <DoorOpen size={20} className="text-primary shrink-0" />,
              label: t("quickInfo.arrival"),
              value: property.arrivalType === "autonomous"
                ? t("quickInfo.arrivalAutonomous")
                : property.arrivalType === "guided"
                ? t("quickInfo.arrivalGuided")
                : property.arrivalType,
            }] : []),
            // 2. Max guests (always)
            {
              icon: <Users size={20} className="text-primary shrink-0" />,
              label: t("quickInfo.guests"),
              value: t("quickInfo.maxGuests", { count: property.maxGuests }),
            },
            // 3. Towels (always)
            {
              icon: <Shirt size={20} className="text-primary shrink-0" />,
              label: t("quickInfo.linens"),
              value: property.towelsIncluded ? t("quickInfo.linensIncluded") : t("quickInfo.linensNotIncluded"),
            },
            // 4. Sofa (only if found in services)
            ...(sofaService ? [{
              icon: <Sofa size={20} className="text-primary shrink-0" />,
              label: t("quickInfo.livingRoom"),
              value: sofaService,
            }] : []),
            // 5. Beds (per room or property)
            ...bedCards.map(({ label, value }) => ({
              icon: <Bed size={20} className="text-primary shrink-0" />,
              label,
              value,
            })),
            // 6. Bathrooms
            ...bathroomCards.map(({ label, value }) => ({
              icon: <Bath size={20} className="text-primary shrink-0" />,
              label,
              value,
            })),
            // 7. Pets (always)
            {
              icon: <PawPrint size={20} className="text-primary shrink-0" />,
              label: t("quickInfo.pets"),
              value: property.petsAllowed ? t("quickInfo.petsAllowed") : t("quickInfo.petsNotAllowed"),
            },
            // 8. Children (always)
            {
              icon: <Baby size={20} className="text-primary shrink-0" />,
              label: t("quickInfo.children"),
              value: property.childrenAllowed ? t("quickInfo.childrenWelcome") : t("quickInfo.childrenNotRecommended"),
            },
          ]

          return (
            <section className="container-main py-4">
              <h2 className="text-lg font-semibold mb-4">{t("quickInfo.title")}</h2>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {cards.map((card, i) => (
                  <div
                    key={i}
                    className="bg-white/5 border border-white/10 rounded-xl p-4 flex gap-3 items-start"
                  >
                    {card.icon}
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted leading-tight mb-0.5">
                        {card.label}
                      </p>
                      <p className="text-[13px] text-text-main leading-snug">{card.value}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )
        })()}

        <hr className="mx-4 border-white/10" />

        {/* ── Property Info ────────────────────────────────────────────────── */}
        <section className="container-main py-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-[12px] font-semibold uppercase tracking-wider text-text-muted">
                {typeLabel(property.type)}
              </p>
              <h2 className="text-[22px] font-display font-bold leading-tight">
                {property.title}
              </h2>
              <div className="flex items-center gap-1.5 text-[14px] text-text-muted">
                <span className="material-symbols-outlined text-[16px]">location_on</span>
                <span>
                  {property.city}, {property.country}
                </span>
              </div>
            </div>
              {property.avgRating !== null && (
                <div className="flex items-center gap-1 bg-green-500/10 px-3 py-1.5 rounded-full shrink-0">
                  <StarRating rating={property.avgRating} size="sm" />
                  <span className="text-[14px] font-bold">{property.avgRating}</span>
                  {property.reviewCount > 0 && (
                    <span className="text-[12px] text-text-muted">({property.reviewCount})</span>
                  )}
                </div>
              )}
          </div>

          {/* Capacity tags */}
          <div className="flex flex-wrap gap-2">
            {[
              t("tags.guests", { count: property.maxGuests }),
              t("tags.bedrooms", { count: property.bedrooms }),
              t("tags.beds", { count: property.beds }),
              t("tags.bathrooms", { count: property.bathrooms }),
              ...(property.area ? [`${property.area} m²`] : []),
            ].map((tag) => (
              <span
                key={tag}
                className="bg-surface text-[13px] font-medium px-3 py-1.5 rounded-full text-text-muted"
              >
                {tag}
              </span>
            ))}
          </div>
        </section>

        <hr className="mx-4 border-white/10" />

        {/* ── Host ────────────────────────────────────────────────────────── */}
        <section id="host-section" className="container-main py-8 space-y-6">
          <h2 className="text-[20px] font-display font-bold text-text-main">{t("host.title")}</h2>
          
          <div className="flex flex-col md:flex-row gap-8 items-start">
            {/* Owner Info Card */}
            <div className="flex items-start gap-4 min-w-0">
              {(property.owner.image || property.owner.name) && (
                <div className="relative w-16 h-16 shrink-0 rounded-full overflow-hidden bg-primary flex items-center justify-center">
                  {property.owner.image ? (
                    <Image
                      src={property.owner.image}
                      alt={property.owner.name || t("host.avatarAlt")}
                      fill
                      className="object-cover"
                    />
                  ) : (
                    <span className="text-background font-bold text-xl uppercase">
                      {getInitials(property.owner.name ?? "")}
                    </span>
                  )}
                </div>
              )}
              <div className="space-y-1 min-w-0">
                {property.owner.name && (
                  <p className="text-[17px] font-bold text-text-main truncate">
                    {property.owner.name}
                  </p>
                )}
                <div className="space-y-0.5">
                  <p className="text-[13px] text-text-muted">
                    {t("host.since", { year: new Date(property.owner.createdAt).getFullYear() })}
                  </p>
                  {property.licenseNumber && (
                    <p className="text-[13px] text-text-muted">
                      {t("host.license", { number: property.licenseNumber })}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Description & Button */}
            <div className="flex-1 space-y-4">
              {property.hostDescription && (
                <div className="space-y-2">
                  <div className={`text-[14px] text-text-main leading-relaxed ${!hostDescExpanded ? "line-clamp-3" : ""}`}>
                    {property.hostDescription}
                  </div>
                  {property.hostDescription.length > 150 && (
                    <button 
                      onClick={() => setHostDescExpanded(!hostDescExpanded)}
                      className="text-[13px] font-bold text-primary hover:underline"
                    >
                      {hostDescExpanded ? t("viewLess") : t("viewMore")}
                    </button>
                  )}
                </div>
              )}

              <button 
                onClick={() => window.Tawk_API?.toggle?.()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border-2 border-primary text-primary font-bold hover:bg-primary/5 transition-all text-sm"
              >
                💬 {t("host.sendMessage")}
              </button>
            </div>
          </div>
        </section>

        <hr className="mx-4 border-white/10" />

        {/* ── Description ─────────────────────────────────────────────────── */}
        <section className="container-main py-6 space-y-3">
          <h3 className="text-[18px] font-display font-bold">{t("aboutTitle")}</h3>
          <p className="text-[14px] text-text-muted leading-relaxed whitespace-pre-line">
            {property.description}
          </p>
        </section>

        <hr className="mx-4 border-white/10" />

        {/* ── Services & Amenities ────────────────────────────────────────── */}
        {property.services.length > 0 && (
          <>
            <section id="amenities-section" className="container-main py-8 space-y-6">
              <h3 className="text-[18px] font-display font-bold text-text-main">
                {t("services.title")}
              </h3>
              <ul className="grid grid-cols-2 lg:grid-cols-3 gap-y-4 gap-x-8">
                {(showAllServices ? property.services : property.services.slice(0, 12)).map((service) => (
                  <li key={service} className="flex items-center gap-3">
                    <Check size={20} className="text-primary shrink-0" />
                    <span className="text-[15px] text-text-main">{service}</span>
                  </li>
                ))}
              </ul>
              {property.services.length > 12 && (
                <button
                  onClick={() => setShowAllServices(!showAllServices)}
                  className="mt-6 flex items-center gap-2 px-6 py-3 border border-line rounded-xl text-[14px] font-bold text-text-main hover:bg-surface transition-all"
                >
                  {showAllServices ? (
                    <>
                      {t("viewLess")}
                      <span className="material-symbols-outlined text-[20px]">keyboard_arrow_up</span>
                    </>
                  ) : (
                    <>
                      {t("services.showAll", { count: property.services.length })}
                      <span className="material-symbols-outlined text-[20px]">keyboard_arrow_down</span>
                    </>
                  )}
                </button>
              )}
            </section>
            <hr className="mx-4 border-white/10" />
          </>
        )}

        {/* ── Reviews Redesign ────────────────────────────────────────────── */}
        <section id="reviews-section" className="container-main py-10 space-y-8">
          {property.reviews.length > 0 ? (
            <>
              {/* Header Grid */}
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-8 pb-4 border-b border-white/10">
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <span className="text-4xl font-bold text-text-main">
                      {property.avgRating?.toFixed(1)}
                    </span>
                    <div className="space-y-0.5">
                      <StarRating rating={property.avgRating ?? 0} size="md" />
                      <p className="text-[14px] font-medium text-text-muted">
                        {t("reviews.count", { count: property.reviewCount })}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Reviews List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {(reviewsExpanded ? property.reviews : property.reviews.slice(0, 6)).map((r, idx) => (
                  <div key={r.id} className="space-y-4 p-6 bg-white/5 rounded-2xl border border-white/10 hover:bg-white/5 transition-colors">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div 
                          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-background font-bold text-sm"
                          style={{ backgroundColor: AVATAR_COLORS[idx % AVATAR_COLORS.length] }}
                        >
                          {getInitials(r.guestName)}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[14px] text-text-main truncate flex items-center gap-2">
                            {r.guestName}
                            {r.source !== "WEBSITE" && (
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${SOURCE_CLASSES[r.source] ?? ""}`}>
                                {r.source === "MANUAL"
                                  ? t("source.manual")
                                  : (SOURCE_LABELS[r.source] ?? r.source)}
                              </span>
                            )}
                          </p>
                          {r.date && (
                            <p className="text-[12px] text-text-muted">
                              {format(new Date(r.date), 'MMMM yyyy', { locale: dateFnsLocale })}
                            </p>
                          )}
                        </div>
                      </div>
                      <StarRating rating={r.rating} size="sm" />
                    </div>

                    {r.comment?.trim() && (
                      <div className="space-y-2">
                        <p className="text-[14px] text-text-main leading-relaxed line-clamp-3 whitespace-pre-line">
                          &quot;{r.comment}&quot;
                        </p>
                      </div>
                    )}

                    {r.ownerReply && (
                      <div className="mt-4 pl-4 border-l-2 border-primary space-y-2 bg-white/5 p-3 rounded-r-xl">
                        <div className="flex items-center gap-2 text-primary">
                          <MessageSquare size={14} />
                          <span className="text-[12px] font-bold uppercase tracking-wider">{t("reviews.ownerReply")}</span>
                        </div>
                        <p className="text-[13px] text-text-main italic">
                          &quot;{r.ownerReply}&quot;
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {property.reviews.length > 6 && (
                <button
                  onClick={() => setReviewsExpanded(!reviewsExpanded)}
                  className="w-full flex items-center justify-center gap-2 px-6 py-4 border-2 border-primary rounded-xl text-[15px] font-bold text-primary hover:bg-primary/5 transition-all"
                >
                  {reviewsExpanded ? (
                    <>{t("viewLess")} ▲</>
                  ) : (
                    <>{t("reviews.showAll", { count: property.reviewCount })} ▼</>
                  )}
                </button>
              )}
            </>
          ) : (
            <div className="py-12 border-2 border-dashed border-white/10 rounded-3xl flex flex-col items-center justify-center text-center space-y-3">
              <div className="w-16 h-16 rounded-full bg-amber-500/10 flex items-center justify-center">
                <Star size={32} className="text-amber-400" />
              </div>
              <div className="space-y-1">
                <p className="text-lg font-bold text-text-main">{t("reviews.emptyTitle")}</p>
                <p className="text-sm text-text-muted">{t("reviews.emptySubtitle")}</p>
              </div>
            </div>
          )}

          {listingLinks.length > 0 && (
            <ul className="flex flex-wrap justify-center gap-4">
              {listingLinks.map((link) => (
                <li key={link.key}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-primary text-primary text-sm font-bold hover:bg-primary/10 transition-colors"
                  >
                    {tLinks(link.key)}
                    <ExternalLink size={16} aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
        <hr className="mx-4 border-white/10" />

        {/* ── House Rules FAQ ──────────────────────────────────────────────── */}
        <section className="container-main py-8 space-y-6">
          <h2 className="text-[20px] font-display font-bold text-text-main">{t("rules.title")}</h2>
          
          <div className="border-t border-white/10">
            <AccordionItem
              title={t("rules.arrival.title")}
              icon={DoorOpen}
              isOpen={openFaq === "chegada"}
              onClick={() => setOpenFaq(openFaq === "chegada" ? null : "chegada")}
            >
              <div className="space-y-2 pt-2">
                <p>{t("rules.arrival.checkIn")} <b>{property.checkInTime}</b></p>
                <p>{t("rules.arrival.checkOut")} <b>{property.checkOutTime}</b></p>
                <p>{t("rules.arrival.minStay", { count: property.minNights })}</p>
                <p>{t("rules.arrival.maxStay", { count: property.maxNights })}</p>
                {property.securityDeposit > 0 && (
                  <p>{t("rules.arrival.deposit")} <b>{money(property.securityDeposit)}</b> {t("rules.arrival.depositSuffix")}</p>
                )}
                {property.parkingInfo && <p>{t("rules.arrival.parking", { info: property.parkingInfo })}</p>}
                {property.extraServices && <p>{t("rules.arrival.extraServices", { info: property.extraServices })}</p>}
                <p>{t("rules.arrival.pets", { status: property.petsAllowed ? t("rules.arrival.allowed") : t("rules.arrival.notAllowed") })}</p>
                <p>{t("rules.arrival.children", { status: property.childrenAllowed ? t("rules.arrival.childrenWelcome") : t("rules.arrival.childrenNotRecommended") })}</p>
              </div>
            </AccordionItem>

            <AccordionItem
              title={t("rules.cancellation.title")}
              icon={CalendarX}
              isOpen={openFaq === "cancellation"}
              onClick={() => setOpenFaq(openFaq === "cancellation" ? null : "cancellation")}
            >
              <div className="space-y-3 pt-2">
                <p className="font-medium">
                  {property.cancellationPolicy === "FLEXIBLE" && t("rules.cancellation.flexibleTitle")}
                  {property.cancellationPolicy === "MODERATE" && t("rules.cancellation.moderateTitle")}
                  {property.cancellationPolicy === "STRICT" && t("rules.cancellation.strictTitle")}
                </p>
                <p>
                  {property.cancellationPolicy === "FLEXIBLE" && t("rules.cancellation.flexibleDescription")}
                  {property.cancellationPolicy === "MODERATE" && t("rules.cancellation.moderateDescription")}
                  {property.cancellationPolicy === "STRICT" && t("rules.cancellation.strictDescription")}
                </p>
                {property.cancellationDays !== null && property.cancellationDays > 0 && (
                  <p className="text-primary font-semibold">
                    {t("rules.cancellation.freeUntil", { days: property.cancellationDays })}
                  </p>
                )}
              </div>
            </AccordionItem>

            <AccordionItem
              title={t("rules.rules.title")}
              icon={ScrollText}
              isOpen={openFaq === "normas"}
              onClick={() => setOpenFaq(openFaq === "normas" ? null : "normas")}
            >
              <div className="space-y-3 pt-2">
                <p>{property.smokingAllowed ? t("rules.rules.smokingAllowed") : t("rules.rules.smokingForbidden")}</p>
                <p>{property.petsAllowed ? t("rules.rules.petsAllowed") : t("rules.rules.petsForbidden")}</p>
                <p>{property.childrenAllowed ? t("rules.rules.childrenWelcome") : t("rules.rules.childrenNotRecommended")}</p>
                {property.houseRules && (
                  <div className="pt-2 border-t border-white/10 mt-2">
                    <p className="font-semibold mb-1">{t("rules.rules.additional")}</p>
                    <p className="whitespace-pre-line">{property.houseRules}</p>
                  </div>
                )}
              </div>
            </AccordionItem>

            <AccordionItem
              title={t("rules.about.title")}
              icon={Info}
              isOpen={openFaq === "about"}
              onClick={() => setOpenFaq(openFaq === "about" ? null : "about")}
            >
              <div className="pt-2 whitespace-pre-line">
                {property.description || t("rules.about.empty")}
              </div>
            </AccordionItem>

            <AccordionItem
              title={t("rules.space.title")}
              icon={Home}
              isOpen={openFaq === "space"}
              onClick={() => setOpenFaq(openFaq === "space" ? null : "space")}
            >
              <div className="space-y-3 pt-2">
                {property.spaceDescription ? (
                  <div className="whitespace-pre-line">{property.spaceDescription}</div>
                ) : (
                  <p>
                    {t("rules.space.summary", {
                      maxGuests: property.maxGuests,
                      bedrooms: property.bedrooms,
                      bathrooms: property.bathrooms,
                    })}
                    {property.area && ` ${t("rules.space.area", { area: property.area })}`}
                    {property.floors && ` ${t("rules.space.floors", { count: property.floors })}`}
                    {property.hasElevator && ` ${t("rules.space.elevator")}`}
                  </p>
                )}
              </div>
            </AccordionItem>

            {(property.arrivalType || property.accessInfo) && (
              <AccordionItem
                title={t("rules.access.title")}
                icon={Key}
                isOpen={openFaq === "access"}
                onClick={() => setOpenFaq(openFaq === "access" ? null : "access")}
              >
                <div className="space-y-3 pt-2">
                  {property.arrivalType === 'autonomous' && <p>{t("rules.access.autonomous")}</p>}
                  {property.arrivalType === 'guided' && <p>{t("rules.access.guided")}</p>}
                  {property.accessInfo && <p className="pt-2 border-t border-white/10">{property.accessInfo}</p>}
                </div>
              </AccordionItem>
            )}

            {property.interactionInfo && (
              <AccordionItem
                title={t("rules.interaction.title")}
                icon={MessageCircle}
                isOpen={openFaq === "interaction"}
                onClick={() => setOpenFaq(openFaq === "interaction" ? null : "interaction")}
              >
                <div className="pt-2">
                  {property.interactionInfo}
                </div>
              </AccordionItem>
            )}

            {property.additionalInfo && (
              <AccordionItem
                title={t("rules.additional.title")}
                icon={FileText}
                isOpen={openFaq === "additional"}
                onClick={() => setOpenFaq(openFaq === "additional" ? null : "additional")}
              >
                <div className="pt-2 whitespace-pre-line">{property.additionalInfo}</div>
              </AccordionItem>
            )}
          </div>
        </section>

        <hr className="mx-4 border-white/10" />

        {/* ── No availability notice (properties without rooms) ────────────── */}
        {!hasOfferableUnit && !(property.hasRooms && property.rooms.length > 0) && (
          <section className="container-main py-6">
            <div className="rounded-2xl border border-line bg-surface p-6 text-center space-y-3">
              <CalendarX size={32} className="mx-auto text-primary" />
              <p className="font-display text-[17px] font-semibold text-text-main">
                {t("availability.noneTitle")}
              </p>
              <p className="text-[14px] text-text-muted">
                {stayLimitText ?? t("availability.noneSubtitle")}
              </p>
              <button
                type="button"
                onClick={openDatePicker}
                className="inline-flex items-center justify-center rounded-xl border border-primary px-4 py-2 text-[14px] font-semibold text-primary transition-colors hover:bg-primary/10"
              >
                {t("availability.change")}
              </button>
            </div>
          </section>
        )}

        {/* ── Room Selector (if applicable) ────────────────────────────────── */}
        {property.hasRooms && property.rooms.length > 0 && (
          <>
            <section id="room-selector" className="py-8 bg-white/5">
              <div className="container-main space-y-6">
              <div className="space-y-1">
                <h3 className="text-[20px] font-display font-bold">
                  {t("rooms.title")}
                </h3>
                <p className="text-[14px] text-text-muted">
                  {t("rooms.subtitle")}
                </p>
              </div>

              {displayedRooms.length === 0 ? (
                <div className="rounded-2xl border border-line bg-surface p-6 text-center space-y-3">
                  <CalendarX size={32} className="mx-auto text-primary" />
                  <p className="font-display text-[17px] font-semibold text-text-main">
                    {t("availability.noneTitle")}
                  </p>
                  <p className="text-[14px] text-text-muted">
                    {stayLimitText ?? t("availability.noneSubtitle")}
                  </p>
                  <button
                    type="button"
                    onClick={openDatePicker}
                    className="inline-flex items-center justify-center rounded-xl border border-primary px-4 py-2 text-[14px] font-semibold text-primary transition-colors hover:bg-primary/10"
                  >
                    {t("availability.change")}
                  </button>
                </div>
              ) : (
              <div className="space-y-4">
                {displayedRooms.map((room) => {
                  const isExcl = room.type === "ENTIRE_PLACE";
                  const isSelected = selectedRoomId === room.id;
                  const roomImg =
                    room.images.find((i) => i.isCover)?.url ?? room.images[0]?.url;

                  return (
                    <div key={room.id} className="space-y-2">
                      {isExcl && (
                        <div className="flex items-center gap-4 py-2">
                          <div className="h-px bg-white/10 flex-1" />
                          <span className="text-[12px] font-bold text-text-muted uppercase tracking-widest">
                            {t("rooms.or")}
                          </span>
                          <div className="h-px bg-white/10 flex-1" />
                        </div>
                      )}

                      <button
                        onClick={() => setSelectedRoomId(room.id)}
                        aria-pressed={isSelected}
                        className={`w-full text-left flex flex-col sm:flex-row gap-4 p-4 rounded-2xl border-2 transition-all ${isSelected
                          ? "border-primary bg-surface shadow-md ring-1 ring-primary/10"
                          : "border-white/10 bg-surface hover:border-white/20"
                          } ${isExcl ? "bg-amber-500/10" : ""}`}
                      >
                        {/* Room Image */}
                        {roomImg && (
                          <div className="relative w-full sm:w-32 h-24 shrink-0 rounded-xl overflow-hidden bg-surface">
                            <Image
                              src={roomImg}
                              alt={room.name}
                              fill
                              className="object-cover"
                              sizes="(max-width: 640px) 100vw, 128px"
                            />
                          </div>
                        )}

                        {/* Room Details */}
                        <div className="flex-1 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="font-bold text-[16px]">
                                  {room.name}
                                </h4>
                                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface text-text-muted">
                                  {typeLabel(room.type)}
                                </span>
                              </div>
                              {isExcl && (
                                <p className="text-[12px] text-amber-400 font-medium">
                                  {t("rooms.includesAll")}
                                </p>
                              )}
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-[16px] font-bold text-text-main">
                                {formatPrice(nightlyPrice(room))}
                              </p>
                              {nightlyPrice(room) > 0 && (
                                <p className="text-[11px] text-text-muted">
                                  {t("perNight")}
                                </p>
                              )}
                            </div>
                          </div>

                          {room.description && (
                            <p className="text-[13px] text-text-muted line-clamp-2 leading-relaxed">
                              {room.description}
                            </p>
                          )}

                          <div className="flex items-center gap-4 text-[12px] text-text-muted">
                            <span className="flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-[16px]">
                                group
                              </span>
                              {room.maxGuests}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-[16px]">
                                bed
                              </span>
                              {room.beds}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-[16px]">
                                shower
                              </span>
                              {room.bathrooms}
                            </span>
                            {room.bedrooms > 0 && (
                              <span>{t("tags.bedrooms", { count: room.bedrooms })}</span>
                            )}
                          </div>

                          {room.services.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {room.services.map((service) => (
                                <span key={service} className="rounded-full bg-wash px-3 py-1 text-xs text-text-muted">
                                  {service}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Selection indicator (mobile) */}
                        <div className="mt-2 sm:mt-0 flex items-center justify-center">
                          <div
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected
                              ? "bg-primary border-primary"
                              : "border-white/20"
                              }`}
                          >
                            {isSelected && (
                              <Check size={14} className="text-background" />
                            )}
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          </section>
            <hr className="mx-4 border-white/10" />
          </>
        )}

        {/* ── Location ─────────────────────────────────────────────────────── */}
        <section className="container-main py-6 space-y-2">
          <h3 className="text-[18px] font-display font-bold">{t("location.title")}</h3>
          <p className="text-[13px] text-text-muted mb-4">
            {property.city}, {property.country}
          </p>
          {property.lat && property.lng ? (
            <PropertyMapWrapper
              lat={property.lat}
              lng={property.lng}
              propertyTitle={property.title}
              radius={300}
            />
          ) : (
            <div className="h-[200px] bg-white/5 rounded-xl flex items-center justify-center text-text-muted">
              <p className="text-[14px]">{t("location.unavailable")}</p>
            </div>
          )}
        </section>
      </main>

      {/* ── Sticky Booking Bar ───────────────────────────────────────────────── */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-surface border-t border-white/10 shadow-[0_-4px_20px_rgba(0,0,0,0.4)]">
        <div className="container-main py-3">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
          <div className="min-w-0">
            {stayLimit ? (
              <>
                <p role="alert" className="text-[14px] font-semibold text-text-main">{stayLimitText}</p>
                <p className="text-[12px] text-text-muted">
                  {formatShortDate(checkIn!, locale)} → {formatShortDate(checkOut!, locale)} ·{" "}
                  {t("nights", { count: nights! })}
                </p>
              </>
            ) : !hasOfferableUnit ? (
              <p className="text-[14px] font-semibold text-text-main">{t("availability.noneTitle")}</p>
            ) : hasDates ? (
              <>
                {fromPrice !== undefined && <p className="text-[12px] text-text-muted">{t("priceFrom")}</p>}
                {currentPricePerNight > 0 ? (
                  <div className="flex items-baseline gap-1">
                    <span className="text-[22px] font-extrabold text-text-main">
                      {formatPrice(currentPricePerNight)}
                    </span>
                    <span className="text-[13px] text-text-muted">{t("perNight")}</span>
                  </div>
                ) : (
                  <p className="text-[18px] font-extrabold text-text-main">{t("priceOnRequest")}</p>
                )}
                <p className="text-[12px] text-text-muted truncate">
                  {selectedRoom ? `${selectedRoom.name} · ` : ""}
                  {formatShortDate(checkIn!, locale)} → {formatShortDate(checkOut!, locale)} ·{" "}
                  {t("nights", { count: nights })}
                </p>
                {quote && quote.total > 0 && (
                  <p className="text-[12px] font-semibold text-primary">
                    {t("total", { total: money(quote.total) })}
                  </p>
                )}
              </>
            ) : currentPricePerNight > 0 ? (
              <>
                <p className="text-[12px] text-text-muted truncate">{selectedRoom?.name ?? t("priceFrom")}</p>
                <div className="flex items-baseline gap-1">
                  <span className="text-[22px] font-extrabold text-text-main">
                    {formatPrice(currentPricePerNight)}
                  </span>
                  <span className="text-[13px] text-text-muted">{t("perNight")}</span>
                </div>
              </>
            ) : (
              <>
                {selectedRoom && <p className="text-[12px] text-text-muted truncate">{selectedRoom.name}</p>}
                <p className="text-[18px] font-extrabold text-text-main">{t("priceOnRequest")}</p>
              </>
            )}
          </div>

          {stayLimit || !hasOfferableUnit ? (
            <button
              onClick={openDatePicker}
              className="shrink-0 bg-primary hover:bg-primary/90 text-background font-bold px-5 py-3 rounded-xl shadow-lg shadow-primary/20 transition-all text-[14px]"
            >
              {t("availability.change")}
            </button>
          ) : hasDates ? (
            <button
              onClick={handleBookNow}
              className={`shrink-0 bg-primary hover:bg-primary/90 text-background font-bold px-6 py-3 rounded-xl shadow-lg shadow-primary/20 transition-all text-[15px] ${property.hasRooms && !selectedRoom ? "opacity-60" : ""
                }`}
            >
              {property.hasRooms && !selectedRoom
                ? t("rooms.chooseRoom")
                : t("bookNow")}
            </button>
          ) : (
            <button
              onClick={openDatePicker}
              className="shrink-0 bg-primary hover:bg-primary/90 text-background font-bold px-5 py-3 rounded-xl shadow-lg shadow-primary/20 transition-all text-[14px]"
            >
              {t("checkAvailability")}
            </button>
          )}
        </div>
      </div>
    </div>

      {/* ── Guest Modal ──────────────────────────────────────────────────────── */}
      {modalOpen && checkIn && checkOut && (
        <GuestModal
          property={property}
          checkIn={checkIn}
          checkOut={checkOut}
          defaultAdults={defaultAdults}
          defaultChildren={defaultChildren}
          maxGuests={selectedRoom?.maxGuests ?? property.maxGuests}
          selectedRoomId={selectedRoom?.id}
          selectedRoomName={selectedRoom?.name}
          onClose={() => setModalOpen(false)}
        />
      )}

      {/* ── Date Picker Panel ────────────────────────────────────────────────── */}
      {showDatePicker && (
        <DatePickerPanel
          blocked={blockedNights}
          localCheckIn={localCheckIn}
          localCheckOut={localCheckOut}
          localAdults={localAdults}
          localChildren={localChildren}
          onAdultsChange={setLocalAdults}
          onChildrenChange={setLocalChildren}
          onSelect={handleRangeSelect}
          onConfirm={handleConfirmDates}
          onClear={handleClearDates}
          onClose={() => setShowDatePicker(false)}
        />
      )}

      {/* ── Share Modal ──────────────────────────────────────────────────────── */}
      <ShareModal
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        propertyTitle={property.title}
        propertyUrl={propertyUrl}
      />
    </div>
  );
}

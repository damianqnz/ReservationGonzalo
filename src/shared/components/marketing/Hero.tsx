import Image from "next/image";
import { getTranslations } from "next-intl/server";

const amenityIcons = [
  { icon: "beach_access", key: "beach" },
  { icon: "pool", key: "pool" },
  { icon: "bed", key: "bedrooms" },
  { icon: "group", key: "guests" },
  { icon: "bathroom", key: "bathrooms" },
] as const;

export default async function Hero() {
  const t = await getTranslations("Home.hero");

  return (
    <section className="relative min-h-[560px] md:min-h-[640px] w-full overflow-hidden bg-[#1a1a2e]">
      <Image
        src="/images/exterior8.jpeg"
        alt={t("imageAlt")}
        fill
        priority
        sizes="100vw"
        className="object-cover object-center"
      />

      {/* Top-to-bottom gradient: darker at top (navbar legibility) and bottom (SearchCard contrast) */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/35 to-black/80" />

      {/* Warm vignette for mood — bottom warm glow */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#2a0a0a]/55 via-transparent to-transparent" />

      <div className="relative flex flex-col items-center justify-center min-h-[560px] md:min-h-[640px] px-5 pt-20 pb-28 text-center">

        {/* Social proof pill */}
        <div className="inline-flex items-center gap-2 bg-white/15 backdrop-blur-md border border-white/20 rounded-full px-5 py-2 mb-7">
          <div className="flex gap-0.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <span
                key={i}
                className="material-symbols-outlined material-symbols-filled text-[15px] text-amber-300"
              >
                star
              </span>
            ))}
          </div>
          <span className="text-white text-[13px] font-semibold">4.9</span>
          <span className="text-white/50 text-[13px]">·</span>
          <span className="text-white/80 text-[13px]">{t("reviews")}</span>
        </div>

        {/* H1 */}
        <h1 className="font-display font-bold text-[34px] sm:text-[44px] md:text-[54px] leading-[1.1] text-white max-w-[740px]">
          {t("titleLine1")}
          <br />
          <span className="text-amber-300">{t("titleHighlight")}</span>
          {" "}{t("titleAfter")}
        </h1>

        {/* Subheadline */}
        <p className="mt-5 text-white/80 text-[16px] md:text-[18px] max-w-[480px] leading-relaxed">
          {t("subtitle1")}
          <br className="hidden sm:block" />
          {t("subtitle2")}
        </p>

        {/* Amenity chips */}
        <div className="mt-8 flex flex-wrap justify-center gap-2 max-w-[620px]">
          {amenityIcons.map(({ icon, key }) => (
            <div
              key={key}
              className="flex items-center gap-1.5 bg-white/15 backdrop-blur-sm border border-white/20 rounded-full px-4 py-2"
            >
              <span className="material-symbols-outlined text-[17px] text-amber-300">{icon}</span>
              <span className="text-white text-[13px] font-medium whitespace-nowrap">
                {t(`amenities.${key}`)}
              </span>
            </div>
          ))}
        </div>

        {/* Trust micro-line */}
        <div className="mt-7 flex items-center gap-2.5 text-white/45 text-[11px] font-medium tracking-[0.12em] uppercase">
          <span>{t("trust.direct")}</span>
          <span className="w-1 h-1 rounded-full bg-white/30" />
          <span>{t("trust.noFees")}</span>
          <span className="w-1 h-1 rounded-full bg-white/30" />
          <span>{t("trust.instant")}</span>
        </div>
      </div>
    </section>
  );
}

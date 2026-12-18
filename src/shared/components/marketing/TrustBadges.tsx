import { getTranslations } from "next-intl/server";

const badgeIcons = [
  { icon: "verified", key: "bestRate" },
  { icon: "event_available", key: "flexibleCancellation" },
  { icon: "support_agent", key: "support" },
] as const;

export default async function TrustBadges() {
  const t = await getTranslations("Home.trustBadges");

  return (
    <section className="mt-8 container-main">
      <div className="flex overflow-x-auto hide-scrollbar gap-6 pb-4 snap-x pt-20">
        {badgeIcons.map((badge) => (
          <div
            key={badge.icon}
            className="flex items-center gap-2 shrink-0 snap-start"
          >
            <span
              className="material-symbols-outlined text-accent text-[20px]"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              {badge.icon}
            </span>
            <span className="text-[13px] font-medium text-text-muted">
              {t(badge.key)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

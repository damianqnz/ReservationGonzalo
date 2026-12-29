import { BadgeCheck, CalendarCheck, Headset } from "lucide-react";
import { getTranslations } from "next-intl/server";

const badgeIcons = [
  { Icon: BadgeCheck, key: "bestRate" },
  { Icon: CalendarCheck, key: "flexibleCancellation" },
  { Icon: Headset, key: "support" },
] as const;

/** Trust row shown under the search card inside #reservar. */
export default async function TrustBadges() {
  const t = await getTranslations("Home.trustBadges");

  return (
    <ul
      aria-label={t("ariaLabel")}
      className="mt-8 flex flex-wrap items-center justify-center gap-x-8 gap-y-4"
    >
      {badgeIcons.map(({ Icon, key }) => (
        <li key={key} className="flex items-center gap-2.5 font-body text-sm text-text-muted">
          <Icon size={18} className="shrink-0 text-primary" aria-hidden="true" />
          <span>{t(key)}</span>
        </li>
      ))}
    </ul>
  );
}

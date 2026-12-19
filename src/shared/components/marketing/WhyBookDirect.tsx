import { getTranslations } from "next-intl/server";

const benefitIcons = [
  { icon: "savings", key: "price" },
  { icon: "shield_lock", key: "secure" },
  { icon: "person_check", key: "personal" },
] as const;

export default async function WhyBookDirect() {
  const t = await getTranslations("Home.whyDirect");

  return (
    <section className="mt-16 py-12 bg-surface">
      <div className="container-main">
        <h2 className="font-display font-bold text-[24px] text-text-main mb-8">
          {t("title")}
        </h2>
        <div className="space-y-6">
          {benefitIcons.map((benefit) => (
            <div
              key={benefit.icon}
              className="bg-surface p-5 rounded-[0.75rem] shadow-sm flex gap-4 items-start"
            >
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-primary text-[24px]">
                  {benefit.icon}
                </span>
              </div>
              <div>
                <h3 className="font-display font-bold text-[16px] text-text-main mb-1">
                  {t(`benefits.${benefit.key}.title`)}
                </h3>
                <p className="text-[14px] text-text-muted leading-relaxed">
                  {t(`benefits.${benefit.key}.description`)}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

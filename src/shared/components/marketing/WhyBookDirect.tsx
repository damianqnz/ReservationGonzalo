import { PiggyBank, ShieldCheck, UserRoundCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";

const benefitIcons = [
  { Icon: PiggyBank, key: "price" },
  { Icon: ShieldCheck, key: "secure" },
  { Icon: UserRoundCheck, key: "personal" },
] as const;

export default async function WhyBookDirect() {
  const t = await getTranslations("Home.whyDirect");

  return (
    <section className="bg-surface py-24 lg:py-32">
      <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
        <h2 className="max-w-2xl text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl">
          {t("title")}
        </h2>
        <div className="mt-12 grid gap-10 md:grid-cols-3 lg:mt-16 lg:gap-16">
          {benefitIcons.map(({ Icon, key }) => (
            <div key={key} className="flex flex-col gap-4">
              <span className="flex size-12 items-center justify-center rounded-full bg-wash text-primary ring-1 ring-line">
                <Icon size={20} aria-hidden="true" />
              </span>
              <h3 className="font-display text-xl leading-snug text-text-main">
                {t(`benefits.${key}.title`)}
              </h3>
              <p className="text-pretty font-body text-base leading-relaxed text-text-muted">
                {t(`benefits.${key}.description`)}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

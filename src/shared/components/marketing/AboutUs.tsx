import Image from 'next/image'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import {
  Bath,
  BedDouble,
  Flame,
  MapPin,
  PiggyBank,
  ShieldCheck,
  Sun,
  Umbrella,
  UserRoundCheck,
  Users,
  WashingMachine,
  Waves,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

// ── Static house data (facts from the home walkthrough and the casa-mo seed) ──

type FeatureKey = 'rooms' | 'bathrooms' | 'guests' | 'pool' | 'barbecue' | 'beach' | 'laundry' | 'balcony'
type PhotoKey = 'pool' | 'barbecue' | 'garden' | 'beach'
type BenefitKey = 'price' | 'secure' | 'personal'

const houseFeatures: Array<{ key: FeatureKey; Icon: LucideIcon }> = [
  { key: 'rooms', Icon: BedDouble },
  { key: 'bathrooms', Icon: Bath },
  { key: 'guests', Icon: Users },
  { key: 'pool', Icon: Waves },
  { key: 'barbecue', Icon: Flame },
  { key: 'beach', Icon: Umbrella },
  { key: 'laundry', Icon: WashingMachine },
  { key: 'balcony', Icon: Sun },
]

const housePhotos: Array<{ key: PhotoKey; src: string }> = [
  { key: 'pool', src: '/images/exterior10.webp' },
  { key: 'barbecue', src: '/images/exterior3.webp' },
  { key: 'garden', src: '/images/exterior5.webp' },
  { key: 'beach', src: '/images/playaParede.webp' },
]

const benefits: Array<{ key: BenefitKey; Icon: LucideIcon }> = [
  { key: 'price', Icon: PiggyBank },
  { key: 'secure', Icon: ShieldCheck },
  { key: 'personal', Icon: UserRoundCheck },
]

// ── Component ──────────────────────────────────────────────────────────────

export default async function AboutUs() {
  const t = await getTranslations('About')

  return (
    <main>
      {/* 1. Hero */}
      <section className="bg-background pb-20 pt-4 sm:pt-8 lg:pb-28">
        <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <header className="max-w-xl">
              <p className="font-body text-xs font-medium uppercase tracking-[0.2em] text-primary">
                {t('hero.eyebrow')}
              </p>
              <h1 className="mt-4 text-balance font-display text-4xl leading-tight text-text-main sm:text-5xl">
                {t('hero.title')}
              </h1>
              <p className="mt-5 text-pretty font-body text-base leading-relaxed text-text-muted sm:text-lg">
                {t('hero.subtitle')}
              </p>
              <p className="mt-8 inline-flex items-center gap-2 rounded-full bg-wash px-4 py-2 font-body text-sm text-text-muted ring-1 ring-line">
                <MapPin size={16} className="shrink-0 text-primary" aria-hidden />
                {t('hero.location')}
              </p>
            </header>

            <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-wash ring-1 ring-line shadow-soft">
              <Image
                src="/images/exterior2.webp"
                alt={t('hero.imageAlt')}
                fill
                priority
                sizes="(min-width: 1024px) 50vw, 100vw"
                className="object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Story */}
      <section className="bg-surface py-20 lg:py-28">
        <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div className="max-w-xl">
              <h2 className="text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl">
                {t('story.title')}
              </h2>
              <div className="mt-6 space-y-4 text-pretty font-body text-base leading-relaxed text-text-muted">
                <p>{t('story.p1')}</p>
                <p>{t('story.p2')}</p>
                <p>{t('story.p3')}</p>
              </div>

              <div className="mt-8 flex items-center gap-4 rounded-3xl bg-wash p-5 ring-1 ring-line">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/15 font-display text-xl text-primary ring-1 ring-line">
                  {t('story.hostName').slice(0, 1)}
                </span>
                <div>
                  <p className="font-display text-lg leading-tight text-text-main">{t('story.hostName')}</p>
                  <p className="mt-1 font-body text-sm text-text-muted">{t('story.hostRole')}</p>
                </div>
              </div>
            </div>

            <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-wash ring-1 ring-line shadow-soft">
              <Image
                src="/images/balcon1.webp"
                alt={t('story.imageAlt')}
                fill
                sizes="(min-width: 1024px) 50vw, 100vw"
                className="object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. The house */}
      <section className="bg-background py-20 lg:py-28">
        <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
          <header className="max-w-3xl">
            <p className="font-body text-xs font-medium uppercase tracking-[0.2em] text-primary">
              {t('house.eyebrow')}
            </p>
            <h2 className="mt-4 text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl">
              {t('house.title')}
            </h2>
            <div className="mt-5 space-y-4 text-pretty font-body text-base leading-relaxed text-text-muted">
              <p>{t('house.p1')}</p>
              <p>{t('house.p2')}</p>
            </div>
          </header>

          <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:mt-16">
            {housePhotos.map((photo) => (
              <li
                key={photo.key}
                className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-wash ring-1 ring-line shadow-soft"
              >
                <Image
                  src={photo.src}
                  alt={t(`house.photos.${photo.key}`)}
                  fill
                  sizes="(min-width: 1024px) 50vw, (min-width: 640px) 50vw, 100vw"
                  className="object-cover"
                />
              </li>
            ))}
          </ul>

          <ul className="mt-12 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:mt-16 lg:grid-cols-4">
            {houseFeatures.map(({ key, Icon }) => (
              <li key={key} className="flex items-center gap-3 rounded-3xl bg-surface p-4 ring-1 ring-line">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-wash text-primary ring-1 ring-line">
                  <Icon size={18} aria-hidden />
                </span>
                <span className="font-body text-sm text-text-main">{t(`house.features.${key}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 4. Direct booking */}
      <section className="bg-surface py-20 lg:py-28">
        <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
          <header className="max-w-2xl">
            <h2 className="text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl">
              {t('direct.title')}
            </h2>
            <p className="mt-4 text-pretty font-body text-base leading-relaxed text-text-muted">
              {t('direct.subtitle')}
            </p>
          </header>

          <div className="mt-12 grid gap-10 md:grid-cols-3 lg:mt-16 lg:gap-16">
            {benefits.map(({ key, Icon }) => (
              <div key={key} className="flex flex-col gap-4">
                <span className="flex size-12 items-center justify-center rounded-full bg-wash text-primary ring-1 ring-line">
                  <Icon size={20} aria-hidden />
                </span>
                <h3 className="font-display text-xl leading-snug text-text-main">
                  {t(`direct.benefits.${key}.title`)}
                </h3>
                <p className="text-pretty font-body text-base leading-relaxed text-text-muted">
                  {t(`direct.benefits.${key}.description`)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. CTA */}
      <section className="bg-background pb-24 pt-20 lg:pb-32 lg:pt-28">
        <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
          <div className="rounded-3xl bg-surface p-8 text-center ring-1 ring-line shadow-soft sm:p-12 lg:p-16">
            <h2 className="mx-auto max-w-2xl text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl">
              {t('cta.title')}
            </h2>
            <p className="mx-auto mt-4 max-w-prose text-pretty font-body text-base leading-relaxed text-text-muted">
              {t('cta.subtitle')}
            </p>
            <Link
              href="/#reservar"
              className="mt-8 inline-flex h-12 items-center justify-center rounded-full bg-primary px-7 font-body text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
              {t('cta.button')}
            </Link>
          </div>
        </div>
      </section>
    </main>
  )
}

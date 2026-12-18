import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/shared/components/layout/Navbar";
import ScrollWorld from "@/shared/components/marketing/ScrollWorld";
import RoomsSection from "@/domains/property/components/RoomsSection";
import HelpFaq from "@/shared/components/marketing/HelpFaq";
import SearchCard from "@/shared/components/marketing/SearchCard";
import TrustBadges from "@/shared/components/marketing/TrustBadges";
import WhyBookDirect from "@/shared/components/marketing/WhyBookDirect";
import GuestReviews from "@/domains/review/components/GuestReviews";
import Footer from "@/shared/components/layout/Footer";
import { getActivePropertyWithRoomsBySlug } from "@/domains/property/services/propertyService";

const PROPERTY_SLUG = "casa-mo";
const OG_IMAGE = "/world/og.jpg";
const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const absoluteUrl = (path: string) => new URL(path, SITE_URL).toString();
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Rooms");
  const title = t("metaTitle");
  const description = t("metaDescription");
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      images: [{ url: OG_IMAGE, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE],
    },
  };
}

export default async function Home() {
  const t = await getTranslations("Rooms");
  const property = await getActivePropertyWithRoomsBySlug(PROPERTY_SLUG);
  const amenityNames = property?.amenities.map((a) => a.amenity.name) ?? [];
  const jsonLd = property
    ? {
        "@context": "https://schema.org",
        "@type": "LodgingBusiness",
        name: "Casa M&O",
        description: t("metaDescription"),
        url: absoluteUrl("/"),
        ...(property.city
          ? {
              address: {
                "@type": "PostalAddress",
                addressLocality: property.city,
                ...(property.country ? { addressCountry: property.country } : {}),
              },
            }
          : {}),
        image: [
          "/world/stop-0-exterior.webp",
          "/world/stop-1-sala.webp",
          "/world/stop-7-balcao.webp",
          "/world/stop-8-praia.webp",
        ].map(absoluteUrl),
        numberOfRooms: property.bedrooms,
        maximumAttendeeCapacity: property.maxGuests,
        petsAllowed: property.petsAllowed,
        ...(amenityNames.length > 0
          ? {
              amenityFeature: amenityNames.map((name) => ({
                "@type": "LocationFeatureSpecification",
                name,
                value: true,
              })),
            }
          : {}),
      }
    : null;

  return (
    <div className="bg-background min-h-screen">
      {jsonLd && (
        // Safe: server-generated JSON-LD from the property row, not user HTML
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJson(jsonLd) }}
        />
      )}
      <Navbar />
      <main id="conteudo">
        <ScrollWorld />
        <RoomsSection />
        <div id="reservar" data-spy="#reservar" className="scroll-mt-24">
          <SearchCard />
        </div>
        <TrustBadges />
        <WhyBookDirect />
        <div id="avaliacoes" data-spy="#avaliacoes" className="scroll-mt-24">
          <GuestReviews />
        </div>
        <section id="faq" data-spy="#faq" aria-labelledby="faq-title" className="bg-background pt-20 scroll-mt-24">
          <div className="mx-auto max-w-3xl px-4 text-center">
            <p className="text-sm font-medium uppercase tracking-widest text-primary">{t("faqEyebrow")}</p>
            <h2
              id="faq-title"
              className="mt-2 font-display text-[clamp(1.75rem,4vw,2.75rem)] font-extrabold leading-[1.1] tracking-tight text-text-main"
            >
              {t("faqTitle")}
            </h2>
          </div>
          <HelpFaq embedded />
        </section>
      </main>
      <Footer />
    </div>
  );
}

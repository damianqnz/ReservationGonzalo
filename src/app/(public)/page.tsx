import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Navbar from "@/shared/components/layout/Navbar";
import ScrollWorld from "@/shared/components/marketing/ScrollWorld";
import RoomsSection from "@/domains/property/components/RoomsSection";
import OtherProperties from "@/domains/property/components/OtherProperties";
import { FEATURED_PROPERTY_SLUG } from "@/domains/property/lib/featuredProperty";
import SearchCard from "@/shared/components/marketing/SearchCard";
import TrustBadges from "@/shared/components/marketing/TrustBadges";
import WhyBookDirect from "@/shared/components/marketing/WhyBookDirect";
import GuestReviews from "@/domains/review/components/GuestReviews";
import Footer from "@/shared/components/layout/Footer";
import { getActivePropertyWithRoomsBySlug } from "@/domains/property/services/propertyService";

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
  const tHome = await getTranslations("Home");
  const property = await getActivePropertyWithRoomsBySlug(FEATURED_PROPERTY_SLUG);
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
        {property && <OtherProperties ownerId={property.ownerId} excludeId={property.id} />}
        <section
          id="reservar"
          data-spy="#reservar"
          aria-labelledby="reservar-title"
          className="scroll-mt-28 bg-background py-24 lg:py-32"
        >
          <div className="mx-auto w-full max-w-3xl px-6 sm:px-8">
            <div className="mx-auto max-w-xl text-center">
              <p className="font-body text-xs font-medium uppercase tracking-[0.2em] text-primary">
                {tHome("availability.eyebrow")}
              </p>
              <h2
                id="reservar-title"
                className="mt-4 text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl"
              >
                {tHome("availability.title")}
              </h2>
            </div>
            <div className="mt-10 sm:mt-12">
              <SearchCard />
            </div>
            <TrustBadges />
          </div>
        </section>
        <WhyBookDirect />
        <GuestReviews />
      </main>
      <Footer />
    </div>
  );
}

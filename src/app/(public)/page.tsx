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

export default async function Home() {
  const t = await getTranslations("Rooms");
  return (
    <div className="bg-background min-h-screen">
      <Navbar />
      <main id="conteudo">
        <ScrollWorld />
        <RoomsSection />
        <div id="reservar" data-spy="#reservar">
          <SearchCard />
        </div>
        <TrustBadges />
        <WhyBookDirect />
        <div id="avaliacoes" data-spy="#avaliacoes">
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

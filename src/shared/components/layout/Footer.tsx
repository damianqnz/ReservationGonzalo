"use client";

import Link from 'next/link';
import { useTranslations } from 'next-intl';

export default function Footer() {
  const t = useTranslations('Layout.Footer');

  const handleContactClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (typeof window !== 'undefined' && window.Tawk_API) {
      window.Tawk_API.toggle();
    }
  };

  return (
    <footer className="bg-surface pt-20 pb-10 border-t border-line">
      <div className="container-main space-y-16">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-12">
          {/* Logo & Description */}
          <div className="col-span-2 lg:col-span-1 space-y-6">
            <span className="text-xl font-bold font-display">
              ReservationGonzalo
            </span>
            <p className="text-text-muted text-sm leading-relaxed">
              {t('description')}
            </p>
          </div>

          {/* Empresa */}
          <div className="space-y-6">
            <p className="font-bold text-sm uppercase tracking-widest text-text-main">
              {t('company')}
            </p>
            <ul className="space-y-4 text-sm text-text-main">
              <li>
                <Link href="/about" className="hover:text-primary transition-colors">
                  {t('about')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal */}
          <div className="space-y-6">
            <p className="font-bold text-sm uppercase tracking-widest text-text-main">
              {t('legal')}
            </p>
            <ul className="space-y-4 text-sm text-text-main">
              <li>
                <Link href="/privacy" className="hover:text-primary transition-colors">
                  {t('privacy')}
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-primary transition-colors">
                  {t('terms')}
                </Link>
              </li>
              <li>
                <Link href="/cookies" className="hover:text-primary transition-colors">
                  {t('cookies')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Ajuda */}
          <div className="space-y-6">
            <p className="font-bold text-sm uppercase tracking-widest text-text-main">
              {t('help')}
            </p>
            <ul className="space-y-4 text-sm text-text-main">
              <li>
                <button
                  onClick={handleContactClick}
                  className="hover:text-primary transition-colors text-left font-medium"
                >
                  {t('contact')}
                </button>
              </li>
              <li>
                <Link href="/faqs" className="hover:text-primary transition-colors">
                  {t('faq')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom area */}
        <div className="pt-10 border-t border-line flex flex-col md:flex-row justify-between items-center gap-6">
          <p className="text-sm text-text-muted">
            {t('copyright')}
          </p>
          <p className="text-sm text-text-muted">
            {t('developedBy')}{' '}
            <a
              href="https://damianbuild.pages.dev"
              target="_blank"
              rel="noopener noreferrer"
              className="text-text-main hover:text-primary transition-colors underline underline-offset-2"
            >
              damianbuild.pages.dev
            </a>
          </p>
          <div className="flex items-center gap-2">
            <span className="text-sm text-text-muted">
              {t('official')}
            </span>
            <span
              className="material-symbols-outlined text-primary"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              favorite
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

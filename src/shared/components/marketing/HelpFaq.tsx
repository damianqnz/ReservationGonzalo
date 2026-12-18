'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import {
  Search,
  ChevronDown,
  BookOpen,
  Tag,
  Key,
  CreditCard,
  Home,
  UserCircle,
  MessageCircle,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AnimatedSection } from '@/shared/components/ui/AnimatedSection'

// ── Types ──────────────────────────────────────────────────────────────────

type SubQuestion = { q: string; a: string }

type FaqCategory = {
  id: string
  icon: LucideIcon
  title: string
  description: string
  questions: SubQuestion[]
}

// ── Data ───────────────────────────────────────────────────────────────────

const faqStructure = [
  {
    id: 'reservas',
    icon: BookOpen,
    questionKeys: ['q1', 'q2', 'q3', 'q4'],
  },
  {
    id: 'precos',
    icon: Tag,
    questionKeys: ['q1', 'q2', 'q3'],
  },
  {
    id: 'checkin',
    icon: Key,
    questionKeys: ['q1', 'q2', 'q3'],
  },
  {
    id: 'pagamentos',
    icon: CreditCard,
    questionKeys: ['q1', 'q2', 'q3'],
  },
  {
    id: 'propriedade',
    icon: Home,
    questionKeys: ['q1', 'q2', 'q3'],
  },
  {
    id: 'portal',
    icon: UserCircle,
    questionKeys: ['q1', 'q2', 'q3'],
  },
] as const

// ── Wave divider (reutilizada do AboutUs) ──────────────────────────────────

function WaveDivider({
  fromBg,
  toColorVar,
}: {
  fromBg: string
  toColorVar: string
}) {
  return (
    <div className={`${fromBg} -mb-px leading-[0]`} aria-hidden="true">
      <svg
        viewBox="0 0 1440 48"
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
        className="block w-full h-8 md:h-10"
      >
        <path
          d="M0,0 Q720,48 1440,0 L1440,48 L0,48 Z"
          style={{ fill: `var(${toColorVar})` }}
        />
      </svg>
    </div>
  )
}

// ── Component ──────────────────────────────────────────────────────────────

export default function HelpFaq({ embedded = false }: { embedded?: boolean }) {
  const t = useTranslations('Faq')
  const [searchQuery, setSearchQuery] = useState('')
  const [openCat, setOpenCat] = useState<string | null>('reservas')
  const [openQuestions, setOpenQuestions] = useState<Set<string>>(new Set())

  const faqCategories = useMemo<FaqCategory[]>(
    () =>
      faqStructure.map((cat) => ({
        id: cat.id,
        icon: cat.icon,
        title: t(`categories.${cat.id}.title`),
        description: t(`categories.${cat.id}.description`),
        questions: cat.questionKeys.map((qKey) => ({
          q: t(`categories.${cat.id}.questions.${qKey}.q`),
          a: t(`categories.${cat.id}.questions.${qKey}.a`),
        })),
      })),
    [t],
  )

  // Real-time filter: when searching, show all matching categories expanded
  const displayed = useMemo<FaqCategory[]>(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return faqCategories
    return faqCategories
      .map((cat) => ({
        ...cat,
        questions: cat.questions.filter(
          (item) =>
            item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q),
        ),
      }))
      .filter(
        (cat) =>
          cat.questions.length > 0 ||
          cat.title.toLowerCase().includes(q) ||
          cat.description.toLowerCase().includes(q),
      )
  }, [searchQuery, faqCategories])

  const isSearching = searchQuery.trim().length > 0

  function handleSearch(value: string) {
    setSearchQuery(value)
    // When searching: open first match automatically
    if (value.trim()) {
      const q = value.toLowerCase()
      const first = faqCategories.find(
        (cat) =>
          cat.questions.some(
            (item) =>
              item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q),
          ) ||
          cat.title.toLowerCase().includes(q),
      )
      if (first) setOpenCat(first.id)
    } else {
      setOpenCat('reservas')
    }
  }

  function toggleCat(id: string) {
    setOpenCat((prev) => (prev === id ? null : id))
    // Clear open questions when closing a category
    setOpenQuestions(new Set())
  }

  function toggleQuestion(key: string) {
    setOpenQuestions((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function handleCategoryPill(id: string) {
    setSearchQuery('')
    setOpenCat(id)
    setOpenQuestions(new Set())
    // Scroll to FAQ accordion
    document.getElementById('faq-accordion')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }

  const Root = embedded ? 'div' : 'main'

  return (
    <div className="bg-cream text-text-main antialiased">
      <Root>

        {!embedded && (
          <>
        {/* ── HERO ──────────────────────────────────────────────────────── */}
        <section className="bg-cream py-12 md:py-16 lg:py-20">
          <div className="container-main">
            <div className="max-w-2xl mx-auto text-center space-y-6">
              <AnimatedSection>
                <p className="text-sm font-medium text-secondary uppercase tracking-widest">
                  {t('hero.eyebrow')}
                </p>
                <h1 className="font-display font-extrabold text-[clamp(1.75rem,4vw,2.75rem)] leading-[1.1] tracking-tight text-text-main mt-2">
                  {t('hero.title')}
                </h1>
                <p className="text-base text-text-secondary leading-relaxed mt-3 max-w-lg mx-auto">
                  {t('hero.subtitle')}
                </p>
              </AnimatedSection>

              {/* Search bar */}
              <AnimatedSection delay={100}>
                <div className="relative max-w-lg mx-auto mt-6">
                  <label htmlFor="faq-search" className="sr-only">
                    {t('search.label')}
                  </label>
                  <Search
                    size={18}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="faq-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => handleSearch(e.target.value)}
                    placeholder={t('search.placeholder')}
                    className="w-full h-12 pl-11 pr-10 bg-surface border border-border rounded-xl text-base text-text-main placeholder:text-text-muted shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary transition-shadow duration-150"
                    autoComplete="off"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => handleSearch('')}
                      aria-label={t('search.clearAria')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-muted hover:text-text-main hover:bg-surface-warm transition-colors duration-150 cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </AnimatedSection>
            </div>
          </div>
        </section>

        <WaveDivider fromBg="bg-cream" toColorVar="--color-surface" />
          </>
        )}

        {/* ── CATEGORY PILLS ────────────────────────────────────────────── */}
        <section className="bg-surface border-b border-border py-4">
          <div className="container-main">
            <div
              className="flex gap-2 overflow-x-auto pb-1 scrollbar-none"
              role="navigation"
              aria-label={t('hero.categoriesAria')}
            >
              {faqCategories.map((cat) => {
                const Icon = cat.icon
                const isActive = openCat === cat.id && !isSearching
                return (
                  <button
                    key={cat.id}
                    onClick={() => handleCategoryPill(cat.id)}
                    aria-pressed={isActive}
                    className={`
                      inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium
                      whitespace-nowrap shrink-0 cursor-pointer transition-all duration-150
                      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2
                      ${isActive
                        ? 'bg-primary text-text-inverse shadow-soft'
                        : 'bg-surface-warm border border-border text-text-secondary hover:border-primary/30 hover:text-primary hover:bg-primary-light/50'
                      }
                    `}
                  >
                    <Icon size={14} aria-hidden="true" />
                    {/* i18n: faq.category.title */}
                    {cat.title}
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* ── FAQ ACCORDION ─────────────────────────────────────────────── */}
        <section
          id="faq-accordion"
          className="bg-surface py-12 md:py-16 scroll-mt-24"
        >
          <div className="container-main max-w-3xl mx-auto space-y-3">

            {/* Search result count */}
            {isSearching && (
              <p className="text-sm text-text-muted mb-4">
                {t('search.resultsFor', { count: displayed.reduce((acc, cat) => acc + cat.questions.length, 0) })}&nbsp;
                <span className="font-medium text-text-main">&ldquo;{searchQuery}&rdquo;</span>
              </p>
            )}

            {/* No results state */}
            {displayed.length === 0 && (
              <AnimatedSection>
                <div className="bg-surface border border-border rounded-2xl p-12 text-center space-y-3">
                  <Search size={32} className="text-text-muted mx-auto" aria-hidden="true" />
                  <p className="font-display font-semibold text-text-main">
                    {t('search.noResultsTitle')}
                  </p>
                  <p className="text-sm text-text-muted max-w-xs mx-auto">
                    {t('search.noResultsHint')}{' '}
                    <button
                      onClick={() => handleSearch('')}
                      className="text-primary underline underline-offset-2 cursor-pointer hover:text-primary-dark transition-colors"
                    >
                      {t('search.clearInline')}
                    </button>
                    .
                  </p>
                </div>
              </AnimatedSection>
            )}

            {/* Category cards */}
            {displayed.map((cat, catIdx) => {
              const Icon = cat.icon
              const isCatOpen = isSearching || openCat === cat.id

              return (
                <AnimatedSection key={cat.id} delay={catIdx * 50}>
                  <div
                    id={cat.id}
                    className={`
                      bg-surface border rounded-2xl overflow-hidden
                      transition-[border-color,box-shadow] duration-200
                      ${isCatOpen
                        ? 'border-primary/30 shadow-medium'
                        : 'border-border shadow-soft hover:border-border hover:shadow-medium'
                      }
                    `}
                  >
                    {/* ── Category header (outer accordion trigger) ── */}
                    <button
                      id={`cat-btn-${cat.id}`}
                      aria-expanded={isCatOpen}
                      aria-controls={`cat-region-${cat.id}`}
                      onClick={() => !isSearching && toggleCat(cat.id)}
                      disabled={isSearching}
                      className={`
                        w-full flex items-center gap-4 px-5 py-4 md:px-6 md:py-5 text-left
                        transition-colors duration-150
                        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset
                        ${isSearching ? 'cursor-default' : 'cursor-pointer hover:bg-surface-warm'}
                        ${isCatOpen ? 'bg-primary-light/40' : 'bg-surface'}
                      `}
                    >
                      {/* Category icon */}
                      <div
                        className={`
                          w-10 h-10 rounded-xl flex items-center justify-center shrink-0
                          transition-colors duration-200
                          ${isCatOpen ? 'bg-primary text-text-inverse' : 'bg-primary-light text-primary-dark'}
                        `}
                        aria-hidden="true"
                      >
                        <Icon size={18} />
                      </div>

                      {/* Title + description */}
                      <div className="flex-1 min-w-0">
                        <p className="font-display font-semibold text-base text-text-main leading-tight">
                          {/* i18n: faq.category.title */}
                          {cat.title}
                        </p>
                        <p className="text-xs text-text-muted mt-0.5 leading-snug hidden sm:block">
                          {/* i18n: faq.category.description */}
                          {cat.description}
                        </p>
                      </div>

                      {/* Question count badge */}
                      <span className="text-xs font-medium text-text-muted bg-surface-warm border border-border px-2 py-0.5 rounded-full shrink-0 hidden sm:inline">
                        {cat.questions.length}
                      </span>

                      {/* Chevron — rotates when open */}
                      {!isSearching && (
                        <ChevronDown
                          size={18}
                          className={`text-text-muted shrink-0 transition-transform duration-300 ${
                            isCatOpen ? 'rotate-180' : 'rotate-0'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {/* ── Category expand/collapse region (CSS Grid trick) ── */}
                    <div
                      id={`cat-region-${cat.id}`}
                      role="region"
                      aria-labelledby={`cat-btn-${cat.id}`}
                      className={`grid transition-[grid-template-rows] duration-300 ease-out ${
                        isCatOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="border-t border-border-light divide-y divide-border-light">
                          {cat.questions.map((item, qIdx) => {
                            const questionKey = `${cat.id}-${qIdx}`
                            const isQOpen = openQuestions.has(questionKey)

                            return (
                              <div key={questionKey}>
                                {/* ── Question header (inner accordion trigger) ── */}
                                <button
                                  id={`q-btn-${questionKey}`}
                                  aria-expanded={isQOpen}
                                  aria-controls={`q-region-${questionKey}`}
                                  onClick={() => toggleQuestion(questionKey)}
                                  className="w-full flex items-start gap-3 px-5 py-4 md:px-6 text-left cursor-pointer
                                    hover:bg-primary-light/20 transition-colors duration-150
                                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
                                >
                                  {/* Inner chevron */}
                                  <ChevronDown
                                    size={16}
                                    className={`text-primary shrink-0 mt-0.5 transition-transform duration-200 ${
                                      isQOpen ? 'rotate-180' : 'rotate-0'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  {/* Question text */}
                                  <span
                                    className={`text-sm leading-snug transition-colors duration-150 ${
                                      isQOpen
                                        ? 'font-semibold text-text-main'
                                        : 'font-medium text-text-secondary hover:text-text-main'
                                    }`}
                                  >
                                    {/* i18n: faq.question.text */}
                                    {item.q}
                                  </span>
                                </button>

                                {/* ── Answer region (CSS Grid trick) ── */}
                                <div
                                  id={`q-region-${questionKey}`}
                                  role="region"
                                  aria-labelledby={`q-btn-${questionKey}`}
                                  className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                                    isQOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                                  }`}
                                >
                                  <div className="overflow-hidden">
                                    <div className="px-5 md:px-6 pb-4 pl-[2.75rem] md:pl-12">
                                      <div className="bg-primary/10 border-l-2 border-accent rounded-r-lg px-4 py-3">
                                        <p className="text-sm text-text-secondary leading-relaxed">
                                          {/* i18n: faq.answer.text */}
                                          {item.a}
                                        </p>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                </AnimatedSection>
              )
            })}
          </div>
        </section>

        <WaveDivider fromBg="bg-surface" toColorVar="--color-cream" />

        {/* ── CONTACT CTA ───────────────────────────────────────────────── */}
        <section className="bg-cream py-12 md:py-16">
          <div className="container-main max-w-3xl mx-auto">
            <AnimatedSection>
              <div className="bg-surface border border-border rounded-2xl p-6 md:p-8 flex flex-col sm:flex-row items-start sm:items-center gap-6 shadow-soft">
                <div className="w-12 h-12 rounded-xl bg-primary-light flex items-center justify-center shrink-0">
                  <MessageCircle size={22} className="text-primary-dark" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-display font-semibold text-text-main">
                    {t('cta.title')}
                  </p>
                  <p className="text-sm text-text-secondary mt-1 leading-relaxed">
                    {t('cta.subtitle')}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                  <Link
                    href="/portal"
                    className="inline-flex items-center justify-center h-10 min-h-[44px] px-5 bg-primary text-text-inverse text-sm font-medium rounded-lg hover:bg-primary-dark transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    {t('cta.portal')}
                  </Link>
                </div>
              </div>
            </AnimatedSection>
          </div>
        </section>

      </Root>
    </div>
  )
}

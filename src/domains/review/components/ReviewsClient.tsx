'use client'

import React, { useState, useMemo } from 'react'
import { 
  Star, 
  MessageSquare, 
  CheckCircle2, 
  XCircle, 
  Trash2, 
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  Undo2,
  Plus,
  Search,
  ExternalLink
} from 'lucide-react'
import type { ReviewWithDetails } from '@/domains/review/types'
import { Property } from '@/generated/prisma/client'
import { sileo } from 'sileo'
import ImportReviewModal from '@/domains/review/components/ImportReviewModal'
import { useRouter, usePathname } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'

type StatusFilter = 'pending' | 'approved' | 'rejected' | 'all'

interface ReviewsClientProps {
  initialReviews: ReviewWithDetails[]
  properties: Pick<Property, 'id' | 'title'>[]
  /** Counters over the whole scope, not just the page shown. */
  stats: { total: number; pending: number; approved: number; rejected: number }
  /** Current server-side filters (mirrors the URL). */
  filters: { status: StatusFilter; propertyId: string; source: string }
}

const SOURCE_COLORS: Record<string, string> = {
  WEBSITE: 'bg-wash text-text-main border-line',
  AIRBNB: 'bg-orange-500/10 text-orange-400 border-orange-500/30',
  BOOKING: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  MANUAL: 'bg-wash text-text-main border-line',
}

const SOURCE_KEY: Record<string, 'website' | 'airbnb' | 'booking' | 'manual'> = {
  WEBSITE: 'website',
  AIRBNB: 'airbnb',
  BOOKING: 'booking',
  MANUAL: 'manual',
}

export default function ReviewsClient({ initialReviews, properties, stats, filters }: ReviewsClientProps) {
  const t = useTranslations('Dashboard.reviews')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const [reviews, setReviews] = useState<ReviewWithDetails[]>(initialReviews)
  const { status: filterStatus, propertyId: filterProperty, source: filterSource } = filters
  const [isImportModalOpen, setIsImportModalOpen] = useState(false)
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [expandedProperties, setExpandedProperties] = useState<string[]>(() => {
    const pendingPropertyIds = new Set(
      initialReviews
        .filter(r => !r.isPublished && !r.isRejected)
        .map(r => r.propertyId),
    )
    return Array.from(pendingPropertyIds)
  })
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Update reviews list when initial (from server) changes
  const [prevInitialReviews, setPrevInitialReviews] = useState(initialReviews)
  if (initialReviews !== prevInitialReviews) {
    setPrevInitialReviews(initialReviews)
    setReviews(initialReviews)
  }

  // Filters are applied by the server (URL params); changing one goes back to page 1
  function applyFilter(next: Partial<typeof filters>) {
    const merged = { ...filters, ...next }
    const sp = new URLSearchParams()
    if (merged.status !== 'all') sp.set('status', merged.status)
    if (merged.propertyId !== 'all') sp.set('propertyId', merged.propertyId)
    if (merged.source !== 'all') sp.set('source', merged.source)
    const qs = sp.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname)
  }

  // Group by property
  const groupedReviews = useMemo(() => {
    const groups: Record<string, { title: string, reviews: ReviewWithDetails[], id: string }> = {}
    
    // Ensure all properties are represented if needed or just properties with reviews
    reviews.forEach(r => {
      if (!groups[r.propertyId]) {
        groups[r.propertyId] = { title: r.property.title, reviews: [], id: r.propertyId }
      }
      groups[r.propertyId].reviews.push(r)
    })
    
    return Object.values(groups).sort((a, b) => a.title.localeCompare(b.title))
  }, [reviews])

  // Auto-expand properties with pending reviews
  const [prevGroupedReviews, setPrevGroupedReviews] = useState(groupedReviews)
  if (groupedReviews !== prevGroupedReviews) {
    setPrevGroupedReviews(groupedReviews)
    const propertyIdsToExpand = groupedReviews
      .filter(g => g.reviews.some(r => !r.isPublished && !r.isRejected))
      .map(g => g.id)
    if (propertyIdsToExpand.length > 0) {
      setExpandedProperties(Array.from(new Set([...expandedProperties, ...propertyIdsToExpand])))
    }
  }

  const toggleProperty = (id: string) => {
    setExpandedProperties(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    )
  }

  const handleAction = async (id: string, action: string, data?: { ownerReply?: string }) => {
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/reviews/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...data }),
      })

      const result = await res.json()
      if (result.error) throw new Error(result.error)

      // Update local state
      setReviews(prev => prev.map(r => r.id === id ? { ...r, ...result.data } : r))
      
      router.refresh() // re-read the page and the stat cards

      if (action === 'reply') {
        setReplyingTo(null)
        setReplyText('')
      }

      sileo.success({ 
        title: action === 'approve' ? t('toastApproved') : 
               action === 'reject' ? t('toastRejected') : 
               action === 'reply' ? t('toastReply') : t('toastUpdated'),
        description: t('toastSavedDesc')
      })
    } catch (error) {
      sileo.error({ 
        title: t('toastErrorTitle'),
        description: error instanceof Error ? error.message : t('toastErrorDesc') 
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const getAvatarColor = (name: string, index: number) => {
    const colors = ['bg-blue-500/15 text-blue-400', 'bg-emerald-500/15 text-emerald-400', 'bg-purple-500/15 text-purple-400', 'bg-rose-500/15 text-rose-400', 'bg-amber-500/15 text-amber-400']
    return colors[index % colors.length]
  }

  const formatDate = (date: Date | string) => {
    return new Date(date).toLocaleDateString(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
  }

  return (
    <div className="space-y-8 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-text-main tracking-tight">{t('title')}</h1>
          <p className="text-text-muted mt-1">{t('subtitle')}</p>
        </div>
        <button 
          onClick={() => setIsImportModalOpen(true)}
          className="flex items-center justify-center gap-2 px-4 py-2 bg-primary text-background rounded-lg hover:bg-primary/90 transition-all font-semibold shadow-sm"
        >
          <Plus size={18} />
          {t('importButton')}
        </button>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCardSimple title={t('statTotal')} value={stats.total} icon={<Star size={20} />} color="blue" />
        <StatCardSimple title={t('statPending')} value={stats.pending} icon={<Calendar size={20} />} color="orange" badge={stats.pending > 0} />
        <StatCardSimple title={t('statApproved')} value={stats.approved} icon={<CheckCircle2 size={20} />} color="emerald" />
        <StatCardSimple title={t('statRejected')} value={stats.rejected} icon={<XCircle size={20} />} color="rose" />
      </div>

      {/* Actions Row (Filters) */}
      <div className="bg-surface p-4 rounded-xl shadow-sm border border-line flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'pending', 'approved', 'rejected'] as const).map((s) => (
            <button
              key={s}
              onClick={() => applyFilter({ status: s })}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all ${
                filterStatus === s 
                ? 'bg-primary text-background' 
                : 'bg-wash text-text-main hover:bg-wash-strong'
              }`}
            >
              {s === 'all' ? t('filterAll') : s === 'pending' ? t('filterPending') : s === 'approved' ? t('filterApproved') : t('filterRejected')}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3">
          <div className="w-full sm:w-auto">
            <select 
              value={filterProperty}
              onChange={(e) => applyFilter({ propertyId: e.target.value })}
              className="w-full px-3 py-1.5 bg-wash border border-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="all">{t('allProperties')}</option>
              {properties.map(p => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-auto">
            <select 
              value={filterSource}
              onChange={(e) => applyFilter({ source: e.target.value })}
              className="w-full px-3 py-1.5 bg-wash border border-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="all">{t('allSources')}</option>
              <option value="WEBSITE">{t('sourceWebsitePlural')}</option>
              <option value="AIRBNB">Airbnb</option>
              <option value="BOOKING">Booking.com</option>
              <option value="MANUAL">{t('sourceManualPlural')}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Reviews List */}
      <div className="space-y-4">
        {groupedReviews.length === 0 ? (
          <div className="bg-surface rounded-xl p-12 text-center border border-line">
            <div className="w-16 h-16 bg-wash rounded-full flex items-center justify-center mx-auto mb-4">
              <Star size={32} className="text-text-muted" />
            </div>
            <h3 className="text-lg font-semibold text-text-main">{t('emptyTitle')}</h3>
            <p className="text-text-muted mt-2 max-w-md mx-auto">
              {t('emptyDesc')}
            </p>
          </div>
        ) : (
          groupedReviews.map((group) => (
            <div key={group.id} className="bg-surface rounded-xl shadow-sm border border-line overflow-hidden">
              {/* Property Header */}
              <button 
                onClick={() => toggleProperty(group.id)}
                className="w-full flex items-center justify-between gap-3 p-4 hover:bg-wash transition-colors text-left"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="p-2 bg-primary/10 text-primary rounded-lg shrink-0">
                    <Building2 size={20} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="break-words font-medium text-text-main">{group.title}</h3>
                    <p className="text-xs text-text-muted">
                      {t('summary', { count: group.reviews.length, avg: (group.reviews.reduce((acc, r) => acc + r.rating, 0) / group.reviews.length).toFixed(1) })}
                    </p>
                  </div>
                </div>
                {expandedProperties.includes(group.id) ? <ChevronUp size={20} className="shrink-0 text-text-muted" /> : <ChevronDown size={20} className="shrink-0 text-text-muted" />}
              </button>

              {/* Property Reviews List */}
              {expandedProperties.includes(group.id) && (
                <div className="p-4 border-t border-line space-y-4 bg-wash">
                  {group.reviews.map((review, idx) => (
                    <div key={review.id} className="min-w-0 rounded-xl border border-line bg-surface p-4 shadow-sm transition-colors hover:border-line sm:p-5">
                      <div className="flex items-start justify-between gap-3 sm:gap-4">
                        <div className="flex min-w-0 flex-1 gap-3 sm:gap-4">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center font-medium text-sm shrink-0 ${getAvatarColor(review.guestName, idx)}`}>
                            {review.guestName.charAt(0)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="break-words font-medium text-text-main">{review.guestName}</h4>
                              {review.source !== 'WEBSITE' && (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${SOURCE_COLORS[review.source]}`}>
                                  {SOURCE_KEY[review.source] ? t(`sources.${SOURCE_KEY[review.source]}`) : review.source}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-3 text-xs text-text-muted mt-0.5">
                              <div className="flex items-center">
                                {Array.from({ length: 5 }).map((_, i) => (
                                  <Star 
                                    key={i} 
                                    size={12} 
                                    className={i < review.rating ? 'fill-amber-400 text-amber-400' : 'text-text-muted'} 
                                  />
                                ))}
                              </div>
                              <span>{formatDate(review.stayDate || review.createdAt)}</span>
                            </div>
                          </div>
                        </div>

                        {/* Status Check for side badge */}
                        <div className="flex shrink-0 flex-col items-end gap-2">
                          {!review.isPublished && !review.isRejected ? (
                            <span className="px-2 py-0.5 bg-orange-500/15 text-orange-400 text-[10px] font-bold rounded-full">{t('pending')}</span>
                          ) : review.isPublished ? (
                            <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-400 text-[10px] font-bold rounded-full">{t('approved')}</span>
                          ) : (
                            <span className="px-2 py-0.5 bg-rose-500/15 text-rose-400 text-[10px] font-bold rounded-full">{t('rejected')}</span>
                          )}
                          {review.sourceUrl && (
                            <a 
                              href={review.sourceUrl} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="text-primary hover:text-text-main flex items-center gap-1 text-[10px] font-medium"
                            >
                              {t('viewOriginal')} <ExternalLink size={10} />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 break-words text-sm italic leading-relaxed text-text-main">
                        &quot;{review.comment}&quot;
                      </div>

                      {/* Owner Reply */}
                      {review.ownerReply && (
                        <div className="mt-4 p-4 bg-wash rounded-lg border-l-4 border-primary">
                          <div className="flex items-center gap-2 mb-1">
                            <MessageSquare size={14} className="text-primary" />
                            <span className="text-xs font-bold text-text-main">{t('yourReply')}</span>
                          </div>
                          <p className="text-sm text-text-main italic">&quot;{review.ownerReply}&quot;</p>
                        </div>
                      )}

                      {/* Reply Form */}
                      {replyingTo === review.id && (
                        <div className="mt-4 space-y-3">
                          <textarea
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={t('replyPlaceholder')}
                            className="w-full p-4 text-sm bg-surface border border-line rounded-lg focus:ring-2 focus:ring-primary focus:outline-none min-h-[100px]"
                          />
                          <div className="flex justify-end gap-2">
                            <button 
                              onClick={() => setReplyingTo(null)}
                              className="px-4 py-1.5 text-sm font-medium text-text-main hover:text-text-main"
                            >
                              {tCommon('cancel')}
                            </button>
                            <button 
                              onClick={() => handleAction(review.id, 'reply', { ownerReply: replyText })}
                              disabled={!replyText.trim() || isSubmitting}
                              className="px-4 py-1.5 bg-primary text-background text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-50"
                            >
                              {t('publishReply')}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Actions */}
                      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                        {!review.isPublished && !review.isRejected ? (
                          <>
                            <button 
                              onClick={() => handleAction(review.id, 'approve')}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 text-emerald-400 rounded-lg hover:bg-emerald-500/15 transition-all text-xs font-bold"
                            >
                              <CheckCircle2 size={14} /> {t('approve')}
                            </button>
                            <button 
                              onClick={() => handleAction(review.id, 'reject')}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/10 text-rose-400 rounded-lg hover:bg-rose-500/15 transition-all text-xs font-bold"
                            >
                              <XCircle size={14} /> {t('reject')}
                            </button>
                          </>
                        ) : review.isPublished ? (
                          <button 
                            onClick={() => handleAction(review.id, 'toggle')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-wash text-text-main rounded-lg hover:bg-wash-strong transition-all text-xs font-bold"
                          >
                            <Undo2 size={14} /> {t('cancelApproval')}
                          </button>
                        ) : (
                          <>
                            <button 
                              onClick={() => handleAction(review.id, 'approve')}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 text-emerald-400 rounded-lg hover:bg-emerald-500/15 transition-all text-xs font-bold"
                            >
                              <CheckCircle2 size={14} /> {t('reapprove')}
                            </button>
                            {/* In theory we could add a DELETE here but the request says toggle/approve/reject/reply */}
                          </>
                        )}
                        
                        {!replyingTo && (
                          <button 
                            onClick={() => {
                              setReplyingTo(review.id)
                              setReplyText(review.ownerReply || '')
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-primary hover:bg-primary/10 rounded-lg transition-all text-xs font-bold ml-auto"
                          >
                            <MessageSquare size={14} /> {review.ownerReply ? t('editReply') : t('reply')}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <ImportReviewModal 
        isOpen={isImportModalOpen} 
        onClose={() => setIsImportModalOpen(false)}
        properties={properties}
        onSuccess={() => {
          setIsImportModalOpen(false)
          router.refresh() // Refresh server data
        }}
      />
    </div>
  )
}

function StatCardSimple({ title, value, icon, color, badge }: { title: string, value: number | string, icon: React.ReactNode, color: string, badge?: boolean }) {
  const colorMap: Record<string, string> = {
    blue: 'bg-blue-500/10 text-blue-400',
    orange: 'bg-orange-500/10 text-orange-400',
    emerald: 'bg-emerald-500/10 text-emerald-400',
    rose: 'bg-rose-500/10 text-rose-400',
  }

  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface p-3 sm:p-6 shadow-sm flex items-center gap-2.5 sm:gap-4 relative overflow-hidden group">
      <div className={`rounded-lg p-2 sm:rounded-xl sm:p-3 ${colorMap[color]} shrink-0 transition-transform group-hover:scale-110`}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="break-words text-[10px] font-medium uppercase leading-tight tracking-wider text-text-muted sm:text-xs">{title}</p>
        <div className="flex items-center gap-2">
          <h3 className="text-xl font-medium text-text-main sm:text-2xl">{value}</h3>
          {badge && <span className="flex h-2 w-2 shrink-0 rounded-full bg-primary animate-pulse"></span>}
        </div>
      </div>
    </div>
  )
}

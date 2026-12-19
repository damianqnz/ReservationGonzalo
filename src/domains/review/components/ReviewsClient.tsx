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
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'

interface ReviewsClientProps {
  initialReviews: ReviewWithDetails[]
  properties: Pick<Property, 'id' | 'title'>[]
}

const SOURCE_COLORS: Record<string, string> = {
  WEBSITE: 'bg-white/5 text-text-main border-white/10',
  AIRBNB: 'bg-orange-500/10 text-orange-400 border-orange-500/30',
  BOOKING: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  MANUAL: 'bg-white/5 text-text-main border-white/10',
}

const SOURCE_KEY: Record<string, 'website' | 'airbnb' | 'booking' | 'manual'> = {
  WEBSITE: 'website',
  AIRBNB: 'airbnb',
  BOOKING: 'booking',
  MANUAL: 'manual',
}

export default function ReviewsClient({ initialReviews, properties }: ReviewsClientProps) {
  const t = useTranslations('Dashboard.reviews')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const router = useRouter()
  const [reviews, setReviews] = useState<ReviewWithDetails[]>(initialReviews)
  const [filterStatus, setFilterStatus] = useState<'pending' | 'approved' | 'rejected' | 'all'>('all')
  const [filterProperty, setFilterProperty] = useState<string>('all')
  const [filterSource, setFilterSource] = useState<string>('all')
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

  // Stats calculation
  const stats = useMemo(() => ({
    total: reviews.length,
    pending: reviews.filter(r => !r.isPublished && !r.isRejected).length,
    approved: reviews.filter(r => r.isPublished).length,
    rejected: reviews.filter(r => r.isRejected).length,
  }), [reviews])

  // Filter logic
  const filteredReviews = useMemo(() => {
    return reviews.filter(r => {
      const matchStatus = 
        filterStatus === 'all' || 
        (filterStatus === 'pending' && !r.isPublished && !r.isRejected) ||
        (filterStatus === 'approved' && r.isPublished) ||
        (filterStatus === 'rejected' && r.isRejected)
      const matchProperty = filterProperty === 'all' || r.propertyId === filterProperty
      const matchSource = filterSource === 'all' || r.source === filterSource
      return matchStatus && matchProperty && matchSource
    })
  }, [reviews, filterStatus, filterProperty, filterSource])

  // Group by property
  const groupedReviews = useMemo(() => {
    const groups: Record<string, { title: string, reviews: ReviewWithDetails[], id: string }> = {}
    
    // Ensure all properties are represented if needed or just properties with reviews
    filteredReviews.forEach(r => {
      if (!groups[r.propertyId]) {
        groups[r.propertyId] = { title: r.property.title, reviews: [], id: r.propertyId }
      }
      groups[r.propertyId].reviews.push(r)
    })
    
    return Object.values(groups).sort((a, b) => a.title.localeCompare(b.title))
  }, [filteredReviews])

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
      <div className="bg-surface p-4 rounded-xl shadow-sm border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'pending', 'approved', 'rejected'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setFilterStatus(s)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all ${
                filterStatus === s 
                ? 'bg-primary text-background' 
                : 'bg-white/5 text-text-main hover:bg-white/10'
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
              onChange={(e) => setFilterProperty(e.target.value)}
              className="w-full px-3 py-1.5 bg-white/5 border border-white/10 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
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
              onChange={(e) => setFilterSource(e.target.value)}
              className="w-full px-3 py-1.5 bg-white/5 border border-white/10 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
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
          <div className="bg-surface rounded-xl p-12 text-center border border-white/10">
            <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4">
              <Star size={32} className="text-text-muted" />
            </div>
            <h3 className="text-lg font-semibold text-text-main">{t('emptyTitle')}</h3>
            <p className="text-text-muted mt-2 max-w-md mx-auto">
              {t('emptyDesc')}
            </p>
          </div>
        ) : (
          groupedReviews.map((group) => (
            <div key={group.id} className="bg-surface rounded-xl shadow-sm border border-white/10 overflow-hidden">
              {/* Property Header */}
              <button 
                onClick={() => toggleProperty(group.id)}
                className="w-full flex items-center justify-between p-4 hover:bg-white/5 transition-all text-left"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-primary/10 text-primary rounded-lg">
                    <Building2 size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-text-main">{group.title}</h3>
                    <p className="text-xs text-text-muted">
                      {t('summary', { count: group.reviews.length, avg: (group.reviews.reduce((acc, r) => acc + r.rating, 0) / group.reviews.length).toFixed(1) })}
                    </p>
                  </div>
                </div>
                {expandedProperties.includes(group.id) ? <ChevronUp size={20} className="text-text-muted" /> : <ChevronDown size={20} className="text-text-muted" />}
              </button>

              {/* Property Reviews List */}
              {expandedProperties.includes(group.id) && (
                <div className="p-4 border-t border-white/10 space-y-4 bg-white/5">
                  {group.reviews.map((review, idx) => (
                    <div key={review.id} className="bg-surface p-5 rounded-xl border border-white/10 shadow-sm transition-all hover:border-white/20">
                      <div className="flex justify-between items-start gap-4">
                        <div className="flex gap-4">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${getAvatarColor(review.guestName, idx)}`}>
                            {review.guestName.charAt(0)}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-bold text-text-main">{review.guestName}</h4>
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
                        <div className="flex flex-col items-end gap-2">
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

                      <div className="mt-4 text-text-main text-sm italic leading-relaxed">
                        &quot;{review.comment}&quot;
                      </div>

                      {/* Owner Reply */}
                      {review.ownerReply && (
                        <div className="mt-4 p-4 bg-white/5 rounded-lg border-l-4 border-primary">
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
                            className="w-full p-4 text-sm bg-surface border border-white/20 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none min-h-[100px]"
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
                      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-white/10 pt-4">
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
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 text-text-main rounded-lg hover:bg-white/10 transition-all text-xs font-bold"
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
    <div className="bg-surface p-6 rounded-xl border border-white/10 shadow-sm flex items-center gap-4 relative overflow-hidden group">
      <div className={`p-3 rounded-xl ${colorMap[color]} shrink-0 group-hover:scale-110 transition-transform`}>
        {icon}
      </div>
      <div>
        <p className="text-xs font-bold text-text-muted uppercase tracking-wider">{title}</p>
        <div className="flex items-center gap-2">
          <h3 className="text-2xl font-black text-text-main">{value}</h3>
          {badge && <span className="flex h-2 w-2 rounded-full bg-orange-600 animate-pulse"></span>}
        </div>
      </div>
    </div>
  )
}

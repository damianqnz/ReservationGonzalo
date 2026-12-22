'use client'

import React, { useState } from 'react'
import { X, Star, AlertCircle } from 'lucide-react'
import { sileo } from 'sileo'
import { useTranslations } from 'next-intl'

interface Property {
  id: string
  title: string
}

interface ImportReviewModalProps {
  isOpen: boolean
  onClose: () => void
  properties: Property[]
  onSuccess: () => void
}

type ReviewSource = 'AIRBNB' | 'BOOKING' | 'MANUAL'

const SOURCES: { id: ReviewSource; labelKey: string }[] = [
  { id: 'AIRBNB', labelKey: 'Airbnb' },
  { id: 'BOOKING', labelKey: 'Booking.com' },
  { id: 'MANUAL', labelKey: 'sourceManualOpt' },
]

/**
 * Modal to manually import reviews from external sources.
 */
export default function ImportReviewModal({ isOpen, onClose, properties, onSuccess }: ImportReviewModalProps) {
  const t = useTranslations('Dashboard.reviews.importModal')
  const tCommon = useTranslations('Dashboard.common')
  const [formData, setFormData] = useState({
    propertyId: '',
    source: 'AIRBNB' as ReviewSource,
    guestName: '',
    rating: 5,
    comment: '',
    stayDate: '',
    sourceUrl: '',
  })
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (!isOpen) return null

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    
    if (!formData.propertyId || !formData.guestName || !formData.comment) {
      sileo.error({ 
        title: t('requiredTitle'), 
        description: t('requiredDesc') 
      })
      return
    }

    setIsSubmitting(true)
    try {
      const res = await fetch('/api/reviews/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      const data = await res.json()
      if (data.error) {
        throw new Error(typeof data.error === 'string' ? data.error : t('importErrorFallback'))
      }

      sileo.success({ 
        title: t('successTitle'), 
        description: t('successDesc') 
      })
      
      // Reset form
      setFormData({
        propertyId: '',
        source: 'AIRBNB',
        guestName: '',
        rating: 5,
        comment: '',
        stayDate: '',
        sourceUrl: '',
      })
      
      onSuccess()
    } catch (error) {
      sileo.error({ 
        title: t('errorTitle'), 
        description: (error instanceof Error && error.message) || t('errorDesc') 
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-surface w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-surface sticky top-0 z-10">
          <div>
            <h2 className="text-xl font-bold text-text-main">{t('title')}</h2>
            <p className="text-sm text-text-muted">{t('subtitle')}</p>
          </div>
          <button 
            onClick={onClose} 
            className="p-2 hover:bg-wash rounded-lg transition-all"
            aria-label={tCommon('close')}
          >
            <X size={20} className="text-text-muted" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Warning Banner */}
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex gap-3">
            <AlertCircle className="text-amber-400 shrink-0 mt-0.5" size={20} />
            <p className="text-sm text-amber-300 leading-relaxed">
              <strong>{t('warningLabel')}</strong> {t('warningText')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Property */}
            <div className="space-y-1.5">
              <label htmlFor="importreviewmodal-1" className="text-sm font-semibold text-text-main flex items-center gap-1">
                {t('propertyLabel')} <span className="text-red-400">*</span>
              </label>
              <select id="importreviewmodal-1" 
                required
                value={formData.propertyId}
                onChange={(e) => setFormData({ ...formData, propertyId: e.target.value })}
                className="w-full px-4 py-2 bg-wash border border-line rounded-xl focus:ring-2 focus:ring-primary focus:bg-surface outline-none transition-all"
              >
                <option value="">{t('selectProperty')}</option>
                {properties.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </div>

            {/* Source */}
            <div className="space-y-1.5">
              <label htmlFor="importreviewmodal-2" className="text-sm font-semibold text-text-main flex items-center gap-1">
                {t('sourceLabel')} <span className="text-red-400">*</span>
              </label>
              <select id="importreviewmodal-2" 
                required
                value={formData.source}
                onChange={(e) => setFormData({ ...formData, source: e.target.value as ReviewSource })}
                className="w-full px-4 py-2 bg-wash border border-line rounded-xl focus:ring-2 focus:ring-primary focus:bg-surface outline-none transition-all"
              >
                {SOURCES.map(s => <option key={s.id} value={s.id}>{s.labelKey === 'Airbnb' ? 'Airbnb' : s.labelKey === 'Booking.com' ? 'Booking.com' : t(s.labelKey)}</option>)}
              </select>
            </div>

            {/* Guest Name */}
            <div className="space-y-1.5">
              <label htmlFor="importreviewmodal-3" className="text-sm font-semibold text-text-main flex items-center gap-1">
                {t('guestNameLabel')} <span className="text-red-400">*</span>
              </label>
              <input id="importreviewmodal-3" 
                type="text"
                required
                placeholder={t('guestNamePlaceholder')}
                value={formData.guestName}
                onChange={(e) => setFormData({ ...formData, guestName: e.target.value })}
                className="w-full px-4 py-2 bg-wash border border-line rounded-xl focus:ring-2 focus:ring-primary focus:bg-surface outline-none transition-all"
              />
            </div>

            {/* Rating */}
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-text-main flex items-center gap-1">
                {t('ratingLabel')} <span className="text-red-400">*</span>
              </label>
              <div className="flex items-center gap-2 px-1 py-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setFormData({ ...formData, rating: star })}
                    className="focus:outline-none transition-transform hover:scale-110 active:scale-95"
                  >
                    <Star 
                      size={28} 
                      className={star <= formData.rating ? 'fill-amber-400 text-amber-400' : 'text-text-muted'} 
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Comment */}
          <div className="space-y-1.5">
            <label htmlFor="importreviewmodal-4" className="text-sm font-semibold text-text-main flex items-center gap-1">
              {t('commentLabel')} <span className="text-red-400">*</span>
            </label>
            <textarea id="importreviewmodal-4" 
              required
              rows={4}
              placeholder={t('commentPlaceholder')}
              value={formData.comment}
              onChange={(e) => setFormData({ ...formData, comment: e.target.value })}
              className="w-full px-4 py-3 bg-wash border border-line rounded-xl focus:ring-2 focus:ring-primary focus:bg-surface outline-none transition-all resize-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Stay Date */}
            <div className="space-y-1.5">
              <label htmlFor="importreviewmodal-5" className="text-sm font-semibold text-text-main">{t('stayDateLabel')}</label>
              <input id="importreviewmodal-5" 
                type="date"
                value={formData.stayDate}
                onChange={(e) => setFormData({ ...formData, stayDate: e.target.value })}
                className="w-full px-4 py-2 bg-wash border border-line rounded-xl focus:ring-2 focus:ring-primary focus:bg-surface outline-none transition-all"
              />
            </div>

            {/* Original Link */}
            <div className="space-y-1.5">
              <label htmlFor="importreviewmodal-6" className="text-sm font-semibold text-text-main">{t('sourceUrlLabel')}</label>
              <input id="importreviewmodal-6" 
                type="url"
                placeholder="https://airbnb.com/rooms/..."
                value={formData.sourceUrl}
                onChange={(e) => setFormData({ ...formData, sourceUrl: e.target.value })}
                className="w-full px-4 py-2 bg-wash border border-line rounded-xl focus:ring-2 focus:ring-primary focus:bg-surface outline-none transition-all"
              />
              <p className="text-[10px] text-text-muted mt-1 pl-1">{t('sourceUrlHint')}</p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-wash border-t border-line flex items-center justify-end gap-3 sticky bottom-0 z-10">
          <button 
            type="button"
            onClick={onClose}
            className="px-6 py-2 text-sm font-bold text-text-main hover:text-text-main transition-all"
          >
            {tCommon('cancel')}
          </button>
          <button 
            type="submit"
            onClick={() => handleSubmit()}
            disabled={isSubmitting}
            className="px-6 py-2.5 bg-primary text-background text-sm font-bold rounded-xl hover:opacity-90 transition-all shadow-md active:scale-95 disabled:opacity-50 disabled:active:scale-100"
          >
            {isSubmitting ? t('importing') : t('importButton')}
          </button>
        </div>
      </div>
    </div>
  )
}

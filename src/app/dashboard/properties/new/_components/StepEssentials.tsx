'use client'

import { useTranslations } from 'next-intl'
import { FileText, Users } from 'lucide-react'
import { Field, WizardCard, inputClass, selectClass, textareaClass } from './Field'
import type { DraftStepProps } from './types'

const PROPERTY_TYPE_OPTIONS = [
  { value: 'APARTMENT', key: 'typeApartment' },
  { value: 'HOUSE', key: 'typeHouse' },
  { value: 'VILLA', key: 'typeVilla' },
  { value: 'STUDIO', key: 'typeStudio' },
  { value: 'ROOM', key: 'typeRoom' },
] as const

export default function StepEssentials({
  form,
  errors,
  setField,
  setSlugManual,
  slugLocked,
}: DraftStepProps & {
  setSlugManual: (manual: boolean) => void
  slugLocked: boolean
}) {
  const t = useTranslations('Dashboard.newProperty')
  const tError = (field: keyof typeof errors) =>
    errors[field] ? t(`errors.${errors[field]}`) : undefined

  return (
    <div className="space-y-5 min-w-0">
      <WizardCard title={t('cardBasic')} icon={FileText}>
        <Field
          htmlFor="new-property-title"
          label={t('titleLabel')}
          required
          error={tError('title')}
        >
          <input
            id="new-property-title"
            className={inputClass}
            placeholder={t('titlePlaceholder')}
            value={form.title}
            aria-invalid={Boolean(errors.title)}
            onChange={(e) => setField('title', e.target.value)}
          />
        </Field>

        <Field
          htmlFor="new-property-slug"
          label={t('slugLabel')}
          required
          error={tError('slug')}
          hint={slugLocked ? t('lockedField') : undefined}
        >
          <input
            id="new-property-slug"
            className={inputClass}
            placeholder={t('slugPlaceholder')}
            value={form.slug}
            disabled={slugLocked}
            aria-invalid={Boolean(errors.slug)}
            onChange={(e) => {
              setSlugManual(true)
              setField('slug', e.target.value)
            }}
          />
        </Field>

        <Field
          htmlFor="new-property-description"
          label={t('descriptionLabel')}
          required
          error={tError('description')}
        >
          <textarea
            id="new-property-description"
            className={textareaClass}
            rows={4}
            placeholder={t('descriptionPlaceholder')}
            value={form.description}
            aria-invalid={Boolean(errors.description)}
            onChange={(e) => setField('description', e.target.value)}
          />
        </Field>

        <Field htmlFor="new-property-type" label={t('typeLabel')} error={tError('type')}>
          <select
            id="new-property-type"
            className={selectClass}
            value={form.type}
            onChange={(e) => setField('type', e.target.value)}
          >
            {PROPERTY_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.key)}
              </option>
            ))}
          </select>
        </Field>
      </WizardCard>

      <WizardCard title={t('detailsTitle')} icon={Users}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 [&>*]:min-w-0">
          <Field
            htmlFor="new-property-max-guests"
            label={t('maxGuestsLabel')}
            required
            error={tError('maxGuests')}
          >
            <input
              id="new-property-max-guests"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={1}
              value={form.maxGuests}
              aria-invalid={Boolean(errors.maxGuests)}
              onChange={(e) => setField('maxGuests', e.target.value)}
            />
          </Field>
          <Field
            htmlFor="new-property-bedrooms"
            label={t('bedroomsLabel')}
            error={tError('bedrooms')}
          >
            <input
              id="new-property-bedrooms"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={0}
              value={form.bedrooms}
              aria-invalid={Boolean(errors.bedrooms)}
              onChange={(e) => setField('bedrooms', e.target.value)}
            />
          </Field>
          <Field
            htmlFor="new-property-bathrooms"
            label={t('bathroomsLabel')}
            error={tError('bathrooms')}
          >
            <input
              id="new-property-bathrooms"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={0}
              value={form.bathrooms}
              aria-invalid={Boolean(errors.bathrooms)}
              onChange={(e) => setField('bathrooms', e.target.value)}
            />
          </Field>
          <Field htmlFor="new-property-beds" label={t('bedsLabel')} error={tError('beds')}>
            <input
              id="new-property-beds"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={1}
              value={form.beds}
              aria-invalid={Boolean(errors.beds)}
              onChange={(e) => setField('beds', e.target.value)}
            />
          </Field>
        </div>

        <div className="sm:max-w-[220px] min-w-0">
          <Field htmlFor="new-property-area" label={t('areaLabel')} error={tError('area')}>
            <input
              id="new-property-area"
              className={inputClass}
              type="number"
              inputMode="decimal"
              min={1}
              value={form.area}
              placeholder="0"
              aria-invalid={Boolean(errors.area)}
              onChange={(e) => setField('area', e.target.value)}
            />
          </Field>
        </div>
      </WizardCard>
    </div>
  )
}

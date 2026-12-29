'use client'

import { useTranslations } from 'next-intl'
import { Coins, ScrollText } from 'lucide-react'
import { Field, WizardCard, inputClass, selectClass, textareaClass } from './Field'
import type { DraftStepProps } from './types'

export default function StepPriceRules({ form, errors, setField }: DraftStepProps) {
  const t = useTranslations('Dashboard.newProperty')
  const tError = (field: keyof typeof errors) =>
    errors[field] ? t(`errors.${errors[field]}`) : undefined

  return (
    <div className="space-y-5 min-w-0">
      <WizardCard title={t('pricingTitle')} icon={Coins}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 [&>*]:min-w-0">
          <Field
            htmlFor="new-property-price"
            label={t('priceLabel')}
            required
            error={tError('pricePerNight')}
          >
            <input
              id="new-property-price"
              className={inputClass}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={form.pricePerNight}
              aria-invalid={Boolean(errors.pricePerNight)}
              onChange={(e) => setField('pricePerNight', e.target.value)}
            />
          </Field>
          <Field
            htmlFor="new-property-cleaning"
            label={t('cleaningLabel')}
            error={tError('cleaningFee')}
          >
            <input
              id="new-property-cleaning"
              className={inputClass}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={form.cleaningFee}
              aria-invalid={Boolean(errors.cleaningFee)}
              onChange={(e) => setField('cleaningFee', e.target.value)}
            />
          </Field>
          <Field
            htmlFor="new-property-deposit"
            label={t('depositLabel')}
            error={tError('securityDeposit')}
          >
            <input
              id="new-property-deposit"
              className={inputClass}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={form.securityDeposit}
              aria-invalid={Boolean(errors.securityDeposit)}
              onChange={(e) => setField('securityDeposit', e.target.value)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field htmlFor="new-property-check-in" label={t('checkIn')}>
            <input
              id="new-property-check-in"
              className={inputClass}
              type="time"
              value={form.checkInTime}
              onChange={(e) => setField('checkInTime', e.target.value)}
            />
          </Field>
          <Field htmlFor="new-property-check-out" label={t('checkOut')}>
            <input
              id="new-property-check-out"
              className={inputClass}
              type="time"
              value={form.checkOutTime}
              onChange={(e) => setField('checkOutTime', e.target.value)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field
            htmlFor="new-property-min-nights"
            label={t('minNightsLabel')}
            error={tError('minNights')}
          >
            <input
              id="new-property-min-nights"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={1}
              value={form.minNights}
              aria-invalid={Boolean(errors.minNights)}
              onChange={(e) => setField('minNights', e.target.value)}
            />
          </Field>
          <Field
            htmlFor="new-property-max-nights"
            label={t('maxNightsLabel')}
            error={tError('maxNights')}
          >
            <input
              id="new-property-max-nights"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={1}
              value={form.maxNights}
              aria-invalid={Boolean(errors.maxNights)}
              onChange={(e) => setField('maxNights', e.target.value)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field
            htmlFor="new-property-cancellation-policy"
            label={t('policyLabel')}
            error={tError('cancellationPolicy')}
          >
            <select
              id="new-property-cancellation-policy"
              className={selectClass}
              value={form.cancellationPolicy}
              onChange={(e) => setField('cancellationPolicy', e.target.value)}
            >
              <option value="FLEXIBLE">{t('policyFlexible')}</option>
              <option value="MODERATE">{t('policyModerate')}</option>
              <option value="STRICT">{t('policyStrict')}</option>
            </select>
          </Field>
          <Field
            htmlFor="new-property-cancellation-days"
            label={t('cancellationDaysLabel')}
            error={tError('cancellationDays')}
          >
            <input
              id="new-property-cancellation-days"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={0}
              value={form.cancellationDays}
              aria-invalid={Boolean(errors.cancellationDays)}
              onChange={(e) => setField('cancellationDays', e.target.value)}
            />
          </Field>
        </div>
      </WizardCard>

      <WizardCard title={t('rulesTitle')} icon={ScrollText}>
        <Field
          htmlFor="new-property-parking"
          label={t('parkingLabel')}
          error={tError('parkingInfo')}
        >
          <textarea
            id="new-property-parking"
            className={textareaClass}
            rows={2}
            placeholder={t('parkingPlaceholder')}
            value={form.parkingInfo}
            onChange={(e) => setField('parkingInfo', e.target.value)}
          />
        </Field>
        <Field
          htmlFor="new-property-extra-services"
          label={t('extraServicesLabel')}
          error={tError('extraServices')}
        >
          <textarea
            id="new-property-extra-services"
            className={textareaClass}
            rows={2}
            placeholder={t('extraServicesPlaceholder')}
            value={form.extraServices}
            onChange={(e) => setField('extraServices', e.target.value)}
          />
        </Field>
        <Field
          htmlFor="new-property-house-rules"
          label={t('houseRulesLabel')}
          error={tError('houseRules')}
        >
          <textarea
            id="new-property-house-rules"
            className={textareaClass}
            rows={3}
            placeholder={t('houseRulesPlaceholder')}
            value={form.houseRules}
            onChange={(e) => setField('houseRules', e.target.value)}
          />
        </Field>
      </WizardCard>
    </div>
  )
}

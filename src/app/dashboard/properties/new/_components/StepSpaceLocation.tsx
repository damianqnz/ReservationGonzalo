'use client'

import { useTranslations } from 'next-intl'
import { BedDouble, Home, MapPin, MessageSquare, User } from 'lucide-react'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'
import BedPicker from '@/domains/room/components/BedPicker'
import ServicesChecklist from '@/domains/room/components/ServicesChecklist'
import { Field, WizardCard, inputClass, selectClass, textareaClass } from './Field'
import type { DraftStepProps } from './types'
import type { PropertySpaceConfig } from '@/domains/property/lib/propertyDraft'

export default function StepSpaceLocation({
  form,
  errors,
  setField,
  spaceConfig,
  setSpaceConfig,
  hasRoomsLocked,
}: DraftStepProps & {
  spaceConfig: PropertySpaceConfig
  setSpaceConfig: React.Dispatch<React.SetStateAction<PropertySpaceConfig>>
  hasRoomsLocked: boolean
}) {
  const t = useTranslations('Dashboard.newProperty')
  const tCommon = useTranslations('Dashboard.common')
  const tError = (field: keyof typeof errors) =>
    errors[field] ? t(`errors.${errors[field]}`) : undefined

  return (
    <div className="space-y-5 min-w-0">
      <WizardCard title={t('locationTitle')} icon={MapPin}>
        <Field
          htmlFor="new-property-address"
          label={t('addressLabel')}
          required
          error={tError('address')}
        >
          <input
            id="new-property-address"
            className={inputClass}
            placeholder={t('addressPlaceholder')}
            value={form.address}
            aria-invalid={Boolean(errors.address)}
            onChange={(e) => setField('address', e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field
            htmlFor="new-property-city"
            label={t('cityLabel')}
            required
            error={tError('city')}
          >
            <input
              id="new-property-city"
              className={inputClass}
              placeholder={t('cityPlaceholder')}
              value={form.city}
              aria-invalid={Boolean(errors.city)}
              onChange={(e) => setField('city', e.target.value)}
            />
          </Field>
          <Field htmlFor="new-property-zip" label={t('zipLabel')} error={tError('zipCode')}>
            <input
              id="new-property-zip"
              className={inputClass}
              placeholder="1200-011"
              value={form.zipCode}
              aria-invalid={Boolean(errors.zipCode)}
              onChange={(e) => setField('zipCode', e.target.value)}
            />
          </Field>
        </div>
      </WizardCard>

      <WizardCard title={t('spaceDetailsTitle')} icon={Home}>
        <Field htmlFor="new-property-arrival" label={t('arrivalTypeLabel')} error={tError('arrivalType')}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" id="new-property-arrival">
            {([
              ['autonomous', 'arrivalAutonomous', 'arrivalAutonomousDesc'],
              ['guided', 'arrivalGuided', 'arrivalGuidedDesc'],
            ] as const).map(([value, titleKey, descKey]) => (
              <label key={value} className="min-w-0 cursor-pointer">
                <input
                  type="radio"
                  name="arrivalType"
                  className="peer sr-only"
                  checked={form.arrivalType === value}
                  onChange={() => setField('arrivalType', value)}
                />
                <div className="h-full rounded-xl border-2 border-line p-4 transition-colors peer-checked:border-primary peer-checked:bg-primary/10 peer-focus-visible:ring-2 peer-focus-visible:ring-primary">
                  <p className="text-sm font-medium text-text-main break-words">{t(titleKey)}</p>
                  <p className="mt-1 text-xs text-text-muted break-words">{t(descKey)}</p>
                </div>
              </label>
            ))}
          </div>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start [&>*]:min-w-0">
          <Field
            htmlFor="new-property-floors"
            label={t('floorsLabel')}
            hint={t('floorsHint')}
            error={tError('floors')}
          >
            <input
              id="new-property-floors"
              className={inputClass}
              type="number"
              inputMode="numeric"
              min={1}
              max={20}
              value={form.floors}
              aria-invalid={Boolean(errors.floors)}
              onChange={(e) => setField('floors', e.target.value)}
            />
          </Field>
          {Number(form.floors) > 1 && (
            <div className="flex min-h-11 items-center pt-1 min-w-0">
              <ToggleSwitch
                checked={form.hasElevator}
                onChange={(value) => setField('hasElevator', value)}
                label={t('elevatorLabel')}
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
          <ToggleSwitch
            checked={form.towelsIncluded}
            onChange={(value) => setField('towelsIncluded', value)}
            label={t('towelsLabel')}
            helper={t('towelsHelper')}
          />
          <ToggleSwitch
            checked={form.petsAllowed}
            onChange={(value) => setField('petsAllowed', value)}
            label={t('petsLabel')}
          />
          <ToggleSwitch
            checked={form.childrenAllowed}
            onChange={(value) => setField('childrenAllowed', value)}
            label={t('childrenLabel')}
            helper={t('childrenHelper')}
          />
          <ToggleSwitch
            checked={form.smokingAllowed}
            onChange={(value) => setField('smokingAllowed', value)}
            label={t('smokingLabel')}
          />
        </div>
      </WizardCard>

      <WizardCard title={t('guestInfoTitle')} icon={MessageSquare}>
        <Field
          htmlFor="new-property-space-description"
          label={t('spaceDescriptionLabel')}
          error={tError('spaceDescription')}
        >
          <textarea
            id="new-property-space-description"
            className={textareaClass}
            rows={3}
            placeholder={t('spaceDescriptionPlaceholder')}
            value={form.spaceDescription}
            onChange={(e) => setField('spaceDescription', e.target.value)}
          />
        </Field>
        <Field
          htmlFor="new-property-access-info"
          label={t('accessInfoLabel')}
          error={tError('accessInfo')}
        >
          <textarea
            id="new-property-access-info"
            className={textareaClass}
            rows={3}
            placeholder={t('accessInfoPlaceholder')}
            value={form.accessInfo}
            onChange={(e) => setField('accessInfo', e.target.value)}
          />
        </Field>
        <Field
          htmlFor="new-property-interaction-info"
          label={t('interactionLabel')}
          error={tError('interactionInfo')}
        >
          <textarea
            id="new-property-interaction-info"
            className={textareaClass}
            rows={3}
            placeholder={t('interactionPlaceholder')}
            value={form.interactionInfo}
            onChange={(e) => setField('interactionInfo', e.target.value)}
          />
        </Field>
        <Field
          htmlFor="new-property-additional-info"
          label={t('additionalLabel')}
          error={tError('additionalInfo')}
        >
          <textarea
            id="new-property-additional-info"
            className={textareaClass}
            rows={3}
            placeholder={t('additionalPlaceholder')}
            value={form.additionalInfo}
            onChange={(e) => setField('additionalInfo', e.target.value)}
          />
        </Field>
      </WizardCard>

      <WizardCard title={t('hostTitle')} icon={User}>
        <Field
          htmlFor="new-property-license"
          label={t('licenseLabel')}
          error={tError('licenseNumber')}
        >
          <input
            id="new-property-license"
            className={inputClass}
            placeholder="XXXXX/AL"
            value={form.licenseNumber}
            onChange={(e) => setField('licenseNumber', e.target.value)}
          />
        </Field>
        <Field
          htmlFor="new-property-host-description"
          label={t('hostBioLabel')}
          error={tError('hostDescription')}
        >
          <textarea
            id="new-property-host-description"
            className={textareaClass}
            rows={3}
            placeholder={t('hostBioPlaceholder')}
            value={form.hostDescription}
            onChange={(e) => setField('hostDescription', e.target.value)}
          />
        </Field>
      </WizardCard>

      <WizardCard title={t('spaceConfigTitle')} icon={BedDouble}>
        <label className="flex items-start gap-3 min-w-0 cursor-pointer select-none">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
            checked={form.hasRooms}
            disabled={hasRoomsLocked}
            onChange={(e) => setField('hasRooms', e.target.checked)}
          />
          <span className="min-w-0 text-sm text-text-main break-words">
            {t('hasRoomsLabel')}
            {hasRoomsLocked && (
              <span className="mt-1 block text-xs text-text-muted">{t('lockedField')}</span>
            )}
          </span>
        </label>

        {form.hasRooms && (
          <div className="rounded-xl border border-line bg-wash px-4 py-3 text-sm text-text-muted break-words">
            <p className="font-medium text-text-main">{t('hasRoomsNoticeTitle')}</p>
            <p className="mt-1">{t('hasRoomsNoticeDesc')}</p>
          </div>
        )}

        {!form.hasRooms && (
          <div className="space-y-5 min-w-0">
            <Field htmlFor="new-property-bathroom-type" label={t('bathroomTypeLabel')}>
              <select
                id="new-property-bathroom-type"
                className={selectClass}
                value={form.bathroomType}
                onChange={(e) => setField('bathroomType', e.target.value)}
              >
                <option value="private">{tCommon('bathroomType.private')}</option>
                <option value="shared">{tCommon('bathroomType.shared')}</option>
              </select>
            </Field>

            <div className="min-w-0">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">
                {t('bedsCardTitle')}
              </p>
              <div className="min-w-0 [&_select]:min-w-0">
                <BedPicker
                  value={spaceConfig.bedsList}
                  onChange={(bedsList) => setSpaceConfig((prev) => ({ ...prev, bedsList }))}
                />
              </div>
            </div>

            <div className="min-w-0">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">
                {t('servicesCardTitle')}
              </p>
              <div className="min-w-0 [&_select]:min-w-0">
                <ServicesChecklist
                  value={spaceConfig.services}
                  onChange={(services) => setSpaceConfig((prev) => ({ ...prev, services }))}
                />
              </div>
            </div>
          </div>
        )}
      </WizardCard>
    </div>
  )
}

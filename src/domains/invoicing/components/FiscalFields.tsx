'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { FieldError, UseFormRegisterReturn } from 'react-hook-form'
import { FISCAL_MAX_LENGTH } from '@/domains/invoicing/validations/fiscalSchema'

export type FiscalField = 'name' | 'taxNumber' | 'address' | 'postalCode' | 'city' | 'country'

interface Props {
  enabled: boolean
  toggle: UseFormRegisterReturn
  field: (name: FiscalField) => UseFormRegisterReturn
  errors?: Partial<Record<FiscalField, FieldError>>
  countryOptions: ReactNode
}

const CONTROL_CLASS =
  'w-full h-11 px-3 rounded-lg border border-line bg-surface text-[16px] sm:text-[14px] text-text-main focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

const AUTOCOMPLETE: Record<FiscalField, string> = {
  name: 'billing name',
  taxNumber: 'off',
  address: 'billing street-address',
  postalCode: 'billing postal-code',
  city: 'billing address-level2',
  country: 'billing country',
}

/** The optional "NIF on the invoice" question of the booking form and its fields. */
export default function FiscalFields({ enabled, toggle, field, errors, countryOptions }: Props) {
  const t = useTranslations('Property.guestForm.fiscal')

  const control = (name: FiscalField, required = false) => {
    const id = `fiscal-${name}`
    const error = errors?.[name]?.message
    const props = {
      ...field(name),
      id,
      className: CONTROL_CLASS,
      autoComplete: AUTOCOMPLETE[name],
      'aria-required': required,
      'aria-invalid': Boolean(error),
      'aria-describedby': error ? `${id}-error` : undefined,
    }

    return (
      <div>
        <label htmlFor={id} className="block text-[13px] font-medium text-text-main mb-1">
          {t(name)}{' '}
          {required ? (
            <span className="text-primary" aria-hidden="true">*</span>
          ) : (
            <span className="text-text-muted">({t('optional')})</span>
          )}
        </label>
        {name === 'country' ? (
          <select {...props}>
            <option value="" disabled>{t('countryPlaceholder')}</option>
            {countryOptions}
          </select>
        ) : (
          <input {...props} type="text" maxLength={FISCAL_MAX_LENGTH[name]} />
        )}
        {error && (
          <p id={`${id}-error`} role="alert" className="text-[12px] text-red-400 mt-1">{error}</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <input
          {...toggle}
          id="wantsNif"
          type="checkbox"
          aria-describedby="wantsNif-hint"
          className="mt-0.5 w-4 h-4 shrink-0 accent-primary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        />
        <div>
          <label htmlFor="wantsNif" className="block text-[13px] text-text-main leading-snug cursor-pointer">
            {t('toggle')}
          </label>
          <p id="wantsNif-hint" className="text-[12px] text-text-muted leading-snug mt-1">{t('hint')}</p>
        </div>
      </div>

      {enabled && (
        <fieldset className="space-y-3">
          <legend className="sr-only">{t('legend')}</legend>
          {control('name', true)}
          {control('taxNumber', true)}
          {control('country', true)}
          {control('address')}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {control('postalCode')}
            {control('city')}
          </div>
        </fieldset>
      )}
    </div>
  )
}

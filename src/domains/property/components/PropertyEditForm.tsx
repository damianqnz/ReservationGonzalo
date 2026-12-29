'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { sileo } from 'sileo'
import BedPicker from '@/domains/room/components/BedPicker'
import ServicesChecklist from '@/domains/room/components/ServicesChecklist'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'
import { useTranslations } from 'next-intl'

const PropertyMapWrapper = dynamic(() => import('@/domains/property/components/PropertyMapWrapper'), {
  ssr: false,
  loading: () => (
    <div className="h-[200px] bg-wash rounded-lg animate-pulse" />
  ),
})

/** DOM id of the control bound to a form field, shared by `field()` and its `Label`. */
const fieldId = (name: string) => `property-edit-${name}`

// ─── Types ────────────────────────────────────────────────────────────────────

interface PropertyData {
  id:                 string
  title:              string
  description:        string
  address:            string
  city:               string
  zipCode:            string | null
  pricePerNight:      number
  cleaningFee:        number
  securityDeposit:    number
  checkInTime:        string
  checkOutTime:       string
  cancellationPolicy: 'FLEXIBLE' | 'MODERATE' | 'STRICT'
  minNights:          number
  maxNights:          number
  maxGuests:          number
  bedrooms:           number
  bathrooms:          number
  beds:               number
  hasRooms:           boolean
  bedsConfig:         string | null
  bathroomType:       string | null
  services:           string | null
  accessCode:         string | null
  wifiName:           string | null
  wifiPassword:       string | null
  floor:              string | null
  accessInstructions: string | null
  contactPhone:       string | null
  latitude:           number | null
  longitude:          number | null
  // New fields
  arrivalType:        string | null
  floors:             number | null
  hasElevator:        boolean
  towelsIncluded:     boolean
  petsAllowed:        boolean
  childrenAllowed:    boolean
  smokingAllowed:     boolean
  spaceDescription:   string | null
  accessInfo:         string | null
  interactionInfo:    string | null
  additionalInfo:     string | null
  parkingInfo:        string | null
  extraServices:      string | null
  houseRules:         string | null
  cancellationDays:   number | null
  licenseNumber:      string | null
  hostDescription:    string | null
  airbnbUrl:          string | null
  bookingUrl:         string | null
}

interface Props {
  property: PropertyData
}

// ─── Component ────────────────────────────────────────────────────────────────

function parseJsonArray(raw: string | null): string[] {
  if (!raw) return []
  try { return JSON.parse(raw) as string[] } catch { return [] }
}

export default function PropertyEditForm({ property: initial }: Props) {
  const t = useTranslations('Dashboard.property.edit')
  const tAccess = useTranslations('Dashboard.property.access')
  const tCommon = useTranslations('Dashboard.common')
  const tPolicy = useTranslations('Property.rules.cancellation')
  const router  = useRouter()
  const [form,  setForm]  = useState(initial)
  const [saving, setSaving] = useState(false)
  const [showWifiPass, setShowWifiPass] = useState(false)
  const [geocoding, setGeocoding] = useState(false)
  const [bedsList,  setBedsList]  = useState<string[]>(() => parseJsonArray(initial.bedsConfig))
  const [services,  setServices]  = useState<string[]>(() => parseJsonArray(initial.services))
  const [bathroomType, setBathroomType] = useState(initial.bathroomType ?? 'private')

  function field(name: keyof PropertyData) {
    return {
      id:       fieldId(name),
      name,
      value:    (form[name] ?? '') as string,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((prev) => ({ ...prev, [name]: e.target.value })),
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    
    const savePromise = async () => {
      const res = await fetch(`/api/properties/${form.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title:              form.title,
          description:        form.description,
          address:            form.address,
          city:               form.city,
          zipCode:            form.zipCode || null,
          pricePerNight:      Number(form.pricePerNight),
          cleaningFee:        Number(form.cleaningFee),
          securityDeposit:    Number(form.securityDeposit),
          checkInTime:        form.checkInTime,
          checkOutTime:       form.checkOutTime,
          cancellationPolicy: form.cancellationPolicy,
          minNights:          Number(form.minNights),
          maxNights:          Number(form.maxNights),
          maxGuests:          Number(form.maxGuests),
          bedrooms:           Number(form.bedrooms),
          bathrooms:          Number(form.bathrooms),
          beds:               Number(form.beds),
          ...(!form.hasRooms && {
            bedsConfig:   JSON.stringify(bedsList),
            bathroomType,
            services:     JSON.stringify(services),
          }),
          accessCode:         form.accessCode         || null,
          wifiName:           form.wifiName           || null,
          wifiPassword:       form.wifiPassword       || null,
          floor:              form.floor              || null,
          accessInstructions: form.accessInstructions || null,
          contactPhone:       form.contactPhone       || null,
          latitude:           form.latitude  ?? null,
          longitude:          form.longitude ?? null,
          // New fields
          arrivalType:        form.arrivalType || null,
          floors:             form.floors ? Number(form.floors) : null,
          hasElevator:        form.hasElevator,
          towelsIncluded:     form.towelsIncluded,
          petsAllowed:        form.petsAllowed,
          childrenAllowed:    form.childrenAllowed,
          smokingAllowed:     form.smokingAllowed,
          spaceDescription:   form.spaceDescription || null,
          accessInfo:         form.accessInfo || null,
          interactionInfo:    form.interactionInfo || null,
          additionalInfo:     form.additionalInfo || null,
          parkingInfo:        form.parkingInfo || null,
          extraServices:      form.extraServices || null,
          houseRules:         form.houseRules || null,
          cancellationDays:   form.cancellationDays ? Number(form.cancellationDays) : 0,
          licenseNumber:      form.licenseNumber || null,
          hostDescription:    form.hostDescription || null,
          airbnbUrl:          form.airbnbUrl?.trim() || null,
          bookingUrl:         form.bookingUrl?.trim() || null,
        }),
      })

      if (!res.ok) throw new Error(t('saveErrorFallback'))
      router.refresh()
      return res
    }

    sileo.promise(savePromise(), {
      loading: { title: t('savingToast') },
      success: { 
        title: t('savedTitle'), 
        description: t('savedDesc') 
      },
      error: { 
        title: t('errorTitle'), 
        description: t('errorDesc') 
      }
    })
    .finally(() => setSaving(false))
  }

  async function handleGeocode() {
    setGeocoding(true)
    
    const geocodePromise = async () => {
      const params = new URLSearchParams({
        address: form.address,
        city: form.city,
      })
      const res = await fetch(`/api/geocode?${params.toString()}`)
      const json = await res.json()
      
      if (!res.ok || !json.data) {
        throw new Error(typeof json.error === 'string' ? json.error : t('addressNotFound'))
      }
      
      setForm((prev) => ({ ...prev, latitude: json.data.lat, longitude: json.data.lng }))
      return json.data
    }

    sileo.promise(geocodePromise(), {
      loading: { title: t('geocoding') },
      success: { 
        title: t('geocodeSuccessTitle'), 
        description: t('geocodeSuccessDesc') 
      },
      error: (err) => ({
        title: t('geocodeErrorTitle'),
        description: err instanceof Error ? err.message : t('geocodeErrorDesc')
      })
    })
    .finally(() => setGeocoding(false))
  }

  return (
    <form onSubmit={handleSave} className="space-y-8 min-w-0">

      {/* ── Informações Gerais ─────────────────────────────────────────────── */}
      <section>
        <h2 className="text-lg font-bold text-text-main mb-4">{t('generalTitle')}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0">
          <div className="md:col-span-2">
            <Label htmlFor={fieldId('title')}>{t('titleLabel')}</Label>
            <Input {...field('title')} required />
          </div>
          <div className="md:col-span-2">
            <Label htmlFor={fieldId('description')}>{t('descriptionLabel')}</Label>
            <textarea
              {...field('description')}
              rows={4}
              required
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
          </div>
          <div>
            <Label htmlFor={fieldId('address')}>{t('addressLabel')}</Label>
            <Input {...field('address')} required />
          </div>
          <div>
            <Label htmlFor={fieldId('city')}>{t('cityLabel')}</Label>
            <Input {...field('city')} required />
          </div>
          <div>
            <Label htmlFor={fieldId('zipCode')}>{t('zipLabel')}</Label>
            <Input {...field('zipCode')} />
          </div>
          <div>
            <Label htmlFor={fieldId('pricePerNight')}>{t('priceLabel')}</Label>
            <Input {...field('pricePerNight')} type="number" min="0" step="0.01" required />
          </div>
          <div>
            <Label htmlFor={fieldId('cleaningFee')}>{t('cleaningLabel')}</Label>
            <Input {...field('cleaningFee')} type="number" min="0" step="0.01" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 [&>*]:min-w-0">
          <div>
            <Label htmlFor={fieldId('maxGuests')}>{t('maxGuestsLabel')}</Label>
            <Input {...field('maxGuests')} type="number" min="1" required />
          </div>
          <div>
            <Label htmlFor={fieldId('bedrooms')}>{t('bedroomsLabel')}</Label>
            <Input {...field('bedrooms')} type="number" min="0" required />
          </div>
          <div>
            <Label htmlFor={fieldId('bathrooms')}>{t('bathroomsLabel')}</Label>
            <Input {...field('bathrooms')} type="number" min="0" required />
          </div>
        </div>
      </section>

      {/* ── Estadia ─────────────────────────────────────────────────────── */}
      <section>
        <h2 className="text-lg font-bold text-text-main mb-4">{t('stayTitle')}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0">
          <div>
            <Label htmlFor={fieldId('checkInTime')}>{t('checkInLabel')}</Label>
            <Input {...field('checkInTime')} type="time" required />
          </div>
          <div>
            <Label htmlFor={fieldId('checkOutTime')}>{t('checkOutLabel')}</Label>
            <Input {...field('checkOutTime')} type="time" required />
          </div>
          <div>
            <Label htmlFor={fieldId('minNights')}>{t('minNightsLabel')}</Label>
            <Input {...field('minNights')} type="number" min="1" step="1" required />
          </div>
          <div>
            <Label htmlFor={fieldId('maxNights')}>{t('maxNightsLabel')}</Label>
            <Input {...field('maxNights')} type="number" min={Number(form.minNights) || 1} step="1" required />
          </div>
          <div>
            <Label htmlFor={fieldId('cancellationPolicy')}>{t('cancellationPolicyLabel')}</Label>
            <select
              id={fieldId('cancellationPolicy')}
              value={form.cancellationPolicy}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  cancellationPolicy: e.target.value as PropertyData['cancellationPolicy'],
                }))
              }
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none bg-surface"
            >
              <option value="FLEXIBLE">{tPolicy('flexibleTitle')}</option>
              <option value="MODERATE">{tPolicy('moderateTitle')}</option>
              <option value="STRICT">{tPolicy('strictTitle')}</option>
            </select>
          </div>
          <div>
            <Label htmlFor={fieldId('securityDeposit')}>{t('depositLabel')}</Label>
            <Input {...field('securityDeposit')} type="number" min="0" step="0.01" required />
          </div>
        </div>
      </section>

      {/* ── Detalhes do espaço ───────────────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-6 min-w-0">
        <h2 className="text-lg font-bold text-text-main">{t('spaceDetailsTitle')}</h2>
        
        <div className="space-y-4">
          <Label id={fieldId('arrivalType-label')}>{t('arrivalTypeLabel')}</Label>
          <div role="radiogroup" aria-labelledby={fieldId('arrivalType-label')} className="flex flex-wrap gap-4">
            <label className="w-full sm:w-auto sm:flex-1 min-w-0 cursor-pointer group">
              <input
                type="radio"
                name="arrivalType"
                className="sr-only"
                checked={form.arrivalType === 'autonomous'}
                onChange={() => setForm(prev => ({ ...prev, arrivalType: 'autonomous' }))}
              />
              <div className={`p-4 rounded-xl border-2 transition-all ${
                form.arrivalType === 'autonomous' 
                ? 'border-primary bg-primary/5' 
                : 'border-line hover:border-line'
              }`}>
                <p className="font-bold text-sm text-text-main">{t('arrivalAutonomous')}</p>
                <p className="text-xs text-text-muted mt-1">{t('arrivalAutonomousDesc')}</p>
              </div>
            </label>
            <label className="w-full sm:w-auto sm:flex-1 min-w-0 cursor-pointer group">
              <input
                type="radio"
                name="arrivalType"
                className="sr-only"
                checked={form.arrivalType === 'guided'}
                onChange={() => setForm(prev => ({ ...prev, arrivalType: 'guided' }))}
              />
              <div className={`p-4 rounded-xl border-2 transition-all ${
                form.arrivalType === 'guided' 
                ? 'border-primary bg-primary/5' 
                : 'border-line hover:border-line'
              }`}>
                <p className="font-bold text-sm text-text-main">{t('arrivalGuided')}</p>
                <p className="text-xs text-text-muted mt-1">{t('arrivalGuidedDesc')}</p>
              </div>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 [&>*]:min-w-0">
          <div>
            <Label htmlFor={fieldId('floors')}>{t('floorsLabel')}</Label>
            <input
              {...field('floors')}
              type="number"
              min="1"
              max="20"
              placeholder="1"
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('floorsHint')}</p>
          </div>
          
          <div className="flex items-center min-w-0">
            {Number(form.floors) > 1 && (
              <ToggleSwitch
                checked={form.hasElevator}
                onChange={(v) => setForm(prev => ({ ...prev, hasElevator: v }))}
                label={t('elevatorLabel')}
              />
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-y-6 gap-x-12 pt-2 [&>*]:min-w-0">
          <ToggleSwitch
            checked={form.towelsIncluded}
            onChange={(v) => setForm(prev => ({ ...prev, towelsIncluded: v }))}
            label={t('towelsLabel')}
            helper={t('towelsHelper')}
          />
          <ToggleSwitch
            checked={form.petsAllowed}
            onChange={(v) => setForm(prev => ({ ...prev, petsAllowed: v }))}
            label={t('petsLabel')}
          />
          <ToggleSwitch
            checked={form.childrenAllowed}
            onChange={(v) => setForm(prev => ({ ...prev, childrenAllowed: v }))}
            label={t('childrenLabel')}
            helper={t('childrenHelper')}
          />
          <ToggleSwitch
            checked={form.smokingAllowed}
            onChange={(v) => setForm(prev => ({ ...prev, smokingAllowed: v }))}
            label={t('smokingLabel')}
          />
        </div>
      </section>

      {/* ── Informação para hóspedes ──────────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-6 min-w-0">
        <h2 className="text-lg font-bold text-text-main">{t('guestInfoTitle')}</h2>
        
        <div className="space-y-4">
          <div>
            <Label htmlFor={fieldId('spaceDescription')}>{t('spaceDescriptionLabel')}</Label>
            <textarea
              {...field('spaceDescription')}
              rows={4}
              placeholder={t('spaceDescriptionPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('spaceDescriptionHint')}</p>
          </div>
          
          <div>
            <Label htmlFor={fieldId('accessInfo')}>{t('accessInfoLabel')}</Label>
            <textarea
              {...field('accessInfo')}
              rows={3}
              placeholder={t('accessInfoPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('accessInfoHint')}</p>
          </div>
          
          <div>
            <Label htmlFor={fieldId('interactionInfo')}>{t('interactionLabel')}</Label>
            <textarea
              {...field('interactionInfo')}
              rows={3}
              placeholder={t('interactionPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('interactionHint')}</p>
          </div>
          
          <div>
            <Label htmlFor={fieldId('additionalInfo')}>{t('additionalLabel')}</Label>
            <textarea
              {...field('additionalInfo')}
              rows={3}
              placeholder={t('additionalPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('additionalHint')}</p>
          </div>
        </div>
      </section>

      {/* ── Regras da casa ────────────────────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-6 min-w-0">
        <h2 className="text-lg font-bold text-text-main">{t('rulesTitle')}</h2>
        
        <div className="space-y-4">
          <div>
            <Label htmlFor={fieldId('parkingInfo')}>{t('parkingLabel')}</Label>
            <textarea
              {...field('parkingInfo')}
              rows={2}
              placeholder={t('parkingPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
          </div>
          
          <div>
            <Label htmlFor={fieldId('extraServices')}>{t('extraServicesLabel')}</Label>
            <textarea
              {...field('extraServices')}
              rows={2}
              placeholder={t('extraServicesPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
          </div>
          
          <div>
            <Label htmlFor={fieldId('houseRules')}>{t('houseRulesLabel')}</Label>
            <textarea
              {...field('houseRules')}
              rows={3}
              placeholder={t('houseRulesPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
          </div>
          
          <div className="max-w-[300px]">
            <Label htmlFor={fieldId('cancellationDays')}>{t('cancellationDaysLabel')}</Label>
            <input
              {...field('cancellationDays')}
              type="number"
              min="0"
              max="365"
              placeholder="0"
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('cancellationDaysHint')}</p>
          </div>
        </div>
      </section>

      {/* ── Sobre el anfitrión ────────────────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-6 min-w-0">
        <h2 className="text-lg font-bold text-text-main">{t('hostTitle')}</h2>
        
        <div className="space-y-4">
          <div>
            <Label htmlFor={fieldId('licenseNumber')}>{t('licenseLabel')}</Label>
            <input
              {...field('licenseNumber')}
              type="text"
              placeholder="AL-XXXXX/XXXX"
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('licenseHint')}</p>
          </div>
          
          <div>
            <Label htmlFor={fieldId('hostDescription')}>{t('hostDescriptionLabel')}</Label>
            <textarea
              {...field('hostDescription')}
              rows={4}
              placeholder={t('hostDescriptionPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
            <p className="text-[11px] text-text-muted mt-1">{t('hostDescriptionHint')}</p>
          </div>
        </div>
      </section>

      {/* ── Perfis nas plataformas ────────────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-6 min-w-0">
        <h2 className="text-lg font-bold text-text-main">{t('listingTitle')}</h2>

        <div className="space-y-4">
          <p className="text-[11px] text-text-muted">{t('listingHint')}</p>

          <div>
            <Label htmlFor={fieldId('airbnbUrl')}>{t('airbnbLabel')}</Label>
            <Input
              {...field('airbnbUrl')}
              type="url"
              placeholder={t('airbnbPlaceholder')}
            />
          </div>

          <div>
            <Label htmlFor={fieldId('bookingUrl')}>{t('bookingLabel')}</Label>
            <Input
              {...field('bookingUrl')}
              type="url"
              placeholder={t('bookingPlaceholder')}
            />
          </div>
        </div>
      </section>

      {/* ── Configuração do espaço ─────────────────────────────────────────── */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <span className="material-symbols-outlined text-primary">bed</span>
          <h2 className="text-lg font-bold text-text-main">{t('spaceConfigTitle')}</h2>
        </div>

        {form.hasRooms ? (
          <p className="text-sm text-text-muted bg-wash border border-line rounded-lg px-4 py-3">
            {t('hasRoomsNote')}
          </p>
        ) : (
          <div className="space-y-6">
            <div>
              <Label htmlFor={fieldId('bathroomType')}>{t('bathroomTypeLabel')}</Label>
              <select
                id={fieldId('bathroomType')}
                value={bathroomType}
                onChange={(e) => setBathroomType(e.target.value)}
                className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none bg-surface"
              >
                <option value="private">{t('bathroomPrivate')}</option>
                <option value="shared">{t('bathroomShared')}</option>
                <option value="ensuite">{t('bathroomEnsuite')}</option>
              </select>
            </div>

            <div>
              <Label id={fieldId('beds-label')}>{t('bedsLabel')}</Label>
              <div role="group" aria-labelledby={fieldId('beds-label')} className="min-w-0 [&_select]:min-w-0">
                <BedPicker value={bedsList} onChange={setBedsList} />
              </div>
            </div>

            <div>
              <Label id={fieldId('services-label')}>{t('servicesLabel')}</Label>
              <div role="group" aria-labelledby={fieldId('services-label')} className="min-w-0">
                <ServicesChecklist value={services} onChange={setServices} />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ── Dados de Acesso ────────────────────────────────────────────────── */}
      <section id="access">
        <div className="flex items-center gap-2 mb-4">
          <span className="material-symbols-outlined text-primary">key</span>
          <h2 className="text-lg font-bold text-text-main">{t('accessTitle')}</h2>
        </div>
        <p className="text-sm text-text-muted mb-6">
          {t('accessSubtitle')}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0">
          <div>
            <Label htmlFor={fieldId('accessCode')}>{tAccess('codeLabel')}</Label>
            <Input {...field('accessCode')} placeholder={tAccess('codePlaceholder')} />
          </div>
          <div>
            <Label htmlFor={fieldId('wifiName')}>{tAccess('wifiNameLabel')}</Label>
            <Input {...field('wifiName')} placeholder={tAccess('wifiNamePlaceholder')} />
          </div>
          <div>
            <Label htmlFor={fieldId('wifiPassword')}>{tAccess('wifiPasswordLabel')}</Label>
            <div className="relative">
              <input
                {...field('wifiPassword')}
                type={showWifiPass ? 'text' : 'password'}
                placeholder="••••••••"
                className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 pr-10 text-sm focus:ring-primary focus:border-primary outline-none"
              />
              <button
                type="button"
                onClick={() => setShowWifiPass(!showWifiPass)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-main"
              >
                <span className="material-symbols-outlined text-lg">
                  {showWifiPass ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>
          <div>
            <Label htmlFor={fieldId('floor')}>{tAccess('floorLabel')}</Label>
            <Input {...field('floor')} placeholder={tAccess('floorPlaceholder')} />
          </div>
          <div>
            <Label htmlFor={fieldId('contactPhone')}>{tAccess('contactLabel')}</Label>
            <Input {...field('contactPhone')} type="tel" placeholder={tAccess('contactPlaceholder')} />
          </div>
          <div className="md:col-span-2">
            <Label htmlFor={fieldId('accessInstructions')}>{tAccess('instructionsLabel')}</Label>
            <textarea
              {...field('accessInstructions')}
              rows={4}
              placeholder={tAccess('instructionsPlaceholder')}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
            />
          </div>
        </div>
      </section>

      {/* ── Localização ────────────────────────────────────────────────────── */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <span className="material-symbols-outlined text-primary">location_on</span>
          <h2 className="text-lg font-bold text-text-main">{t('locationTitle')}</h2>
        </div>
        <p className="text-sm text-text-muted mb-6">
          {t('locationSubtitle')}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4 [&>*]:min-w-0">
          <div>
            <Label htmlFor={fieldId('latitude')}>{t('latitudeLabel')}</Label>
            <input
              id={fieldId('latitude')}
              type="number"
              step="any"
              readOnly
              value={form.latitude ?? ''}
              placeholder="38.7169"
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm bg-wash text-text-muted outline-none cursor-not-allowed"
            />
          </div>
          <div>
            <Label htmlFor={fieldId('longitude')}>{t('longitudeLabel')}</Label>
            <input
              id={fieldId('longitude')}
              type="number"
              step="any"
              readOnly
              value={form.longitude ?? ''}
              placeholder="-9.1399"
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm bg-wash text-text-muted outline-none cursor-not-allowed"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleGeocode}
          disabled={geocoding || !form.city}
          className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-wash hover:bg-wash-strong rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed mb-4"
        >
          <span className="material-symbols-outlined text-base">my_location</span>
          {geocoding ? t('geocoding') : t('geocodeButton')}
        </button>
        {form.latitude && form.longitude && (
          <PropertyMapWrapper
            lat={form.latitude}
            lng={form.longitude}
            propertyTitle={form.title}
            radius={300}
          />
        )}
      </section>

      {/* ── Submit ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-line">
        <button
          type="button"
          onClick={() => router.back()}
          className="px-4 py-2 text-sm font-semibold text-text-main hover:bg-wash rounded-lg transition-all"
        >
          {tCommon('cancel')}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-2 px-6 py-2.5 bg-primary text-background text-sm font-bold rounded-lg hover:opacity-90 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {saving ? tCommon('saving') : t('saveChanges')}
          <span className="material-symbols-outlined text-base">save</span>
        </button>
      </div>
    </form>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const LABEL_CLASS = 'block text-xs font-bold uppercase tracking-widest text-text-muted mb-1.5'

/**
 * A `<label>` bound to its control through `htmlFor`. A caption for a group of controls
 * (no single control to bind) is rendered as text with an `id` for `aria-labelledby`.
 */
function Label({ children, htmlFor, id }: { children: React.ReactNode; htmlFor?: string; id?: string }) {
  if (htmlFor) {
    return <label id={id} htmlFor={htmlFor} className={LABEL_CLASS}>{children}</label>
  }
  return <p id={id} className={LABEL_CLASS}>{children}</p>
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
    />
  )
}

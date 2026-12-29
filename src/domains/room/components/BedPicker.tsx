'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { BedDouble, Plus, X } from 'lucide-react'

export const BED_TYPES = [
  'Individual',
  'Duplo Deluxe',
  'Sofá-cama',
  'Duplo + Sofá-cama',
  'Individual + Sofá-cama',
]

const BED_KEY: Record<string, 'individual' | 'doubleDeluxe' | 'sofaBed' | 'doubleSofaBed' | 'singleSofaBed'> = {
  'Individual': 'individual',
  'Duplo Deluxe': 'doubleDeluxe',
  'Sofá-cama': 'sofaBed',
  'Duplo + Sofá-cama': 'doubleSofaBed',
  'Individual + Sofá-cama': 'singleSofaBed',
}

interface Props {
  value:    string[]
  onChange: (v: string[]) => void
}

export default function BedPicker({ value, onChange }: Props) {
  const t = useTranslations('Dashboard.room.bedPicker')
  const [selected, setSelected] = useState(BED_TYPES[0])

  function add() {
    onChange([...value, selected])
  }

  function remove(index: number) {
    onChange(value.filter((_, i) => i !== index))
  }

  return (
    <div className="space-y-3 min-w-0">
      {/* Add row */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="min-h-11 w-full min-w-0 max-w-full flex-1 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
        >
          {BED_TYPES.map((bed) => (
            <option key={bed} value={bed}>{BED_KEY[bed] ? t(`bedTypes.${BED_KEY[bed]}`) : bed}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={add}
          className="flex min-h-11 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-background transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] sm:w-auto"
        >
          <Plus aria-hidden="true" size={16} />
          {t('addBed')}
        </button>
      </div>

      {/* Bed list */}
      {value.length > 0 && (
        <div className="space-y-1.5 min-w-0">
          {value.map((bed, i) => (
            <div
              key={i}
              className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-line bg-wash px-3 py-2"
            >
              <span className="flex min-w-0 items-center gap-2 break-words text-sm font-medium text-text-main">
                <BedDouble aria-hidden="true" size={16} className="shrink-0 text-text-muted" />
                <span className="min-w-0 break-words">
                  1× {BED_KEY[bed] ? t(`bedTypes.${BED_KEY[bed]}`) : bed}
                </span>
              </span>
              <button
                type="button"
                onClick={() => remove(i)}
                className="shrink-0 rounded-lg p-2 text-text-muted transition-colors hover:bg-red-500/10 hover:text-red-400"
                title={t('remove')}
                aria-label={t('remove')}
              >
                <X aria-hidden="true" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {value.length === 0 && (
        <p className="text-xs italic text-text-muted">{t('empty')}</p>
      )}
    </div>
  )
}

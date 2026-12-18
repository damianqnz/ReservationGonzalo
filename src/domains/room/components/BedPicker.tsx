'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'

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
    <div className="space-y-3">
      {/* Add row */}
      <div className="flex gap-2">
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="flex-1 border border-white/10 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary bg-surface"
        >
          {BED_TYPES.map((bed) => (
            <option key={bed} value={bed}>{BED_KEY[bed] ? t(`bedTypes.${BED_KEY[bed]}`) : bed}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={add}
          className="flex items-center gap-1.5 px-4 py-2.5 bg-primary text-background text-sm font-semibold rounded-xl hover:opacity-90 transition-all active:scale-95 whitespace-nowrap"
        >
          <span className="material-symbols-outlined text-base">add</span>
          {t('addBed')}
        </button>
      </div>

      {/* Bed list */}
      {value.length > 0 && (
        <div className="space-y-1.5">
          {value.map((bed, i) => (
            <div
              key={i}
              className="flex items-center justify-between bg-white/5 border border-white/10 rounded-lg px-3 py-2"
            >
              <span className="text-sm text-text-main font-medium flex items-center gap-2">
                <span className="material-symbols-outlined text-base text-text-muted">bed</span>
                1× {BED_KEY[bed] ? t(`bedTypes.${BED_KEY[bed]}`) : bed}
              </span>
              <button
                type="button"
                onClick={() => remove(i)}
                className="text-text-muted hover:text-red-400 transition-colors p-0.5"
                title={t('remove')}
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {value.length === 0 && (
        <p className="text-xs text-text-muted italic">{t('empty')}</p>
      )}
    </div>
  )
}

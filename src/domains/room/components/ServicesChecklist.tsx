'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, Search } from 'lucide-react'

// ─── Services data ────────────────────────────────────────────────────────────

export const SERVICE_CATEGORIES = [
  {
    id: 'general',
    services: [
      'Água quente', 'Estacionamento na rua', 'Estacionamento privado',
      'Elevador', 'Varanda', 'Caldeira', 'Aquecimento', 'Champô',
      'Chave', 'Climatização', 'Contentor', 'Quadro elétrico',
      'Elementos essenciais', 'Router de Internet', 'Vassoura',
      'Espaço de trabalho para portáteis', 'Esfregona', 'Máquina de lavar',
      'Máquina de lavar loiça', 'Limpeza profissional', 'Limpeza e desinfeção',
      'Check-in e check-out sem contacto', 'Mobiliário exterior',
      'Caixote do lixo', 'Ferro e tábua de engomar', 'Proibido fumar',
      'Secador de cabelo', 'Tábua de engomar', 'Estendal de roupa',
      'Tomada de corrente', 'Velocidade WiFi', 'Janela', 'WiFi',
      'Zona de contentores de lixo',
    ],
  },
  {
    id: 'kitchen',
    services: [
      'Cafeteira', 'Exaustor', 'Cozinha totalmente equipada',
      'Básicos de cozinha (Panelas, azeite, sal e pimenta)', 'Congelador',
      'Copos de vinho', 'Talheres', 'Chaleira', 'Mesa de jantar',
      'Micro-ondas', 'Frigorífico', 'Placa de cozinha', 'Torradeira',
      'Utensílios de cozinha',
    ],
  },
  {
    id: 'bedroom',
    services: ['Cabides'],
  },
  {
    id: 'children',
    services: ['Adequado para crianças (a partir de 2 anos)'],
  },
  {
    id: 'sport',
    services: ['Ciclismo', 'Ciclismo de montanha', 'Caminhadas', 'Surf', 'Windsurf'],
  },
  {
    id: 'leisure',
    services: ['Compras', 'Museus', 'TV'],
  },
]

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  value:    string[]
  onChange: (v: string[]) => void
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ServicesChecklist({ value, onChange }: Props) {
  const t = useTranslations('Dashboard.room.services')
  const [search,   setSearch]   = useState('')
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({})

  const query = search.toLowerCase().trim()

  function toggleService(svc: string) {
    if (value.includes(svc)) {
      onChange(value.filter((s) => s !== svc))
    } else {
      onChange([...value, svc])
    }
  }

  function toggleCategory(id: string) {
    setOpenCats((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <div className="space-y-3 min-w-0">
      {/* Search */}
      <div className="relative min-w-0">
        <Search
          aria-hidden="true"
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
        />
        <input
          type="text"
          placeholder={t('searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-h-11 w-full min-w-0 max-w-full rounded-xl border border-line py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
        />
      </div>

      {/* Accordion */}
      <div className="min-w-0 divide-y divide-line overflow-hidden rounded-xl border border-line">
        {SERVICE_CATEGORIES.map((cat) => {
          const filtered = query
            ? cat.services.filter((s) => s.toLowerCase().includes(query) || String(t(`serviceLabels.${s}`)).toLowerCase().includes(query))
            : cat.services

          if (filtered.length === 0) return null

          const selectedInCat = filtered.filter((s) => value.includes(s)).length
          const isOpen = query ? true : (openCats[cat.id] ?? false)

          return (
            <div key={cat.id}>
              {/* Category header */}
              <button
                type="button"
                onClick={() => toggleCategory(cat.id)}
                className="flex min-h-11 w-full items-center justify-between gap-2 bg-wash px-4 py-3 text-left transition-colors hover:bg-wash-strong"
              >
                <span className="min-w-0 break-words text-sm font-medium text-text-main">
                  {t(`categories.${cat.id}`)}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {selectedInCat > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-primary text-background rounded-full">
                      {selectedInCat}/{filtered.length}
                    </span>
                  )}
                  {!query && (
                    <ChevronDown
                      aria-hidden="true"
                      size={16}
                      className={`text-text-muted transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  )}
                </div>
              </button>

              {/* Services list */}
              {isOpen && (
                <div className="grid grid-cols-1 gap-0 bg-surface px-4 py-3 sm:grid-cols-2 [&>*]:min-w-0">
                  {filtered.map((svc) => (
                    <label
                      key={svc}
                      className="flex items-center gap-2.5 py-1.5 cursor-pointer group"
                    >
                      <input
                        type="checkbox"
                        checked={value.includes(svc)}
                        onChange={() => toggleService(svc)}
                        className="w-4 h-4 rounded border-line text-primary focus:ring-primary/30 cursor-pointer"
                      />
                      <span className="min-w-0 break-words text-sm leading-tight text-text-main transition-colors">
                        {t(`serviceLabels.${svc}`)}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Selected summary */}
      {value.length > 0 && (
        <div className="min-w-0 rounded-xl border border-line bg-wash px-4 py-3">
          <p className="mb-1 text-xs font-medium text-text-muted">
            {t('selected', { count: value.length })}
          </p>
          <p className="break-words text-xs leading-relaxed text-text-main">
            {value.map((svc) => t(`serviceLabels.${svc}`)).join(', ')}
          </p>
        </div>
      )}
    </div>
  )
}

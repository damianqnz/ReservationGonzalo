'use client'

import { useState } from 'react'
import PropertyManageModal from './PropertyManageModal'
import { useTranslations } from 'next-intl'

interface Props {
  property: { id: string; title: string; slug: string }
}

export default function PropertyManageButton({ property }: Props) {
  const t = useTranslations('Dashboard.property')
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="w-full text-center text-sm font-bold text-background bg-primary rounded-xl py-2.5 hover:opacity-90 transition-all active:scale-95 flex items-center justify-center gap-2"
      >
        <span className="material-symbols-outlined text-base">tune</span>
        {t('manageButton')}
      </button>

      <PropertyManageModal
        property={property}
        isOpen={open}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

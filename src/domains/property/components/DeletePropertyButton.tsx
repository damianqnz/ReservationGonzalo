'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import DeletePropertyModal from './DeletePropertyModal'
import { useTranslations } from 'next-intl'

interface Props {
  property: { id: string; title: string }
}

export default function DeletePropertyButton({ property }: Props) {
  const t = useTranslations('Dashboard.property.delete')
  const router = useRouter()
  const [open, setOpen] = useState(false)

  function handleDeleted() {
    router.refresh()
  }

  return (
    <>
      <button
        onClick={(e) => { e.stopPropagation(); setOpen(true) }}
        className="p-1.5 rounded-lg text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors"
        title={t('button')}
      >
        <Trash2 size={15} />
      </button>

      <DeletePropertyModal
        property={property}
        isOpen={open}
        onClose={() => setOpen(false)}
        onDeleted={handleDeleted}
      />
    </>
  )
}

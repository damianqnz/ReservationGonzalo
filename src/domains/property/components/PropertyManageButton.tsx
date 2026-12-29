'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Settings2 } from 'lucide-react'

interface Props {
  property: { id: string; title: string; slug: string }
}

export default function PropertyManageButton({ property }: Props) {
  const t = useTranslations('Dashboard.property')

  return (
    <Link
      href={`/dashboard/properties/${property.id}`}
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-center text-sm font-medium text-background transition-[opacity,transform] hover:opacity-90 active:scale-[0.98]"
    >
      <Settings2 aria-hidden="true" size={16} />
      {t('manageButton')}
    </Link>
  )
}

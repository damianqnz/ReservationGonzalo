import { House } from 'lucide-react'

interface DashboardBrandProps {
  subtitle: string
  compact?: boolean
}

export default function DashboardBrand({ subtitle, compact = false }: DashboardBrandProps) {
  if (compact) {
    return (
      <div
        className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-background"
        aria-hidden="true"
      >
        <House size={20} strokeWidth={1.75} />
      </div>
    )
  }

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-background"
        aria-hidden="true"
      >
        <House size={20} strokeWidth={1.75} />
      </div>
      <div className="min-w-0 flex-1">
        <span className="block truncate font-display text-[17px] leading-tight tracking-tight text-text-main">
          ReservationGonzalo
        </span>
        <span className="mt-0.5 block break-words text-[9px] font-medium uppercase leading-snug tracking-[0.08em] text-text-muted">
          {subtitle}
        </span>
      </div>
    </div>
  )
}

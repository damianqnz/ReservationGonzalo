import Link from 'next/link'
import { CheckCircle2, ChevronRight, Circle } from 'lucide-react'
import type { PropertyReadiness, ReadinessItemId } from '@/domains/property/lib/propertyReadiness'

interface Props {
  readiness: PropertyReadiness
  title: string
  progressLabel: string
  doneLabel: string
  pendingLabel: string
  labels: Record<ReadinessItemId, string>
  hrefs?: Partial<Record<ReadinessItemId, string>>
}

export default function PropertyReadinessChecklist({
  readiness,
  title,
  progressLabel,
  doneLabel,
  pendingLabel,
  labels,
  hrefs,
}: Props) {
  return (
    <section className="bg-surface rounded-2xl border border-line p-4 sm:p-6 min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="font-display text-xl text-text-main break-words">{title}</h2>
        <p className="text-xs font-medium text-text-muted break-words">{progressLabel}</p>
      </div>

      <ul className="mt-4 divide-y divide-line">
        {readiness.items.map((item) => {
          const href = hrefs?.[item.id]
          const content = (
            <>
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                  item.done ? 'bg-primary/15 text-primary' : 'bg-wash text-text-muted'
                }`}
              >
                {item.done ? (
                  <CheckCircle2 aria-hidden="true" size={18} />
                ) : (
                  <Circle aria-hidden="true" size={18} />
                )}
              </span>
              <span className="min-w-0 flex-1 break-words text-sm text-text-main">
                {labels[item.id]}
              </span>
              <span
                className={`shrink-0 text-xs font-medium ${
                  item.done ? 'text-text-main' : 'text-text-muted'
                }`}
              >
                {item.done ? doneLabel : pendingLabel}
              </span>
              {href && <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-text-muted" />}
            </>
          )

          return (
            <li key={item.id} className="min-w-0">
              {href ? (
                <Link
                  href={href}
                  className="flex min-h-11 items-center gap-3 py-3 transition-colors hover:text-primary"
                >
                  {content}
                </Link>
              ) : (
                <div className="flex min-h-11 items-center gap-3 py-3">{content}</div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

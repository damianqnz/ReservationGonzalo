'use client'

import { Check } from 'lucide-react'

export interface StepIndicatorProps {
  current: 1 | 2 | 3 | 4
  labels: [string, string, string, string]
  counterLabel: string
}

export default function StepIndicator({ current, labels, counterLabel }: StepIndicatorProps) {
  return (
    <div className="space-y-3 min-w-0" aria-label={counterLabel}>
      <div className="flex items-center justify-between gap-3 min-w-0 sm:hidden">
        <span className="text-sm font-medium text-text-main break-words">
          {labels[current - 1]}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-text-muted">
          {current}/4
        </span>
      </div>

      <ol className="grid grid-cols-4 gap-1.5 sm:hidden">
        {labels.map((label, index) => {
          const stepNumber = index + 1
          const done = stepNumber < current
          const active = stepNumber === current
          return (
            <li key={label} className="min-w-0">
              <div
                className={`h-1.5 rounded-full ${
                  done || active ? 'bg-primary' : 'bg-wash-strong'
                }`}
              />
              <span className="sr-only">{label}</span>
            </li>
          )
        })}
      </ol>

      <ol className="hidden sm:grid sm:grid-cols-4 sm:gap-2">
        {labels.map((label, index) => {
          const stepNumber = index + 1
          const done = stepNumber < current
          const active = stepNumber === current
          return (
            <li
              key={label}
              aria-current={active ? 'step' : undefined}
              className="flex items-center gap-2 min-w-0"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                  done
                    ? 'bg-primary text-background'
                    : active
                      ? 'border border-primary text-primary'
                      : 'bg-wash text-text-muted'
                }`}
              >
                {done ? <Check aria-hidden="true" size={14} /> : stepNumber}
              </span>
              <span
                className={`min-w-0 break-words text-sm ${
                  active ? 'text-text-main font-medium' : 'text-text-muted'
                }`}
              >
                {label}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

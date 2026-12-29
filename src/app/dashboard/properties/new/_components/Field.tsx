import type { LucideIcon } from 'lucide-react'

export const inputClass =
  'w-full min-w-0 max-w-full min-h-11 rounded-xl border border-line bg-background px-3 py-2.5 text-sm text-text-main placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors disabled:opacity-60 disabled:cursor-not-allowed'

export const textareaClass = `${inputClass} resize-y`

export const selectClass = `${inputClass} cursor-pointer`

export function Field({
  htmlFor,
  label,
  required,
  error,
  hint,
  children,
}: {
  htmlFor: string
  label: string
  required?: boolean
  error?: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <label
          htmlFor={htmlFor}
          className="text-xs font-medium uppercase tracking-wide text-text-muted break-words"
        >
          {label}
          {required && <span className="ml-0.5 text-primary" aria-hidden="true">*</span>}
        </label>
        {hint && <span className="text-[11px] text-text-muted break-words">{hint}</span>}
      </div>
      {children}
      {error && (
        <p role="alert" className="text-[11px] font-medium text-red-400 break-words">
          {error}
        </p>
      )}
    </div>
  )
}

export function WizardCard({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon?: LucideIcon
  children: React.ReactNode
}) {
  return (
    <section className="bg-surface rounded-2xl border border-line p-4 sm:p-6 space-y-5 min-w-0">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <Icon aria-hidden="true" size={18} className="shrink-0 text-primary" />}
        <h3 className="font-display text-lg text-text-main break-words">{title}</h3>
      </div>
      {children}
    </section>
  )
}

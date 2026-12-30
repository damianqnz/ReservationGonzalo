import type { SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'

/** A select without the native look, so iOS keeps the radius of the other controls. */
export default function SelectField({
  wrapperClassName = '',
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { wrapperClassName?: string }) {
  return (
    <span className={`relative block ${wrapperClassName}`}>
      <select
        {...props}
        className="h-11 w-full min-w-0 appearance-none rounded-xl border border-line bg-surface pl-3 pr-9 text-sm text-text-main [color-scheme:dark]"
      />
      <ChevronDown
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-muted"
      />
    </span>
  )
}

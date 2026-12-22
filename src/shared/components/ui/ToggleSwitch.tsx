'use client'

import { useId } from 'react'

interface ToggleSwitchProps {
  checked: boolean
  onChange: (value: boolean) => void
  /** Accessible name of the switch; also the visible text unless `hideLabel` is set. */
  label: string
  helper?: string
  disabled?: boolean
  /** Render only the switch (e.g. when the surrounding row already shows the text). */
  hideLabel?: boolean
}

/**
 * Accessible switch (role="switch" + aria-checked) for boolean fields.
 */
export default function ToggleSwitch({
  checked,
  onChange,
  label,
  helper,
  disabled = false,
  hideLabel = false,
}: ToggleSwitchProps) {
  const id = useId()
  const helperId = `${id}-helper`

  return (
    <div className={`flex flex-col gap-1 ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}>
      <div className="flex items-center gap-3">
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          aria-describedby={helper ? helperId : undefined}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`
            relative inline-flex h-[24px] w-[44px] shrink-0 cursor-pointer rounded-full border-2 border-transparent
            transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary
            ${checked ? 'bg-primary' : 'bg-wash-strong'}
            ${disabled ? 'cursor-not-allowed' : ''}
          `}
        >
          <span
            aria-hidden="true"
            className={`
              pointer-events-none inline-block h-[20px] w-[20px] transform rounded-full bg-surface shadow ring-0
              transition duration-200 ease-in-out
              ${checked ? 'translate-x-5' : 'translate-x-0'}
            `}
          />
        </button>
        {!hideLabel && (
          <label htmlFor={id} className="text-sm font-medium text-text-main cursor-pointer">
            {label}
          </label>
        )}
      </div>
      {helper && (
        <p id={helperId} className="text-[12px] text-text-muted ml-[56px]">
          {helper}
        </p>
      )}
    </div>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { pressable } from './styles'

interface CopyButtonProps {
  value: string
  /** Accessible name, e.g. "Copy door code" */
  label: string
  copiedLabel: string
  /** `secret` for door and wifi values, `reference` for the confirmation code */
  kind: 'secret' | 'reference'
}

export function CopyButton({ value, label, copiedLabel, kind }: CopyButtonProps) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      // No clipboard permission: the value stays on screen, selectable by hand
    }
  }

  return (
    <button
      type="button"
      data-copy={kind}
      onClick={copy}
      aria-label={label}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-wash-strong text-text-main ${pressable}`}
    >
      {copied ? <Check size={18} className="text-primary" aria-hidden /> : <Copy size={18} aria-hidden />}
      <span role="status" className="sr-only">
        {copied ? copiedLabel : ''}
      </span>
    </button>
  )
}

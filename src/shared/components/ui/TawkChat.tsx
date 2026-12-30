'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'

// Pre-chat message: "Olá! Posso ajudá-lo com alguma questão? Podemos demorar até 2h a responder."
// Configure this in: Tawk.to > Administration > Chat Widget > Appearance > Welcome Message

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Tawk_API: Record<string, any>
    Tawk_LoadStart: Date
  }
}

// These show door and wifi codes, which a third-party script could read
const CODE_PATHS = ['/portal', '/confirmacion']
const HIDDEN_PATHS = ['/dashboard', '/login', '/review', ...CODE_PATHS]

// Lives as long as the document: once it has shown codes, no chat script enters it
let codesShown = false

function shouldHide(pathname: string) {
  return HIDDEN_PATHS.some((p) => pathname.startsWith(p))
}

// The guest review URL carries a signed token: a third-party script must never load there.
function isReviewPath(pathname: string) {
  return pathname === '/review' || pathname.startsWith('/review/')
}

export default function TawkChat() {
  const pathname = usePathname()
  const { data: session } = useSession()

  const propertyId = process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID
  const widgetId   = process.env.NEXT_PUBLIC_TAWK_WIDGET_ID

  // A running script cannot be removed, only left behind with its document. Links into these pages
  // already load them afresh; this covers any other way in.
  useEffect(() => {
    if (!CODE_PATHS.some((p) => pathname.startsWith(p))) return
    codesShown = true
    if (document.getElementById('tawk-script')) window.location.reload()
  }, [pathname])

  // Inject script once on mount, never on review or hidden dashboard pages
  useEffect(() => {
    if (!propertyId || !widgetId || codesShown) return
    if (isReviewPath(pathname)) return
    if (shouldHide(pathname)) return
    if (document.getElementById('tawk-script')) return

    window.Tawk_API        = window.Tawk_API ?? {}
    window.Tawk_LoadStart  = new Date()

    const s = document.createElement('script')
    s.id    = 'tawk-script'
    s.async = true
    s.src   = `https://embed.tawk.to/${propertyId}/${widgetId}`
    s.charset = 'UTF-8'
    s.setAttribute('crossorigin', '*')
    document.head.appendChild(s)
  }, [pathname, propertyId, widgetId])

  // Set visitor name/email when session is available
  useEffect(() => {
    if (!session?.user?.name || !session?.user?.email) return
    window.Tawk_API = window.Tawk_API ?? {}

    const userName  = session.user.name
    const userEmail = session.user.email

    if (typeof window.Tawk_API.setAttributes === 'function') {
      window.Tawk_API.setAttributes({ name: userName, email: userEmail }, function () {})
    } else {
      const prev = window.Tawk_API.onLoad as (() => void) | undefined
      window.Tawk_API.onLoad = function () {
        window.Tawk_API.setAttributes({ name: userName, email: userEmail }, function () {})
        if (typeof prev === 'function') prev()
      }
    }
  }, [session])

  // Show or hide widget on every route change
  useEffect(() => {
    window.Tawk_API = window.Tawk_API ?? {}
    const hide = shouldHide(pathname)

    if (typeof window.Tawk_API.hideWidget === 'function') {
      // API already loaded — act immediately
      hide ? window.Tawk_API.hideWidget() : window.Tawk_API.showWidget()
    } else {
      // API not loaded yet — hook into onLoad
      const prev = window.Tawk_API.onLoad as (() => void) | undefined
      window.Tawk_API.onLoad = function () {
        if (shouldHide(window.location.pathname)) {
          window.Tawk_API.hideWidget()
        }
        if (typeof prev === 'function') prev()
      }
    }
  }, [pathname])

  return null
}

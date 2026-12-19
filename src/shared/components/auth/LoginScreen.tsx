'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { signIn } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Ticket, Mail, ArrowRight, AlertCircle } from 'lucide-react'

type Tab = 'owner' | 'guest'
type GuestSubTab = 'code' | 'email'

export default function LoginScreen() {
  const t = useTranslations('Auth.login')
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab')

  // Main tabs
  const [activeTab, setActiveTab] = useState<Tab>(
    tabParam === 'guest' ? 'guest' : 'owner'
  )

  // Tab 1 — credentials login
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [ownerLoading, setOwnerLoading] = useState(false)
  const [ownerError, setOwnerError] = useState('')
  const [googleLoading, setGoogleLoading] = useState(false)

  // Tab 2 — guest booking search
  const [guestSubTab, setGuestSubTab] = useState<GuestSubTab>('code')
  const [code, setCode] = useState('')
  const [email, setEmail] = useState('')
  const [guestLoading, setGuestLoading] = useState(false)
  const [guestError, setGuestError] = useState('')

  async function handleOwnerSignIn(e: React.SyntheticEvent) {
    e.preventDefault()
    setOwnerError('')
    setOwnerLoading(true)
    const result = await signIn('credentials', {
      email: ownerEmail,
      password: ownerPassword,
      redirect: false,
    })
    if (!result || result.error) {
      setOwnerError(t('errorInvalid'))
      setOwnerLoading(false)
      return
    }
    // Middleware handles role-based routing: OWNER/ADMIN → /dashboard, GUEST → /portal
    router.push('/dashboard')
    router.refresh()
  }

  async function handleGoogleSignIn() {
    setGoogleLoading(true)
    await signIn('google', { callbackUrl: '/dashboard' })
    setGoogleLoading(false)
  }

  function switchGuestSubTab(tab: GuestSubTab) {
    setGuestSubTab(tab)
    setGuestError('')
  }

  async function handleGuestSearch(e: React.SyntheticEvent) {
    e.preventDefault()
    setGuestError('')
    setGuestLoading(true)

    try {
      const param =
        guestSubTab === 'code'
          ? `code=${encodeURIComponent(code.trim())}`
          : `email=${encodeURIComponent(email.trim())}`

      const res = await fetch(`/api/guest/bookings?${param}`)
      const json = await res.json()

      if (!res.ok) {
        if (res.status === 429) {
          setGuestError(t('tooManyAttempts'))
        } else {
          setGuestError(t('notFoundData'))
        }
        return
      }

      const data: { confirmationCode: string }[] = json.data ?? []

      if (data.length === 0) {
        setGuestError(t('notFoundCode'))
        return
      }

      if (data.length === 1) {
        router.push(`/portal/${encodeURIComponent(data[0].confirmationCode)}`)
      } else {
        router.push(`/portal?email=${encodeURIComponent(email.trim())}`)
      }
    } catch {
      setGuestError(t('notFoundData'))
    } finally {
      setGuestLoading(false)
    }
  }

  const guestInputReady =
    guestSubTab === 'code' ? code.trim().length > 0 : email.trim().length > 3

  return (
    <div className="bg-background text-text-main antialiased min-h-screen">
      <main className="min-h-screen flex flex-col md:flex-row">
        {/* Left: Benefits Panel */}
        <section className="hidden md:flex md:w-1/2 lg:w-3/5 relative overflow-hidden bg-surface p-12 items-center justify-center">
          <div className="absolute inset-0 z-0">
            <img
              alt={t('imageAlt')}
              className="w-full h-full object-cover"
              src="https://lh3.googleusercontent.com/aida-public/AB6AXuC5BJ29ReJymoGJD4GLMUS06ilJ9XHqehSRU4Z4hdd_1ONhmaYtS0RyxqeEuHu88TKUx4oOL0RfFDL0Heok7OTTuMv8fYIxx-4ZbwUG7HTlII13WGTYV6Kdq1gQ9rDMaCZq27okb3Ms4GNxl1sz9-Cde9noohS_P_XdGlNvysyUIiAu-pFqmoZWvSO8-vSgwIhLsM6TME2n3gTc7a4nKDuk00MykrRRo-Ah9mtVKgSKmFUG57aJ4o6a7R30CZIdyXl-fK7S6avcfRuk"
            />
            <div className="absolute inset-0 bg-black/20" />
          </div>
          <div className="relative z-10 max-w-lg">
            <div className="bg-surface/80 backdrop-blur-xl p-8 rounded-xl shadow-2xl">
              <h2 className="font-display text-3xl font-bold mb-6">
                {t('heroTitle')}
              </h2>
              <ul className="space-y-6">
                {[
                  {
                    icon: 'check_circle',
                    title: t('benefits.reservationsTitle'),
                    desc: t('benefits.reservationsDesc'),
                  },
                  {
                    icon: 'support_agent',
                    title: t('benefits.supportTitle'),
                    desc: t('benefits.supportDesc'),
                  },
                  {
                    icon: 'key',
                    title: t('benefits.checkinTitle'),
                    desc: t('benefits.checkinDesc'),
                  },
                ].map((item) => (
                  <li key={item.icon} className="flex items-start gap-4">
                    <span className="material-symbols-outlined text-primary mt-1">
                      {item.icon}
                    </span>
                    <div>
                      <p className="font-semibold text-lg">{item.title}</p>
                      <p className="text-text-muted text-sm">{item.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Right: Login Form */}
        <section className="w-full md:w-1/2 lg:w-2/5 flex flex-col justify-center px-6 py-12 md:px-16 lg:px-24">
          <div className="max-w-md w-full mx-auto">
            <h1 className="font-display text-2xl font-semibold mb-2">
              {t('welcomeTitle')}
            </h1>
            <p className="text-text-muted mb-8">
              {t('welcomeSubtitle')}
            </p>

            {/* Main tabs */}
            <div className="flex border-b border-white/10 mb-8">
              <button
                onClick={() => setActiveTab('owner')}
                className={`flex-1 pb-3 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === 'owner'
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-main'
                }`}
              >
                {t('tabLogin')}
              </button>
              <button
                onClick={() => {
                  setActiveTab('guest')
                  setGuestError('')
                }}
                className={`flex-1 pb-3 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === 'guest'
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-text-muted hover:text-text-main'
                }`}
              >
                {t('tabBookingCode')}
              </button>
            </div>

            {/* ── Tab 1: Owner login ─────────────────────────────────────── */}
            {activeTab === 'owner' && (
              <>
                <form onSubmit={handleOwnerSignIn} className="space-y-4">
                  <div>
                    <label
                      className="block text-xs font-semibold uppercase tracking-wider mb-1 px-1"
                      htmlFor="login-email"
                    >
                      {t('emailLabel')}
                    </label>
                    <input
                      className="w-full px-4 py-3 rounded-lg border border-white/10 focus:ring-2 focus:ring-primary focus:border-primary transition-all outline-none"
                      id="login-email"
                      placeholder={t('emailPlaceholder')}
                      type="email"
                      required
                      value={ownerEmail}
                      onChange={(e) => { setOwnerError(''); setOwnerEmail(e.target.value) }}
                    />
                  </div>
                  <div>
                    <label
                      className="block text-xs font-semibold uppercase tracking-wider mb-1 px-1"
                      htmlFor="login-password"
                    >
                      {t('passwordLabel')}
                    </label>
                    <input
                      className="w-full px-4 py-3 rounded-lg border border-white/10 focus:ring-2 focus:ring-primary focus:border-primary transition-all outline-none"
                      id="login-password"
                      placeholder="••••••••"
                      type="password"
                      required
                      value={ownerPassword}
                      onChange={(e) => { setOwnerError(''); setOwnerPassword(e.target.value) }}
                    />
                  </div>
                  {ownerError && (
                    <div className="flex items-center gap-2 text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2.5">
                      <AlertCircle size={15} className="shrink-0" />
                      <span>{ownerError}</span>
                    </div>
                  )}
                  <button
                    className="w-full bg-primary text-background font-semibold py-3.5 rounded-lg hover:bg-primary/80 transition-colors shadow-lg mt-2 disabled:opacity-60 disabled:cursor-not-allowed"
                    type="submit"
                    disabled={ownerLoading}
                  >
                    {ownerLoading ? t('submitting') : t('submit')}
                  </button>
                </form>

                <div className="mt-8 flex items-center gap-4">
                  <div className="flex-1 h-px bg-white/10" />
                  <span className="text-xs text-text-muted uppercase tracking-widest">
                    {t('or')}
                  </span>
                  <div className="flex-1 h-px bg-white/10" />
                </div>

                <div className="mt-6">
                  <button
                    onClick={handleGoogleSignIn}
                    disabled={googleLoading}
                    className="w-full flex items-center justify-center gap-3 border border-white/20 bg-surface py-3 rounded-lg text-sm font-medium text-text-main hover:bg-white/5 transition-colors disabled:opacity-60 disabled:cursor-not-allowed shadow-sm"
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 18 18"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"
                        fill="#4285F4"
                      />
                      <path
                        d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"
                        fill="#34A853"
                      />
                      <path
                        d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"
                        fill="#FBBC05"
                      />
                      <path
                        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
                        fill="#EA4335"
                      />
                    </svg>
                    {googleLoading ? t('redirecting') : t('continueGoogle')}
                  </button>
                </div>

              </>
            )}

            {/* ── Tab 2: Guest booking search ────────────────────────────── */}
            {activeTab === 'guest' && (
              <>
                <div className="mb-6">
                  <h2 className="font-display text-xl font-semibold text-text-main mb-1">
                    {t('guestTitle')}
                  </h2>
                  <p className="text-text-muted text-sm">
                    {t('guestSubtitle')}
                  </p>
                </div>

                {/* Guest sub-tabs */}
                <div className="flex bg-white/5 rounded-lg p-1 mb-6">
                  <button
                    onClick={() => switchGuestSubTab('code')}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-sm font-medium rounded-md transition-all ${
                      guestSubTab === 'code'
                        ? 'bg-surface text-text-main shadow-sm font-semibold'
                        : 'text-text-muted hover:text-text-main'
                    }`}
                  >
                    <Ticket size={14} />
                    {t('guestCodeTab')}
                  </button>
                  <button
                    onClick={() => switchGuestSubTab('email')}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-sm font-medium rounded-md transition-all ${
                      guestSubTab === 'email'
                        ? 'bg-surface text-text-main shadow-sm font-semibold'
                        : 'text-text-muted hover:text-text-main'
                    }`}
                  >
                    <Mail size={14} />
                    {t('guestEmailTab')}
                  </button>
                </div>

                <form onSubmit={handleGuestSearch} className="space-y-5">
                  {guestSubTab === 'code' ? (
                    <div>
                      <label
                        className="block text-xs font-semibold uppercase tracking-wider mb-1 px-1"
                        htmlFor="confirmation-code"
                      >
                        {t('codeLabel')}
                      </label>
                      <div className="relative">
                        <Ticket
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
                          size={16}
                        />
                        <input
                          id="confirmation-code"
                          type="text"
                          required
                          value={code}
                          onChange={(e) => {
                            setGuestError('')
                            setCode(e.target.value.toUpperCase())
                          }}
                          placeholder={t('codePlaceholder')}
                          className="w-full pl-9 pr-4 py-3 rounded-lg border border-white/10 focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none placeholder:text-text-muted uppercase"
                        />
                      </div>
                      <p className="mt-1.5 text-[11px] text-text-muted px-1">
                        {t('codeHint')}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <label
                        className="block text-xs font-semibold uppercase tracking-wider mb-1 px-1"
                        htmlFor="guest-email"
                      >
                        {t('guestEmailLabel')}
                      </label>
                      <div className="relative">
                        <Mail
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
                          size={16}
                        />
                        <input
                          id="guest-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => {
                            setGuestError('')
                            setEmail(e.target.value)
                          }}
                          placeholder={t('guestEmailPlaceholder')}
                          className="w-full pl-9 pr-4 py-3 rounded-lg border border-white/10 focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none placeholder:text-text-muted"
                        />
                      </div>
                      <p className="mt-1.5 text-[11px] text-text-muted px-1">
                        {t('guestEmailHint')}
                      </p>
                    </div>
                  )}

                  {guestError && (
                    <div className="flex items-start gap-2 text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2.5">
                      <AlertCircle size={15} className="mt-0.5 shrink-0" />
                      <span>{guestError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={guestLoading || !guestInputReady}
                    className="w-full flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-background font-semibold py-3.5 rounded-lg transition-colors shadow-lg disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <span>{guestLoading ? t('searching') : t('continue')}</span>
                    {!guestLoading && <ArrowRight size={15} />}
                  </button>
                </form>

                {/* Help links */}
                <div className="mt-10 pt-8 border-t border-white/10 flex flex-col items-center gap-3">
                  <p className="text-xs text-text-muted">
                    {t('helpTitle')}
                  </p>
                  <div className="flex gap-6">
                    <a
                      href="/faq"
                      className="text-xs font-semibold text-text-main hover:text-primary transition-colors"
                    >
                      {t('helpCenter')}
                    </a>
                    <span className="text-text-muted">|</span>
                    <a
                      href="mailto:reservas@reservationgonzalo.pt"
                      className="text-xs font-semibold text-text-main hover:text-primary transition-colors"
                    >
                      {t('contactSupport')}
                    </a>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-surface border-t border-white/10 py-8 px-4 md:px-8">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-6">
          <p className="text-sm text-text-muted">
            {t('copyright')}
          </p>
          <div className="flex flex-wrap justify-center gap-6">
            {(['footerPrivacy', 'footerTerms', 'footerSupport', 'footerAbout'] as const).map((linkKey) => (
              <a
                key={linkKey}
                className="text-sm text-text-muted hover:text-text-main transition-colors"
                href="#"
              >
                {t(linkKey)}
              </a>
            ))}
          </div>
        </div>
      </footer>
    </div>
  )
}

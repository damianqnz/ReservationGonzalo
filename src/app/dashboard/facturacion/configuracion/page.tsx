import { getTranslations } from 'next-intl/server'
import { Lock } from 'lucide-react'
import InvoicingHeader from '@/domains/invoicing/components/InvoicingHeader'
import InvoicingSettingsForm from '@/domains/invoicing/components/InvoicingSettingsForm'
import { listInvoices } from '@/domains/invoicing/services/invoiceQueryService'
import {
  getSavedInvoicingSettings,
  listInvoicingOwners,
} from '@/domains/invoicing/services/invoicingSettingsService'
import { isAdmin } from '@/shared/lib/authz'
import { requireInvoicingUser } from '../requireInvoicingUser'

export async function generateMetadata() {
  const t = await getTranslations('Dashboard.invoicing')
  return { title: t('metadata.settings') }
}

export default async function InvoicingSettingsPage() {
  const user = await requireInvoicingUser()
  const t = await getTranslations('Dashboard.invoicing')
  const result = await getSavedInvoicingSettings(user)

  if (!result.ok) {
    return (
      <div className="space-y-6">
        <InvoicingHeader current="settings" subtitle={t('settings.subtitle')} />
        <div className="rounded-lg border border-line bg-surface px-6 py-16 text-center">
          <Lock size={32} aria-hidden className="mx-auto text-text-muted" />
          <h3 className="mt-3 text-xl text-text-main">{t('settings.otherOwner.title')}</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-text-muted">{t('settings.otherOwner.body')}</p>
        </div>
      </div>
    )
  }

  const [owners, list] = await Promise.all([
    listInvoicingOwners(user),
    // Only the counts are used: they cover every invoice the caller sees
    listInvoices(user, {}, { page: 1, pageSize: 1, skip: 0 }),
  ])

  return (
    <div className="space-y-6">
      <InvoicingHeader current="settings" subtitle={t('settings.subtitle')} />
      <InvoicingSettingsForm
        initial={result.saved}
        isAdmin={isAdmin(user)}
        owners={owners}
        waiting={list.statusCounts.PENDING}
      />
    </div>
  )
}

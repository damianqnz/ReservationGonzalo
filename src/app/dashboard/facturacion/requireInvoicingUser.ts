import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import type { AuthUser } from '@/shared/lib/authz'

/** The signed-in host or admin, as the invoicing API requires. */
export async function requireInvoicingUser(): Promise<AuthUser> {
  const user = (await auth())?.user
  if (!user || (user.role !== 'OWNER' && user.role !== 'ADMIN')) redirect('/login')
  return user
}

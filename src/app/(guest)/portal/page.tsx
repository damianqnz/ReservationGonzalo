import { redirect } from 'next/navigation'

/**
 * Bookings are looked up with email + confirmation code, which opens a single
 * booking at /portal/[code]. There is no list to show, so send guests to the form.
 */
export default function PortalPage() {
  redirect('/login?tab=guest')
}

import { permanentRedirect } from 'next/navigation'

/** Legacy route: `/faq` permanently redirects to `/faqs`. */
export default function LegacyFaqPage() {
  permanentRedirect('/faqs')
}

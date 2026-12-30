# ReservationGonzalo

Direct booking platform for short-term rentals in Lisbon, Portugal. Built for Alojamento Local (AL) property owners to manage reservations, payments, and guests without relying on intermediary platforms like Airbnb.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router) + React 19 |
| Language | TypeScript 5 (strict) |
| Database | PostgreSQL 16 + Prisma ORM 6 |
| Authentication | NextAuth v5 — Credentials + Google OAuth |
| Payments | Stripe (PaymentIntents + Webhooks) |
| Email | Resend + React Email |
| Images | Cloudinary |
| Styles | Tailwind CSS 4 |
| Validation | Zod 4 + React Hook Form |
| Deploy | Vercel |

## Features

**Public portal**
- Property listing and detail pages with gallery, map, and description
- Real-time availability booking widget
- Dynamic pricing: seasonal, weekends, long stays (≥7 nights)
- Full checkout flow with Stripe Elements
- Guest portal to view and manage reservations by confirmation code

**Owner dashboard**
- Full CRUD for properties and rooms
- Reservation calendar with manual date blocking
- Review management (approve, reject, reply, import from external sources)
- Coupon system with 7 validation types
- Analytics: revenue, occupancy, look-to-book ratio, nationality breakdown
- Bidirectional iCal sync (export + import external calendars)
- Real-time notifications with Web Push API
- Guest export to CSV

**Infrastructure**
- 11 business services, 48 API endpoints, 35+ pages
- Stripe webhook with signature verification and idempotency
- 7 transactional email templates (confirmation, reminder, cancellation, etc.)
- Cron jobs: pending reservation expiry, reminders, monthly summary
- Rate limiting on public endpoints
- Authentication with bcrypt (rounds=12) and JWT sessions

## Prerequisites

- Node.js ≥ 20
- Docker (for local PostgreSQL)
- Stripe account (test mode for development)
- Resend account (for emails)
- Cloudinary account (for images)

## Installation

```bash
git clone https://github.com/damianqnz/ReservationGonzalo.git
cd ReservationGonzalo
npm install
```

Create your local environment file and fill in the values:

```bash
cp .env.example .env.local
```

Start the database and apply migrations:

```bash
docker compose up -d
npx prisma migrate dev
npx prisma db seed
```

Start the development server:

```bash
npm run dev
```

The application will be available at [http://localhost:3000](http://localhost:3000).

## Environment Variables

```env
# Database
DATABASE_URL="postgresql://..."

# NextAuth
NEXTAUTH_SECRET="..."
NEXTAUTH_URL="http://localhost:3000"

# Google OAuth (optional in development)
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."

# Stripe
STRIPE_SECRET_KEY="sk_test_..."
STRIPE_WEBHOOK_SECRET="whsec_..."
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY="pk_test_..."

# Resend
RESEND_API_KEY="re_..."
RESEND_FROM_EMAIL="reservas@your-verified-domain"   # needs a domain verified in Resend to reach guests
OWNER_EMAIL=""                                      # optional fallback; host emails go to the property owner

# Public contact address shown to guests; leave unset to show the property's phone instead
NEXT_PUBLIC_CONTACT_EMAIL=""

# Cloudinary
CLOUDINARY_CLOUD_NAME="..."
CLOUDINARY_API_KEY="..."
CLOUDINARY_API_SECRET="..."

# Web Push
NEXT_PUBLIC_VAPID_PUBLIC_KEY="..."
VAPID_PRIVATE_KEY="..."
VAPID_SUBJECT="mailto:..."

# Cron
CRON_SECRET="..."
```

## Scheduled iCal sync

`.github/workflows/ical-sync.yml` calls `GET /api/ical/sync` on production every 30 minutes to import external calendars (Airbnb, Booking). The daily cron in `vercel.json` stays as a backup. The log shows only the HTTP status code: the run fails when every feed failed (502) and shows a warning when only some failed or were partly unreadable (207).

- **Secret**: the repository owner (or an admin) must add `CRON_SECRET` under **Settings > Secrets and variables > Actions**, with the same value as `CRON_SECRET` in Vercel Production. Without it, runs finish with a notice and sync nothing.
- **Run by hand**: **Actions > iCal sync > Run workflow**, or `gh workflow run ical-sync.yml`. Both need the workflow to be on the default branch.
- **GitHub limits**: scheduled runs may be delayed or skipped under load, and GitHub disables schedules in public repositories after 60 days without repository activity. Re-enable the workflow from the Actions tab.

## Guest access details

By default the guest receives the door code, wifi and arrival instructions by email 24 hours before check-in (Europe/Lisbon). The host sets the automatic switch and the hours (1–168) in the property's **Access** page, and can send or resend from a reservation. A way in (door code or arrival instructions) must be loaded; otherwise nothing is sent and the owner is alerted once.

`GET /api/cron/access` (same workflow, every 30 minutes) sends what is due; it also runs after a booking is confirmed or access data is saved, and in the daily `/api/cron/reminders` cron as a backup, which only sends what is already due: nothing goes out before the hours the host chose, so settings under 24 hours depend on the 30-minute workflow. Automatic access emails and missing-data alerts start only until the end of the check-in day (Lisbon), unless one had already started. `/api/cron/access` also retries reminders and review invitations while they still make sense. It answers counts only (`207` when some failed or data is missing, `502` when every send failed). Every send is recorded in `booking_messages` (never the codes), with a short failure category shown on the reservation; failures are retried with backoff, up to five attempts; a misconfigured sender (unverified domain, missing key) uses up none and is retried every six hours.

**Booking confirmation email.** A website booking confirmed by payment (or by a free checkout) is marked as owed its email in the same transaction, gets a `BOOKING_CONFIRMATION` record right after it commits, is emailed (the confirmation waits at most 5 s), and is retried by `/api/cron/access` within the same limits. The reservation shows whether it arrived and lets the host resend it (a failed check-in reminder or review invitation too, while it still makes sense) or share the guest's signed booking link by WhatsApp. Manual bookings and bookings the host confirms by hand get no confirmation email, and bookings confirmed before this feature are never emailed retroactively.

**Email setup.** Without a domain verified in Resend, Resend refuses every email to guests, and the reservation shows it (use the WhatsApp button meanwhile). Once you have a domain: verify it in Resend, set `RESEND_FROM_EMAIL` to an address on it and `NEXT_PUBLIC_CONTACT_EMAIL` to the public address, then redeploy. No code change is needed.

**Deploy order.** The Vercel production build applies pending migrations before `next build` (`buildCommand` in `vercel.json` runs `scripts/migrate-production.mjs`), over `DATABASE_URL_UNPOOLED`, or `DATABASE_URL` when that is unset. A failed migration fails the build, so the live version stays; migrations already applied are not rolled back, so keep them compatible with the running code. Previews, CI and `pnpm build` never migrate: elsewhere, run `prisma migrate deploy` before deploying.

**Failed migration.** Prisma records it as failed and every later production build stops with `P3009` until it is resolved; the live version keeps serving. Inspect the database to see what was applied, then run `DATABASE_URL="<direct connection>" pnpm exec prisma migrate resolve --rolled-back <name>` after undoing any partial changes (and fix the migration), or `--applied <name>` after completing them by hand. Then redeploy.

## Abandoned checkout holds

A declined card never cancels a booking: the guest can retry until the 15-minute hold expires. `GET /api/cron/holds` then frees unpaid online holds 15 minutes past their expiry, cancelling the Stripe PaymentIntent first. The same workflow calls it every 30 minutes, and the daily `/api/cron/reminders` cron runs it as a backup. It answers counts only (`207` when some bookings could not be processed, `502` when none could, which fails the run). A paid hold found this way (lost webhook) is confirmed; one that cannot be confirmed alerts the owner and admins. A host cancelling an unpaid online booking cancels its PaymentIntent first and is refused if the payment succeeded, is processing or cannot be checked.

The Stripe webhook endpoint must be subscribed to `payment_intent.succeeded`.

## Scripts

```bash
npm run dev          # Development server
npm run build        # Production build
npm run lint         # ESLint
npm run tech-stack   # Update TECH_STACK.md with current versions

npx prisma studio         # Visual database browser (port 5555)
npx prisma migrate dev    # Apply pending migrations
npx prisma generate       # Regenerate client after schema changes

# Stripe webhook forwarding for local testing:
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

## Architecture

The project follows Screaming Architecture with a domain-driven structure. Business logic lives exclusively in `src/domains/{domain}/services/`, API routes act as thin controllers, and all shared infrastructure (database, auth, utilities) lives in `src/shared/lib/`.

```
src/
├── app/
│   ├── api/               # 48 endpoints organized by domain
│   ├── dashboard/         # Owner dashboard (authenticated)
│   ├── portal/            # Guest portal
│   └── ...                # Public pages
├── components/
│   ├── auth/              # LoginScreen
│   ├── booking/           # SearchCard, search modals
│   ├── dashboard/         # Layout, modals and forms for the dashboard
│   ├── layout/            # Navbar, Footer
│   ├── property/          # PropertyCard, gallery
│   ├── sections/          # Hero, FeaturedProperties, public sections
│   └── ui/                # Reusable primitives
├── domains/
│   ├── booking/services/  # availabilityService, pricingService, reservationService
│   ├── payment/services/  # paymentService
│   ├── notification/services/ # notificationService, emailService
│   ├── review/services/   # reviewService
│   ├── coupon/services/   # couponService
│   ├── guest/services/    # guestService
│   ├── calendar/services/ # icalService
│   └── analytics/services/ # analyticsService
└── shared/lib/            # db, auth, cloudinary, date, rateLimiter, webPush
```

## Business Context

- **Market**: Portugal — EUR, 6% VAT on accommodation
- **Languages**: Portuguese (PT), Spanish (ES), English (EN)
- **Legal framework**: Alojamento Local (AL)
- **Timezone**: `Europe/Lisbon` (UTC+0 / UTC+1 DST)
- **Model**: No platform commissions — direct payment to owner via Stripe

import NextAuth from 'next-auth'
import { PrismaAdapter } from '@auth/prisma-adapter'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import bcrypt from 'bcryptjs'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { Role } from '@/generated/prisma/client'

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())

const OWNER_EMAILS = (process.env.OWNER_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())

/**
 * Returns the appropriate Role for a given email based on env-configured lists.
 * Emails not in ADMIN_EMAILS or OWNER_EMAILS default to GUEST.
 */
function getRoleForEmail(email: string): Role {
  const lower = email.toLowerCase()
  if (ADMIN_EMAILS.includes(lower)) return Role.ADMIN
  if (OWNER_EMAILS.includes(lower)) return Role.OWNER
  return Role.GUEST
}

/** The role in the JWT is re-read from the DB at most this often (bounded staleness). */
const ROLE_REFRESH_MS = 5 * 60 * 1000

/**
 * Lookups are shared per process: parallel requests of one user await the same query, and its
 * result is reused for this long. The token records when the DB was actually read, so the
 * 5-minute bound above is measured from that read, not from when the cache served it.
 */
const ROLE_LOOKUP_TTL_MS = 15 * 1000
const ROLE_CACHE_MAX_ENTRIES = 1000

interface RoleLookup {
  role: Role | null // null: the user no longer exists
  readAt: number
}

const roleCache = new Map<string, RoleLookup>()
const roleInFlight = new Map<string, Promise<RoleLookup>>()

function lookupRole(userId: string, now: number): Promise<RoleLookup> {
  const cached = roleCache.get(userId)
  if (cached && now - cached.readAt < ROLE_LOOKUP_TTL_MS) return Promise.resolve(cached)

  const pending = roleInFlight.get(userId)
  if (pending) return pending

  const lookup = db.user
    .findUnique({ where: { id: userId }, select: { role: true } })
    .then((user): RoleLookup => {
      const result = { role: user?.role ?? null, readAt: Date.now() }
      if (roleCache.size >= ROLE_CACHE_MAX_ENTRIES) {
        for (const [id, entry] of roleCache) {
          if (result.readAt - entry.readAt >= ROLE_LOOKUP_TTL_MS) roleCache.delete(id)
        }
      }
      roleCache.set(userId, result)
      return result
    })
    .finally(() => roleInFlight.delete(userId))
  roleInFlight.set(userId, lookup)
  return lookup
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db),
  session: { strategy: 'jwt' },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  cookies: {
    sessionToken: {
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null

        const user = await db.user.findUnique({
          where: { email: credentials.email as string },
        })

        if (!user || !user.hashedPassword) return null

        const isValid = await bcrypt.compare(
          credentials.password as string,
          user.hashedPassword
        )

        if (!isValid) return null

        return user
      },
    }),
  ],
  events: {
    /**
     * Fires once when a user is first created by the PrismaAdapter.
     * Sets the role based on ADMIN_EMAILS / OWNER_EMAILS env vars.
     * Using events.createUser guarantees the record exists in DB.
     */
    async createUser({ user }) {
      if (user.email) {
        const correctRole = getRoleForEmail(user.email)
        await db.user.update({
          where: { id: user.id },
          data: { role: correctRole },
        })
      }
    },
  },
  callbacks: {
    /**
     * Allow all sign-ins — role-based routing is handled by middleware.
     */
    async signIn() {
      return true
    },

    /**
     * Persists id, role, and email into the JWT on first sign-in.
     * For Credentials: user comes from authorize() with DB role.
     * For Google OAuth: user comes from PrismaAdapter with DB role.
     *
     * On later calls the role is re-read from the DB once ROLE_REFRESH_MS has passed,
     * so a demotion or deletion takes effect without waiting for the token to expire.
     * Returning null ends the session (user deleted).
     */
    async jwt({ token, user }) {
      const now = Date.now()
      if (user) {
        token.id = user.id
        token.role = (user as { role?: string }).role
        token.email = user.email
        token.roleCheckedAt = now
        return token
      }

      const checkedAt = typeof token.roleCheckedAt === 'number' ? token.roleCheckedAt : 0
      if (token.id && now - checkedAt >= ROLE_REFRESH_MS) {
        try {
          const current = await lookupRole(token.id as string, now)
          if (!current.role) return null
          token.role = current.role
          token.roleCheckedAt = current.readAt
        } catch (error) {
          // Keep the current role and retry on the next call
          logError('auth/jwt:role-refresh', error)
        }
      }
      return token
    },

    /**
     * Exposes id, role, and email on the client-side session object.
     */
    async session({ session, token }) {
      if (token) {
        session.user.id = token.id as string
        session.user.role = token.role as string
        session.user.email = token.email as string
      }
      return session
    },
  },
})

declare module 'next-auth' {
  interface Session {
    user: {
      id: string
      role: string
      email: string
      name?: string | null
      image?: string | null
    }
  }
}
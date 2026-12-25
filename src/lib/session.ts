import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import type { UserRole } from '@/generated/prisma/client'

function getEncodedSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_SECRET environment variable must be set (min 16 characters).')
    }
    // Development-only fallback to prevent breaking local dev before .env is configured
    return new TextEncoder().encode('dev-only-sunrise-ephemeral-secret-change-me')
  }
  return new TextEncoder().encode(secret)
}

export type SessionPayload = {
  userId: string
  email: string
  role: UserRole
  expiresAt: string
}

export async function encrypt(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1d')
    .sign(getEncodedSecret())
}

export async function decrypt(session: string | undefined = '') {
  if (!session) return null
  try {
    const { payload } = await jwtVerify(session, getEncodedSecret(), {
      algorithms: ['HS256'],
    })
    return payload as SessionPayload
  } catch {
    return null
  }
}

export async function createSession(userId: string, email: string, role: UserRole) {
  const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000) // 1 day
  const expiresAt = expiresAtDate.toISOString()

  const session = await encrypt({ userId, email, role, expiresAt })
  const cookieStore = await cookies()

  // Set role-specific cookie so multiple roles can log in simultaneously
  cookieStore.set(`session_${role.toLowerCase()}`, session, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    expires: expiresAtDate,
    sameSite: 'lax',
    path: '/',
  })
}

export async function deleteSession(role?: string) {
  const cookieStore = await cookies()
  if (role) {
    cookieStore.delete(`session_${role.toLowerCase()}`)
  } else {
    cookieStore.delete('session_kasir')
    cookieStore.delete('session_apoteker')
    cookieStore.delete('session_owner')
  }
}

export async function verifySession(role?: string) {
  const cookieStore = await cookies()

  if (role) {
    const cookie = cookieStore.get(`session_${role.toLowerCase()}`)?.value
    const session = await decrypt(cookie)
    if (!session?.userId) return { isAuth: false as const }
    return { isAuth: true as const, userId: session.userId, email: session.email, role: session.role }
  }

  // Try checking any active role cookie in priority order
  for (const r of ['owner', 'kasir', 'apoteker'] as const) {
    const cookie = cookieStore.get(`session_${r}`)?.value
    const session = await decrypt(cookie)
    if (session?.userId) {
      return { isAuth: true as const, userId: session.userId, email: session.email, role: session.role }
    }
  }

  return { isAuth: false as const }
}

/**
 * Verifies the JWT session against the live database (user exists, active, role matches).
 * Use in sensitive Server Actions and API Route Handlers.
 */
export async function requireActiveSession(allowedRoles?: UserRole[]) {
  const cookieStore = await cookies()
  const rolesToCheck = allowedRoles && allowedRoles.length > 0
    ? allowedRoles.map(r => r.toLowerCase())
    : ['owner', 'kasir', 'apoteker']

  // Dynamic import avoids edge/proxy bundle issues if Prisma is imported in middleware
  const { default: prisma } = await import('@/lib/prisma')

  for (const roleKey of rolesToCheck) {
    const cookie = cookieStore.get(`session_${roleKey}`)?.value
    const payload = await decrypt(cookie)
    if (!payload?.userId) continue

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, email: true, role: true, isActive: true, employee: { select: { id: true, name: true } } },
    })

    if (!user || !user.isActive) continue
    if (allowedRoles && !allowedRoles.includes(user.role)) continue

    return {
      userId: user.id,
      email: user.email,
      role: user.role,
      employeeId: user.employee?.id || null,
      employeeName: user.employee?.name || null,
    }
  }

  throw new Error('UNAUTHORIZED: Sesi tidak valid atau Anda tidak memiliki akses.')
}

export async function getOptionalSession(preferredRole?: UserRole) {
  try {
    return await requireActiveSession(preferredRole ? [preferredRole] : undefined)
  } catch {
    return null
  }
}

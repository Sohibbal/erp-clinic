'use server'

import prisma from '@/lib/prisma'
import type { UserRole } from '@/generated/prisma/client'
import { createSession, deleteSession, requireActiveSession, verifySession } from '@/lib/session'
import { hashPassword, isLegacySha256Hash, verifyPassword } from '@/lib/password'

// ============================================================
// AUTH — Server Actions
// ============================================================

export async function login(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase()
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: {
      employee: { select: { name: true, imageUrl: true } },
    },
  })

  if (!user || !user.isActive) {
    return { success: false, error: 'Email tidak ditemukan atau akun tidak aktif.' }
  }

  const isValid = verifyPassword(password, user.passwordHash)
  if (!isValid) {
    return { success: false, error: 'Kata sandi salah.' }
  }

  // Seamlessly upgrade legacy SHA-256 hashes to salted scrypt on login
  if (isLegacySha256Hash(user.passwordHash)) {
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: hashPassword(password) },
    })
  }

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
    },
  })

  await createSession(user.id, user.email, user.role)

  return {
    success: true,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      employeeName: user.employee?.name || null,
      employeeImage: user.employee?.imageUrl || null,
    },
  }
}

export async function logout(role?: string) {
  await deleteSession(role)
}

export async function getSystemAccounts() {
  await requireActiveSession(['OWNER'])
  return prisma.user.findMany({
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      employee: { select: { name: true } },
    },
    orderBy: { role: 'asc' },
  })
}

export async function resetPassword(userId: string, newPassword: string) {
  const actor = await requireActiveSession(['OWNER'])
  if (!newPassword || newPassword.length < 6) {
    throw new Error('Kata sandi minimal 6 karakter.')
  }

  const hashedPassword = hashPassword(newPassword)

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: hashedPassword },
  })

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'RESET_PASSWORD',
      entityType: 'User',
      entityId: userId,
    },
  })

  return { success: true }
}

export async function createUser(data: {
  email: string
  password: string
  role: UserRole
  employeeId?: string
}) {
  const actor = await requireActiveSession(['OWNER'])
  if (!data.password || data.password.length < 6) {
    throw new Error('Kata sandi minimal 6 karakter.')
  }

  const hashedPassword = hashPassword(data.password)

  const user = await prisma.user.create({
    data: {
      email: data.email.trim().toLowerCase(),
      passwordHash: hashedPassword,
      role: data.role,
      employeeId: data.employeeId || null,
    },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      employeeId: true,
    },
  })

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'User',
      entityId: user.id,
      newValue: JSON.stringify({ email: user.email, role: user.role }),
    },
  })

  return user
}

export async function getCurrentUserProfile(role: string) {
  const session = await verifySession(role)
  if (!session?.isAuth || !session.userId) return null

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    include: { employee: true },
  })

  if (!user || !user.employee) return null

  const nameParts = user.employee.name.split(' ')
  const initials =
    nameParts.length > 1
      ? nameParts[0].charAt(0) + nameParts[1].charAt(0)
      : user.employee.name.substring(0, 2)

  return {
    name: user.employee.name,
    initials: initials.toUpperCase(),
    imageUrl: user.employee.imageUrl,
  }
}

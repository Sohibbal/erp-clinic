'use server'

import prisma from '@/lib/prisma'
import type { EmployeeRole, EmployeeStatus } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'
import { deleteUploadThingFile } from '@/lib/uploadthing-server'

// ============================================================
// EMPLOYEE — Server Actions
// ============================================================

export async function getEmployees(roleFilter?: EmployeeRole) {
  await requireActiveSession(['OWNER', 'KASIR'])

  return prisma.employee.findMany({
    where: roleFilter ? { role: roleFilter } : {},
    include: {
      user: { select: { email: true, role: true, isActive: true } },
      _count: {
        select: {
          doctorQueues: true,
          therapistQueues: true,
          medicalRecords: true,
        },
      },
    },
    orderBy: { name: 'asc' },
  })
}

export async function getEmployeeById(id: string) {
  await requireActiveSession(['OWNER'])

  return prisma.employee.findUnique({
    where: { id },
    include: {
      user: { select: { email: true, role: true, isActive: true } },
      medicalRecords: { select: { id: true } },
      doctorQueues: { select: { id: true } },
    },
  })
}

export async function createEmployee(data: {
  name: string
  role: EmployeeRole
  specialty: string
  joinDate: string
  phone?: string
  imageUrl?: string | null
  imageKey?: string | null
}) {
  const actor = await requireActiveSession(['OWNER'])

  const employee = await prisma.employee.create({
    data: {
      name: data.name.trim(),
      role: data.role,
      specialty: data.specialty.trim(),
      joinDate: new Date(data.joinDate),
      phone: data.phone?.trim() || null,
      imageUrl: data.imageUrl?.trim() || null,
      imageKey: data.imageKey?.trim() || null,
    },
  })

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'Employee',
      entityId: employee.id,
      newValue: JSON.stringify(employee),
    },
  })

  return employee
}

export async function updateEmployee(
  id: string,
  data: {
    name?: string
    role?: EmployeeRole
    specialty?: string
    joinDate?: string
    phone?: string
    imageUrl?: string | null
    imageKey?: string | null
  }
) {
  const actor = await requireActiveSession(['OWNER'])
  const oldEmployee = await prisma.employee.findUnique({ where: { id } })

  const nextImageUrl =
    data.imageUrl !== undefined ? data.imageUrl?.trim() || null : undefined
  const nextImageKey =
    data.imageKey !== undefined ? data.imageKey?.trim() || null : undefined

  const employee = await prisma.employee.update({
    where: { id },
    data: {
      ...data,
      imageUrl: nextImageUrl,
      imageKey: nextImageKey,
      joinDate: data.joinDate ? new Date(data.joinDate) : undefined,
    },
  })

  // Clean up replaced or removed UploadThing file after DB update succeeds
  if (
    oldEmployee?.imageKey &&
    data.imageKey !== undefined &&
    oldEmployee.imageKey !== nextImageKey
  ) {
    await deleteUploadThingFile(oldEmployee.imageKey)
  }

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'Employee',
      entityId: id,
      oldValue: JSON.stringify(oldEmployee),
      newValue: JSON.stringify(employee),
    },
  })

  return employee
}

export async function toggleEmployeeStatus(id: string) {
  await requireActiveSession(['OWNER'])
  const employee = await prisma.employee.findUnique({ where: { id } })
  if (!employee) throw new Error('Karyawan tidak ditemukan.')

  const newStatus: EmployeeStatus = employee.status === 'ACTIVE' ? 'ON_LEAVE' : 'ACTIVE'

  return prisma.employee.update({
    where: { id },
    data: { status: newStatus },
  })
}

export async function deleteEmployee(id: string) {
  const actor = await requireActiveSession(['OWNER'])
  const employee = await prisma.employee.findUnique({ where: { id } })
  if (!employee) throw new Error('Data karyawan tidak ditemukan.')

  try {
    const deleted = await prisma.$transaction(async (tx) => {
      const removed = await tx.employee.delete({ where: { id } })
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'DELETE',
          entityType: 'Employee',
          entityId: id,
          oldValue: JSON.stringify(employee),
        },
      })
      return removed
    })

    if (employee.imageKey) {
      await deleteUploadThingFile(employee.imageKey)
    }
    return deleted
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code
    if (code === 'P2003') {
      throw new Error('Karyawan masih terhubung dengan akun atau riwayat klinik sehingga tidak dapat dihapus.')
    }
    throw error
  }
}

export async function getDoctors() {
  return prisma.employee.findMany({
    where: { role: 'DOCTOR', status: 'ACTIVE' },
    orderBy: { name: 'asc' },
  })
}

export async function getTherapists() {
  return prisma.employee.findMany({
    where: { role: 'THERAPIST', status: 'ACTIVE' },
    orderBy: { name: 'asc' },
  })
}

export async function getEmployeePerformance() {
  await requireActiveSession(['OWNER'])

  const employees = await prisma.employee.findMany({
    where: {
      role: { in: ['DOCTOR', 'THERAPIST'] },
    },
    include: {
      _count: {
        select: {
          medicalRecords: true,
          therapistQueues: true,
        },
      },
    },
  })

  const performance = employees.map((emp) => ({
    id: emp.id,
    name: emp.name,
    role: emp.role,
    imageUrl: emp.imageUrl,
    patientCount: emp.role === 'DOCTOR' ? emp._count.medicalRecords : emp._count.therapistQueues,
  }))

  return performance.sort((a, b) => b.patientCount - a.patientCount)
}

'use server'

import prisma from '@/lib/prisma'
import type { Gender, PatientStatus } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'

// ============================================================
// PATIENT — Server Actions
// ============================================================

export async function getPatients(search?: string) {
  await requireActiveSession(['OWNER', 'KASIR'])

  const where = search
    ? {
        OR: [
          { name: { contains: search, mode: 'insensitive' as const } },
          { noRM: { contains: search, mode: 'insensitive' as const } },
          { nik: { contains: search, mode: 'insensitive' as const } },
          { phone: { contains: search } },
        ],
      }
    : {}

  const patients = await prisma.patient.findMany({
    where,
    include: {
      queues: {
        include: { doctor: { select: { name: true } }, therapist: { select: { name: true } } },
      },
      medicalRecords: {
        orderBy: { visitDate: 'desc' },
        include: { doctor: { select: { name: true } }, therapist: { select: { name: true } } },
      },
      transactions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: {
          queue: {
            include: { doctor: { select: { name: true } }, therapist: { select: { name: true } } },
          },
          items: {
            include: {
              service: { select: { name: true } },
              product: { select: { name: true } },
            },
          },
        },
      },
    },
    orderBy: { registeredAt: 'desc' },
  })

  return JSON.parse(JSON.stringify(patients))
}

export async function getPatientByNoRM(noRM: string) {
  await requireActiveSession(['OWNER', 'KASIR'])

  const patient = await prisma.patient.findUnique({
    where: { noRM },
    include: {
      queues: {
        include: { doctor: { select: { name: true } }, therapist: { select: { name: true } } },
      },
      medicalRecords: {
        orderBy: { visitDate: 'asc' },
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
          transaction: {
            select: {
              createdAt: true,
              queue: {
                include: {
                  doctor: { select: { name: true } },
                  therapist: { select: { name: true } },
                },
              },
            },
          },
        },
      },
      transactions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: {
          items: {
            include: {
              service: { select: { name: true } },
              product: { select: { name: true } },
            },
          },
        },
      },
    },
  })

  return JSON.parse(JSON.stringify(patient))
}

export async function createPatient(data: {
  nik: string
  name: string
  gender: Gender
  phone: string
  dateOfBirth?: string
  allergies?: string
  guardianName?: string
  occupation?: string
  address?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  // Numeric-safe RM number generation (avoids 'RM-9999' > 'RM-10000' string sort bug)
  try {
    const patient = await prisma.$transaction(async (tx) => {
      const allRMs = await tx.patient.findMany({
        select: { noRM: true },
      })

      let maxNum = 0
      for (const row of allRMs) {
        const match = /^RM-(\d+)$/i.exec(row.noRM)
        if (match) {
          const num = parseInt(match[1], 10)
          if (!Number.isNaN(num) && num > maxNum) maxNum = num
        }
      }

      const noRM = `RM-${String(maxNum + 1).padStart(4, '0')}`

      const created = await tx.patient.create({
        data: {
          noRM,
          nik: data.nik.trim(),
          name: data.name.trim(),
          gender: data.gender,
          phone: data.phone.trim(),
          dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          allergies: data.allergies?.trim() || null,
          guardianName: data.guardianName?.trim() || null,
          occupation: data.occupation?.trim() || null,
          address: data.address?.trim() || null,
          status: 'NEW_PATIENT',
        },
      })

      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'CREATE',
          entityType: 'Patient',
          entityId: created.id,
          newValue: JSON.stringify({ noRM: created.noRM, name: created.name }),
        },
      })

      return created
    })

    return JSON.parse(JSON.stringify(patient))
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code
    if (code === 'P2002') {
      throw new Error('NIK yang dimasukkan sudah terdaftar pada pasien lain.')
    }
    throw error
  }
}

export async function updatePatientStatus(id: string, status: PatientStatus) {
  await requireActiveSession(['OWNER', 'KASIR'])
  return prisma.patient.update({
    where: { id },
    data: { status },
  })
}

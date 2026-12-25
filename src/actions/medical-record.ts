'use server'

import prisma from '@/lib/prisma'
import { requireActiveSession } from '@/lib/session'
import { formatServiceItemsSummary, resolveTransactionHandlers } from '@/lib/transaction-utils'

// ============================================================
// MEDICAL RECORD — Server Actions
// ============================================================

export async function getPatientsWithMedicalRecords() {
  await requireActiveSession(['OWNER', 'KASIR'])

  const patients = await prisma.patient.findMany({
    where: {
      transactions: {
        some: {
          status: 'PAID',
          transactionType: 'CLINIC_SERVICE',
        },
      },
    },
    select: {
      id: true,
      name: true,
      noRM: true,
      nik: true,
    },
    orderBy: {
      name: 'asc',
    },
  })

  return JSON.parse(JSON.stringify(patients))
}

export async function getMedicalRecordsByPatient(patientId: string) {
  await requireActiveSession(['OWNER', 'KASIR'])

  // Only include PAID clinic service transactions (exclude PENDING & RETAIL)
  const transactions = await prisma.transaction.findMany({
    where: {
      patientId,
      status: 'PAID',
      transactionType: 'CLINIC_SERVICE',
    },
    include: {
      patient: {
        select: {
          queues: {
            include: { doctor: { select: { name: true } }, therapist: { select: { name: true } } },
          },
        },
      },
      queue: {
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
        },
      },
      medicalRecords: {
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
        },
      },
      items: {
        include: {
          service: { select: { name: true } },
          product: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  const mappedRecords = transactions.map((tx) => {
    const record = tx.medicalRecords[0]
    const services = tx.items.filter((i) => i.itemType === 'SERVICE')
    const transactionDesc = formatServiceItemsSummary(services, 'Hanya Pembelian Produk')

    const { doctorName, therapistName } = resolveTransactionHandlers(tx)
    const handlers: string[] = []
    if (doctorName) handlers.push(`Dr. ${doctorName.replace(/^Dr\.\s*/i, '')}`)
    if (therapistName) handlers.push(therapistName)
    const handledBy = handlers.length > 0 ? handlers.join(' & ') : null

    return {
      id: tx.id,
      patientId,
      visitDate: tx.createdAt,
      doctor: record?.doctor || null,
      handledBy,
      anamnesis: record?.anamnesis || '',
      diagnosis: record?.diagnosis || '',
      treatment: record?.treatment || '',
      notes: tx.notes || record?.notes || '',
      transactionDesc,
      hasRecord: !!record,
    }
  })

  return JSON.parse(JSON.stringify(mappedRecords))
}

export async function saveMedicalRecord(data: {
  transactionId: string
  patientId: string
  anamnesis: string
  diagnosis: string
  treatment: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  const record = await prisma.$transaction(async (tx) => {
    const existing = await tx.medicalRecord.findFirst({
      where: { transactionId: data.transactionId },
    })

    let saved
    if (existing) {
      saved = await tx.medicalRecord.update({
        where: { id: existing.id },
        data: {
          anamnesis: data.anamnesis,
          diagnosis: data.diagnosis,
          treatment: data.treatment,
        },
      })

      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'UPDATE',
          entityType: 'MedicalRecord',
          entityId: saved.id,
          newValue: JSON.stringify({ updatedFields: ['anamnesis', 'diagnosis', 'treatment'] }),
        },
      })
    } else {
      const txRow = await tx.transaction.findUnique({
        where: { id: data.transactionId },
        include: { queue: true },
      })

      if (!txRow) {
        throw new Error('Transaksi referensi untuk rekam medis tidak ditemukan.')
      }
      if (txRow.patientId && txRow.patientId !== data.patientId) {
        throw new Error('Transaksi tidak sesuai dengan pasien yang dipilih.')
      }

      let doctorId = txRow?.queue?.doctorId || null
      let therapistId = txRow?.queue?.therapistId || null

      if (!txRow?.queueId) {
        const latestQueue = await tx.queue.findFirst({
          where: { patientId: data.patientId },
          orderBy: { createdAt: 'desc' },
        })
        doctorId = latestQueue?.doctorId || null
        therapistId = latestQueue?.therapistId || null
      }

      saved = await tx.medicalRecord.create({
        data: {
          patientId: data.patientId,
          transactionId: data.transactionId,
          doctorId,
          therapistId,
          visitDate: txRow?.createdAt || new Date(),
          anamnesis: data.anamnesis,
          diagnosis: data.diagnosis,
          treatment: data.treatment,
        },
      })

      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'CREATE',
          entityType: 'MedicalRecord',
          entityId: saved.id,
          newValue: JSON.stringify({ message: 'Auto-created during save' }),
        },
      })
    }

    await tx.patient.update({
      where: { id: data.patientId },
      data: { status: 'RETURNING' },
    })

    return saved
  })

  return JSON.parse(JSON.stringify(record))
}

export async function createMedicalRecord(data: {
  patientId: string
  doctorId?: string
  therapistId?: string
  transactionId?: string
  anamnesis?: string
  diagnosis?: string
  treatment?: string
  notes?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  const record = await prisma.medicalRecord.create({
    data: {
      patientId: data.patientId,
      doctorId: data.doctorId || null,
      therapistId: data.therapistId || null,
      transactionId: data.transactionId || null,
      visitDate: new Date(),
      anamnesis: data.anamnesis || null,
      diagnosis: data.diagnosis || null,
      treatment: data.treatment || null,
      notes: data.notes || null,
    },
    include: {
      doctor: { select: { name: true } },
    },
  })

  await prisma.patient.update({
    where: { id: data.patientId },
    data: { status: 'RETURNING' },
  })

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'MedicalRecord',
      entityId: record.id,
      newValue: JSON.stringify(record),
    },
  })

  return JSON.parse(JSON.stringify(record))
}

export async function updateMedicalRecord(
  id: string,
  data: {
    anamnesis?: string
    diagnosis?: string
    treatment?: string
    notes?: string
  }
) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])
  const oldRecord = await prisma.medicalRecord.findUnique({ where: { id } })

  const record = await prisma.medicalRecord.update({
    where: { id },
    data,
  })

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'MedicalRecord',
      entityId: id,
      oldValue: JSON.stringify(oldRecord),
      newValue: JSON.stringify(record),
    },
  })

  return JSON.parse(JSON.stringify(record))
}

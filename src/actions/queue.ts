'use server'

import prisma from '@/lib/prisma'
import type { Prisma, QueueStatus } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'

// ============================================================
// QUEUE — Server Actions
// ============================================================

export async function generateNextInvoiceId(
  tx: Prisma.TransactionClient | typeof prisma,
  now = new Date()
): Promise<string> {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const dateStr = String(now.getDate()).padStart(2, '0')
  const datePrefix = `#INV-${year}${month}${dateStr}-`

  const existing = await tx.transaction.findMany({
    where: { invoiceId: { startsWith: datePrefix } },
    select: { invoiceId: true },
  })

  let maxSeq = 0
  for (const row of existing) {
    const suffix = row.invoiceId.slice(datePrefix.length)
    const seq = parseInt(suffix, 10)
    if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq
  }

  return `${datePrefix}${maxSeq + 1}`
}

export async function getTodayQueue() {
  await requireActiveSession(['OWNER', 'KASIR'])

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)

  return prisma.queue.findMany({
    where: {
      queueDate: { gte: today, lt: tomorrow },
    },
    include: {
      patient: { select: { name: true, noRM: true } },
      doctor: { select: { name: true } },
      therapist: { select: { name: true } },
    },
    orderBy: { queueNumber: 'asc' },
  })
}

export async function addToQueue(data: {
  patientId: string
  doctorId?: string
  therapistId?: string
  serviceName: string
  notes?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)

  const queue = await prisma.$transaction(async (tx) => {
    const lastQueue = await tx.queue.findFirst({
      where: { queueDate: { gte: today, lt: tomorrow } },
      orderBy: { queueNumber: 'desc' },
    })

    const queueNumber = (lastQueue?.queueNumber || 0) + 1

    const createdQueue = await tx.queue.create({
      data: {
        patientId: data.patientId,
        doctorId: data.doctorId || null,
        therapistId: data.therapistId || null,
        serviceName: data.serviceName,
        status: 'WAITING',
        queueNumber,
        queueDate: new Date(),
      },
      include: {
        patient: { select: { name: true, noRM: true } },
        doctor: { select: { name: true } },
        therapist: { select: { name: true } },
      },
    })

    const invoiceId = await generateNextInvoiceId(tx)
    await tx.transaction.create({
      data: {
        invoiceId,
        patientId: data.patientId,
        cashierId: actor.userId,
        queueId: createdQueue.id,
        transactionType: 'CLINIC_SERVICE',
        subtotal: 0,
        discountNominal: 0,
        discountPercent: 0,
        discountPercentAmount: 0,
        discountAmount: 0,
        totalAmount: 0,
        status: 'PENDING',
        notes: data.notes?.trim() || null,
      },
    })

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'CREATE',
        entityType: 'Queue',
        entityId: createdQueue.id,
        newValue: JSON.stringify({
          patientId: data.patientId,
          queueNumber,
          invoiceId,
          status: 'WAITING',
        }),
      },
    })

    return createdQueue
  })

  return JSON.parse(JSON.stringify(queue))
}

export async function updateQueueStatus(id: string, status: QueueStatus) {
  await requireActiveSession(['OWNER', 'KASIR'])
  return prisma.queue.update({
    where: { id },
    data: { status },
  })
}

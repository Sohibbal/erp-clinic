'use server'

import type { UserRole } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'
import { buildCopilotSnapshot } from '@/lib/copilot/context-builder'
import { createBookingInternal } from '@/actions/booking'
import { restockProduct } from '@/actions/product'
import { logAiUsageNonBlocking } from '@/lib/llm/llm-completion'

export async function getCopilotInitialSnapshot(role: UserRole) {
  const session = await requireActiveSession([role])
  const snapshot = await buildCopilotSnapshot(
    session.role,
    session.employeeName || session.email
  )
  return {
    userId: session.userId,
    scope: session.role,
    userName: session.employeeName || session.email,
    snapshot,
  }
}

export async function executeChatBookingAction(payload: {
  guestName: string
  guestPhone?: string
  serviceId?: string
  bookingDate: string
  startTime: string
  notes?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  const booking = await createBookingInternal({
    guestName: payload.guestName,
    guestPhone: payload.guestPhone,
    serviceId: payload.serviceId || undefined,
    bookingDate: payload.bookingDate,
    startTime: payload.startTime,
    estimatedDuration: 60,
    source: 'CHATBOT',
    notes: payload.notes || 'Dibuat melalui Sunrise Copilot',
    userId: actor.userId,
  })

  void logAiUsageNonBlocking({
    userId: actor.userId,
    scope: actor.role,
    source: 'action_card',
    success: true,
  })

  return booking
}

export async function executeChatRestockAction(payload: {
  productId: string
  quantity: number
}) {
  const actor = await requireActiveSession(['OWNER', 'APOTEKER'])
  const updated = await restockProduct(payload.productId, payload.quantity, actor.employeeId || undefined)

  void logAiUsageNonBlocking({
    userId: actor.userId,
    scope: actor.role,
    source: 'action_card',
    success: true,
  })

  return updated
}

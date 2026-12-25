'use server'

import prisma from '@/lib/prisma'
import type { BookingStatus, BookingSource } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'
import { getClinicProfile } from '@/actions/clinic'
import { generateNextInvoiceId } from '@/actions/queue'
import {
  BOOKING_STATUS_META,
  formatBookingDateId,
  generateBookingCode,
  generateTimeSlots,
  getIndonesianDayName,
  getLastPhoneDigits,
  maskDisplayName,
  minutesToTime,
  timeRangesOverlap,
  timeToMinutes,
} from '@/lib/booking-utils'

// ============================================================
// BOOKING — Server Actions
// ============================================================

const ACTIVE_BOOKING_STATUSES: BookingStatus[] = ['BOOKED', 'CONFIRMED', 'CHECKED_IN']

function parseBookingDate(dateStr: string): Date {
  const clean = dateStr.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error('Format tanggal booking tidak valid (gunakan YYYY-MM-DD).')
  }
  return new Date(`${clean}T00:00:00.000Z`)
}

export async function validateOperatingHours(bookingDate: string, startTime: string, endTime: string) {
  const clinic = await getClinicProfile()
  const dayName = getIndonesianDayName(bookingDate)
  const dayRule = clinic.operatingHours.find(
    (h) => h.dayOfWeek.toLowerCase() === dayName.toLowerCase()
  )

  if (dayRule && !dayRule.isOpen) {
    throw new Error(`Klinik tutup pada hari ${dayName}. Silakan pilih tanggal lain.`)
  }

  const startMin = timeToMinutes(startTime)
  const endMin = timeToMinutes(endTime)
  if (startMin < 0 || endMin < 0 || endMin <= startMin) {
    throw new Error('Jam selesai harus lebih besar dari jam mulai.')
  }

  if (dayRule && dayRule.isOpen) {
    const openMin = timeToMinutes(dayRule.openTime)
    const closeMin = timeToMinutes(dayRule.closeTime)
    if (openMin < 0 || closeMin <= openMin) {
      throw new Error(
        `Jam operasional hari ${dayName} belum diatur dengan benar (${dayRule.openTime} - ${dayRule.closeTime}). Silakan perbarui di Pengaturan Klinik.`
      )
    }
    if (startMin < openMin || endMin > closeMin) {
      throw new Error(
        `Jadwal di luar jam operasional hari ${dayName} (${dayRule.openTime} - ${dayRule.closeTime}).`
      )
    }
  }
}

export async function getBookings(filters?: {
  month?: string // YYYY-MM
  date?: string // YYYY-MM-DD
  doctorId?: string
  therapistId?: string
  status?: BookingStatus | 'ALL'
}) {
  await requireActiveSession(['OWNER', 'KASIR'])

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: Record<string, any> = {}

  if (filters?.date) {
    where.bookingDate = parseBookingDate(filters.date)
  } else if (filters?.month && /^\d{4}-\d{2}$/.test(filters.month)) {
    const [y, m] = filters.month.split('-').map(Number)
    const start = new Date(Date.UTC(y, m - 1, 1))
    const end = new Date(Date.UTC(y, m, 0))
    where.bookingDate = { gte: start, lte: end }
  }

  if (filters?.doctorId && filters.doctorId !== 'ALL') {
    where.doctorId = filters.doctorId
  }
  if (filters?.therapistId && filters.therapistId !== 'ALL') {
    where.therapistId = filters.therapistId
  }
  if (filters?.status && filters.status !== 'ALL') {
    where.status = filters.status
  }

  const bookings = await prisma.booking.findMany({
    where,
    include: {
      patient: { select: { id: true, name: true, noRM: true, phone: true } },
      service: { select: { id: true, name: true, basePrice: true } },
      doctor: { select: { id: true, name: true } },
      therapist: { select: { id: true, name: true } },
      queue: {
        select: {
          id: true,
          queueNumber: true,
          status: true,
          transaction: { select: { id: true, invoiceId: true, status: true } },
        },
      },
    },
    orderBy: [{ bookingDate: 'asc' }, { startTime: 'asc' }],
  })

  return JSON.parse(JSON.stringify(bookings))
}

export async function getAvailableBookingSlots(params: {
  bookingDate: string
  doctorId?: string
  therapistId?: string
  durationMinutes?: number
}) {
  const clinic = await getClinicProfile()
  const dayName = getIndonesianDayName(params.bookingDate)
  const dayRule = clinic.operatingHours.find(
    (h) => h.dayOfWeek.toLowerCase() === dayName.toLowerCase()
  )

  if (dayRule && !dayRule.isOpen) {
    return { isOpen: false, dayName, openTime: null, closeTime: null, slots: [] as string[] }
  }

  const openTime = dayRule?.openTime || '09:00'
  const closeTime = dayRule?.closeTime || '18:00'
  const duration = Math.max(30, Number(params.durationMinutes || 60))
  const allSlots = generateTimeSlots(openTime, closeTime, 30)

  const parsedDate = parseBookingDate(params.bookingDate)
  const orConds = []
  if (params.doctorId) orConds.push({ doctorId: params.doctorId })
  if (params.therapistId) orConds.push({ therapistId: params.therapistId })

  const activeBookings =
    orConds.length > 0
      ? await prisma.booking.findMany({
          where: {
            bookingDate: parsedDate,
            status: { in: ACTIVE_BOOKING_STATUSES },
            OR: orConds,
          },
          select: { startTime: true, endTime: true },
        })
      : []

  const closeMin = timeToMinutes(closeTime)
  const availableSlots = allSlots.filter((slot) => {
    const slotStartMin = timeToMinutes(slot)
    const slotEndMin = slotStartMin + duration
    if (slotEndMin > closeMin) return false
    const slotEnd = minutesToTime(slotEndMin)
    return !activeBookings.some((b) => timeRangesOverlap(slot, slotEnd, b.startTime, b.endTime))
  })

  return { isOpen: true, dayName, openTime, closeTime, slots: availableSlots }
}

export async function createBookingInternal(data: {
  patientId?: string
  guestName?: string
  guestPhone?: string
  serviceId?: string
  doctorId?: string
  therapistId?: string
  bookingDate: string
  startTime: string
  estimatedDuration?: number
  source?: BookingSource
  notes?: string
  userId?: string | null
  allowOutsideOperatingCheck?: boolean
}) {
  const duration = Math.max(15, Math.min(240, Math.round(Number(data.estimatedDuration || 60))))
  const startMin = timeToMinutes(data.startTime)
  if (startMin < 0) throw new Error('Jam mulai tidak valid.')
  const endTime = minutesToTime(startMin + duration)

  if (!data.allowOutsideOperatingCheck) {
    await validateOperatingHours(data.bookingDate, data.startTime, endTime)
  }

  if (!data.patientId && !data.guestName?.trim()) {
    throw new Error('Pilih pasien terdaftar atau isi nama tamu.')
  }

  const bookingDateObj = parseBookingDate(data.bookingDate)

  const booking = await prisma.$transaction(async (tx) => {
    // Check doctor/therapist overlap
    const conflictOr = []
    if (data.doctorId) conflictOr.push({ doctorId: data.doctorId })
    if (data.therapistId) conflictOr.push({ therapistId: data.therapistId })

    if (conflictOr.length > 0) {
      const sameDayBookings = await tx.booking.findMany({
        where: {
          bookingDate: bookingDateObj,
          status: { in: ACTIVE_BOOKING_STATUSES },
          OR: conflictOr,
        },
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
        },
      })

      for (const existing of sameDayBookings) {
        if (timeRangesOverlap(data.startTime, endTime, existing.startTime, existing.endTime)) {
          const staff =
            existing.doctorId === data.doctorId && data.doctorId
              ? existing.doctor?.name || 'Dokter'
              : existing.therapist?.name || 'Terapis'
          throw new Error(
            `Jadwal bentrok! ${staff} sudah ada booking pada jam ${existing.startTime}–${existing.endTime}.`
          )
        }
      }
    }

    let bookingCode = generateBookingCode(data.bookingDate)
    for (let attempt = 0; attempt < 8; attempt++) {
      const taken = await tx.booking.findUnique({
        where: { bookingCode },
        select: { id: true },
      })
      if (!taken) break
      bookingCode = generateBookingCode(data.bookingDate)
    }

    const created = await tx.booking.create({
      data: {
        patientId: data.patientId || null,
        guestName: data.guestName?.trim() || null,
        guestPhone: data.guestPhone?.trim() || null,
        serviceId: data.serviceId || null,
        doctorId: data.doctorId || null,
        therapistId: data.therapistId || null,
        bookingDate: bookingDateObj,
        startTime: data.startTime,
        endTime,
        estimatedDuration: duration,
        status: 'BOOKED',
        source: data.source || 'WALK_IN',
        bookingCode,
        notes: data.notes?.trim() || null,
      },
      include: {
        patient: { select: { id: true, name: true, noRM: true, phone: true } },
        service: { select: { id: true, name: true, basePrice: true } },
        doctor: { select: { id: true, name: true } },
        therapist: { select: { id: true, name: true } },
      },
    })

    await tx.auditLog.create({
      data: {
        userId: data.userId || null,
        action: 'CREATE',
        entityType: 'Booking',
        entityId: created.id,
        newValue: JSON.stringify({
          bookingCode: created.bookingCode,
          bookingDate: data.bookingDate,
          startTime: data.startTime,
          endTime,
          source: created.source,
          status: created.status,
        }),
      },
    })

    return created
  })

  return JSON.parse(JSON.stringify(booking))
}

export async function createBooking(data: {
  patientId?: string
  guestName?: string
  guestPhone?: string
  serviceId?: string
  doctorId?: string
  therapistId?: string
  bookingDate: string
  startTime: string
  estimatedDuration?: number
  source?: BookingSource
  notes?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])
  return createBookingInternal({ ...data, userId: actor.userId })
}

export async function updateBooking(
  id: string,
  data: {
    patientId?: string | null
    guestName?: string | null
    guestPhone?: string | null
    serviceId?: string | null
    doctorId?: string | null
    therapistId?: string | null
    bookingDate?: string
    startTime?: string
    estimatedDuration?: number
    status?: BookingStatus
    source?: BookingSource
    notes?: string | null
    feedbackNote?: string | null
  }
) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.booking.findUnique({ where: { id } })
    if (!existing) throw new Error('Booking tidak ditemukan.')

    const nextDateStr =
      data.bookingDate || existing.bookingDate.toISOString().slice(0, 10)
    const nextStartTime = data.startTime || existing.startTime
    const nextDuration = Math.max(
      15,
      Math.min(240, Math.round(Number(data.estimatedDuration ?? existing.estimatedDuration)))
    )
    const startMin = timeToMinutes(nextStartTime)
    if (startMin < 0) throw new Error('Jam mulai tidak valid.')
    const nextEndTime = minutesToTime(startMin + nextDuration)
    const nextStatus = data.status ?? existing.status
    const nextDoctorId = data.doctorId !== undefined ? data.doctorId : existing.doctorId
    const nextTherapistId =
      data.therapistId !== undefined ? data.therapistId : existing.therapistId

    const isStillActive = ACTIVE_BOOKING_STATUSES.includes(nextStatus)
    if (isStillActive && (data.bookingDate || data.startTime || data.estimatedDuration || data.doctorId !== undefined || data.therapistId !== undefined)) {
      await validateOperatingHours(nextDateStr, nextStartTime, nextEndTime)

      const conflictOr = []
      if (nextDoctorId) conflictOr.push({ doctorId: nextDoctorId })
      if (nextTherapistId) conflictOr.push({ therapistId: nextTherapistId })

      if (conflictOr.length > 0) {
        const sameDayBookings = await tx.booking.findMany({
          where: {
            id: { not: id },
            bookingDate: parseBookingDate(nextDateStr),
            status: { in: ACTIVE_BOOKING_STATUSES },
            OR: conflictOr,
          },
          include: {
            doctor: { select: { name: true } },
            therapist: { select: { name: true } },
          },
        })

        for (const other of sameDayBookings) {
          if (timeRangesOverlap(nextStartTime, nextEndTime, other.startTime, other.endTime)) {
            const staff =
              other.doctorId === nextDoctorId && nextDoctorId
                ? other.doctor?.name || 'Dokter'
                : other.therapist?.name || 'Terapis'
            throw new Error(
              `Jadwal bentrok! ${staff} sudah ada booking pada jam ${other.startTime}–${other.endTime}.`
            )
          }
        }
      }
    }

    const saved = await tx.booking.update({
      where: { id },
      data: {
        ...(data.patientId !== undefined ? { patientId: data.patientId } : {}),
        ...(data.guestName !== undefined ? { guestName: data.guestName?.trim() || null } : {}),
        ...(data.guestPhone !== undefined ? { guestPhone: data.guestPhone?.trim() || null } : {}),
        ...(data.serviceId !== undefined ? { serviceId: data.serviceId } : {}),
        ...(data.doctorId !== undefined ? { doctorId: data.doctorId } : {}),
        ...(data.therapistId !== undefined ? { therapistId: data.therapistId } : {}),
        bookingDate: parseBookingDate(nextDateStr),
        startTime: nextStartTime,
        endTime: nextEndTime,
        estimatedDuration: nextDuration,
        status: nextStatus,
        ...(data.source ? { source: data.source } : {}),
        ...(data.notes !== undefined ? { notes: data.notes?.trim() || null } : {}),
        ...(data.feedbackNote !== undefined
          ? { feedbackNote: data.feedbackNote?.trim() || null }
          : {}),
      },
      include: {
        patient: { select: { id: true, name: true, noRM: true, phone: true } },
        service: { select: { id: true, name: true, basePrice: true } },
        doctor: { select: { id: true, name: true } },
        therapist: { select: { id: true, name: true } },
      },
    })

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'Booking',
        entityId: id,
        oldValue: JSON.stringify({ status: existing.status, startTime: existing.startTime }),
        newValue: JSON.stringify({ status: saved.status, startTime: saved.startTime }),
      },
    })

    return saved
  })

  return JSON.parse(JSON.stringify(updated))
}

export async function checkInBookingToQueue(bookingId: string, overridePatientId?: string) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  const result = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: {
        service: { select: { id: true, name: true } },
        patient: { select: { id: true, name: true } },
      },
    })

    if (!booking) throw new Error('Booking tidak ditemukan.')
    if (booking.queueId) {
      throw new Error('Booking ini sudah pernah di-check-in ke antrean.')
    }
    if (booking.status === 'CANCELLED' || booking.status === 'NO_SHOW' || booking.status === 'COMPLETED') {
      throw new Error('Status booking tidak dapat di-check-in.')
    }

    const patientId = overridePatientId || booking.patientId
    if (!patientId) {
      throw new Error(
        'Pasien tamu belum terdaftar. Pilih pasien terdaftar atau daftarkan pasien baru terlebih dahulu.'
      )
    }

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const tomorrow = new Date(today)
    tomorrow.setDate(tomorrow.getDate() + 1)

    const lastQueue = await tx.queue.findFirst({
      where: { queueDate: { gte: today, lt: tomorrow } },
      orderBy: { queueNumber: 'desc' },
    })

    const queueNumber = (lastQueue?.queueNumber || 0) + 1

    const queue = await tx.queue.create({
      data: {
        patientId,
        doctorId: booking.doctorId || null,
        therapistId: booking.therapistId || null,
        serviceName: booking.service?.name || 'Konsultasi / Treatment',
        status: 'WAITING',
        queueNumber,
        estimatedTime: booking.startTime,
        queueDate: new Date(),
      },
    })

    const invoiceId = await generateNextInvoiceId(tx)
    const transaction = await tx.transaction.create({
      data: {
        invoiceId,
        patientId,
        cashierId: actor.userId,
        queueId: queue.id,
        transactionType: 'CLINIC_SERVICE',
        subtotal: 0,
        discountNominal: 0,
        discountPercent: 0,
        discountPercentAmount: 0,
        discountAmount: 0,
        totalAmount: 0,
        status: 'PENDING',
        notes: booking.notes || null,
      },
    })

    const updatedBooking = await tx.booking.update({
      where: { id: bookingId },
      data: {
        patientId,
        queueId: queue.id,
        status: 'CHECKED_IN',
      },
    })

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'Booking',
        entityId: bookingId,
        newValue: JSON.stringify({ status: 'CHECKED_IN', queueId: queue.id, invoiceId }),
      },
    })

    return { booking: updatedBooking, queue, transaction }
  })

  return JSON.parse(JSON.stringify(result))
}

export async function deleteBooking(id: string) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  const existing = await prisma.booking.findUnique({ where: { id } })
  if (!existing) throw new Error('Booking tidak ditemukan.')
  if (existing.queueId) {
    throw new Error('Booking yang sudah check-in tidak dapat dihapus. Ubah status menjadi Dibatalkan jika perlu.')
  }

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'DELETE',
      entityType: 'Booking',
      entityId: id,
      oldValue: JSON.stringify(existing),
    },
  })

  await prisma.booking.delete({ where: { id } })
  return { success: true }
}

/**
 * Returns unconfirmed bookings submitted via the Chatbot (status BOOKED) across all dates
 * so Kasir & Owner immediately notice new reservations in the sidebar and calendar toolbar.
 */
export async function getPendingChatbotBookings() {
  await requireActiveSession(['OWNER', 'KASIR'])

  const rows = await prisma.booking.findMany({
    where: {
      source: 'CHATBOT',
      status: 'BOOKED',
    },
    select: {
      id: true,
      bookingCode: true,
      guestName: true,
      bookingDate: true,
      startTime: true,
      patient: { select: { name: true } },
      service: { select: { name: true } },
    },
    orderBy: [{ bookingDate: 'asc' }, { startTime: 'asc' }],
  })

  return {
    count: rows.length,
    items: rows.map((r) => ({
      id: r.id,
      bookingCode: r.bookingCode || null,
      displayName: r.patient?.name || r.guestName || 'Tamu',
      serviceName: r.service?.name || 'Konsultasi Umum',
      bookingDate: r.bookingDate.toISOString().slice(0, 10),
      startTime: r.startTime,
    })),
  }
}

/**
 * Public-safe booking status lookup by bookingCode + optional last 4 digits of phone.
 * Strictly omits internal clinic notes, full phone number, NIK, address, and medical records.
 */
export async function lookupPublicBookingStatus(
  rawCode: string,
  rawPhoneLast4?: string | null
) {
  const normalized = (rawCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  const codeMatch = /^BK(\d{4})([A-Z0-9]{4})$/.exec(normalized)
  if (!codeMatch) {
    return { ok: false as const, notFound: true, bookingCode: (rawCode || '').trim().toUpperCase() }
  }
  const bookingCode = `BK-${codeMatch[1]}-${codeMatch[2]}`

  const row = await prisma.booking.findUnique({
    where: { bookingCode },
    select: {
      bookingCode: true,
      guestName: true,
      guestPhone: true,
      bookingDate: true,
      startTime: true,
      endTime: true,
      status: true,
      feedbackNote: true,
      patient: { select: { name: true, phone: true } },
      service: { select: { name: true } },
      doctor: { select: { name: true } },
      therapist: { select: { name: true } },
    },
  })

  if (!row) {
    return { ok: false as const, notFound: true, bookingCode }
  }

  const storedPhone = row.patient?.phone || row.guestPhone || ''
  const storedLast4 = getLastPhoneDigits(storedPhone, 4)

  if (storedLast4) {
    const providedLast4 = getLastPhoneDigits(rawPhoneLast4 || '', 4)
    if (!providedLast4) {
      return { ok: false as const, needsPhone: true, bookingCode }
    }
    if (providedLast4 !== storedLast4) {
      return { ok: false as const, notFound: true, bookingCode }
    }
  }

  const dateKey = row.bookingDate.toISOString().slice(0, 10)
  return {
    ok: true as const,
    booking: {
      bookingCode: row.bookingCode || bookingCode,
      displayName: maskDisplayName(row.patient?.name || row.guestName),
      status: row.status,
      statusLabel: BOOKING_STATUS_META[row.status]?.label || row.status,
      bookingDate: dateKey,
      bookingDateLabel: formatBookingDateId(dateKey),
      startTime: row.startTime,
      endTime: row.endTime,
      serviceName: row.service?.name || 'Konsultasi / Treatment',
      staffName: [row.doctor?.name, row.therapist?.name].filter(Boolean).join(' & ') || null,
      feedbackNote: row.feedbackNote || null,
    },
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { createBookingInternal } from '@/actions/booking'
import { normalizePhoneToWa } from '@/lib/booking-utils'

const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX = 5
const bookingRateMap = new Map<string, number[]>()

function isLimited(ip: string): boolean {
  const now = Date.now()
  const timestamps = (bookingRateMap.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS)
  if (timestamps.length >= RATE_LIMIT_MAX) {
    bookingRateMap.set(ip, timestamps)
    return true
  }
  timestamps.push(now)
  bookingRateMap.set(ip, timestamps)
  return false
}

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'

  if (isLimited(ip)) {
    return NextResponse.json(
      { error: 'Terlalu banyak permintaan booking. Mohon coba beberapa saat lagi.' },
      { status: 429 }
    )
  }

  let body: {
    guestName?: unknown
    guestPhone?: unknown
    serviceId?: unknown
    bookingDate?: unknown
    startTime?: unknown
    notes?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Format JSON tidak valid.' }, { status: 400 })
  }

  const guestName = typeof body.guestName === 'string' ? body.guestName.trim() : ''
  const guestPhone = typeof body.guestPhone === 'string' ? body.guestPhone.trim() : ''
  const bookingDate = typeof body.bookingDate === 'string' ? body.bookingDate.trim() : ''
  const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '10:00'
  const serviceId = typeof body.serviceId === 'string' && body.serviceId ? body.serviceId : undefined
  const notes = typeof body.notes === 'string' ? body.notes.slice(0, 300) : 'Permintaan booking dari Chatbot Landing Page'

  if (!guestName || !bookingDate) {
    return NextResponse.json(
      { error: 'Nama dan tanggal booking wajib diisi.' },
      { status: 400 }
    )
  }

  if (!normalizePhoneToWa(guestPhone)) {
    return NextResponse.json(
      { error: 'Nomor WhatsApp/HP wajib diisi minimal 9 digit agar tim kami bisa mengonfirmasi jadwal Anda.' },
      { status: 400 }
    )
  }

  try {
    const booking = await createBookingInternal({
      guestName,
      guestPhone: guestPhone || undefined,
      serviceId,
      bookingDate,
      startTime,
      estimatedDuration: 60,
      source: 'CHATBOT',
      notes,
    })

    return NextResponse.json({
      success: true,
      bookingId: booking.id,
      bookingCode: booking.bookingCode,
      bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat permintaan booking.' },
      { status: 400 }
    )
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { lookupPublicBookingStatus } from '@/actions/booking'

const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX = 15
const MAX_TRACKED_KEYS = 1000
const statusRateMap = new Map<string, number[]>()

function isLimited(ip: string): boolean {
  const now = Date.now()
  if (statusRateMap.size > MAX_TRACKED_KEYS) {
    const oldest = statusRateMap.keys().next().value
    if (oldest) statusRateMap.delete(oldest)
  }
  const timestamps = (statusRateMap.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS)
  if (timestamps.length >= RATE_LIMIT_MAX) {
    statusRateMap.set(ip, timestamps)
    return true
  }
  timestamps.push(now)
  statusRateMap.set(ip, timestamps)
  return false
}

export async function GET(req: NextRequest) {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'

  if (isLimited(ip)) {
    return NextResponse.json(
      { error: 'Terlalu banyak percobaan cek status. Mohon tunggu sebentar.' },
      { status: 429 }
    )
  }

  const code = req.nextUrl.searchParams.get('code')?.trim() || ''
  const phone = req.nextUrl.searchParams.get('phone')?.trim() || ''

  if (!code) {
    return NextResponse.json(
      { error: 'Kode booking wajib diisi.' },
      { status: 400 }
    )
  }

  try {
    const result = await lookupPublicBookingStatus(code, phone || null)

    if (result.ok) {
      return NextResponse.json({
        found: true,
        needsPhone: false,
        booking: result.booking,
      })
    }

    if (result.needsPhone) {
      return NextResponse.json({
        found: false,
        needsPhone: true,
        bookingCode: result.bookingCode,
      })
    }

    return NextResponse.json(
      {
        found: false,
        needsPhone: false,
        error: 'Booking tidak ditemukan atau 4 digit terakhir nomor HP tidak sesuai.',
      },
      { status: 404 }
    )
  } catch {
    return NextResponse.json(
      { error: 'Gagal memeriksa status booking saat ini.' },
      { status: 500 }
    )
  }
}

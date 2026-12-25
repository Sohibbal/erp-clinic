export const DAY_NAMES_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const

export const WEEK_DAY_ORDER_ID = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
] as const

export function sortOperatingHours<T extends { dayOfWeek: string }>(hours: T[]): T[] {
  return [...hours].sort((a, b) => {
    const idxA = WEEK_DAY_ORDER_ID.findIndex(
      (d) => d.toLowerCase() === (a.dayOfWeek || '').trim().toLowerCase()
    )
    const idxB = WEEK_DAY_ORDER_ID.findIndex(
      (d) => d.toLowerCase() === (b.dayOfWeek || '').trim().toLowerCase()
    )
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB)
  })
}

export function getIndonesianDayName(dateStrOrDate: string | Date): string {
  const d =
    typeof dateStrOrDate === 'string'
      ? new Date(`${dateStrOrDate.slice(0, 10)}T12:00:00`)
      : dateStrOrDate
  return DAY_NAMES_ID[d.getDay()] || 'Senin'
}

export function timeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim())
  if (!match) return -1
  const h = Number(match[1])
  const m = Number(match[2])
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1
  return h * 60 + m
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)))
  const h = Math.floor(clamped / 60)
  const m = clamped % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function timeRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const a1 = timeToMinutes(startA)
  const a2 = timeToMinutes(endA)
  const b1 = timeToMinutes(startB)
  const b2 = timeToMinutes(endB)
  if (a1 < 0 || a2 < 0 || b1 < 0 || b2 < 0) return false
  return a1 < b2 && b1 < a2
}

export function generateTimeSlots(openTime = '09:00', closeTime = '18:00', stepMinutes = 30): string[] {
  const start = timeToMinutes(openTime)
  const end = timeToMinutes(closeTime)
  if (start < 0 || end < 0 || start >= end) return []
  const slots: string[] = []
  for (let m = start; m < end; m += stepMinutes) {
    slots.push(minutesToTime(m))
  }
  return slots
}

export function toDateKey(date: Date | string): string {
  if (typeof date === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(date)) return date.slice(0, 10)
    const parsed = new Date(date)
    if (!Number.isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`
    }
    return date
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export const BOOKING_STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; dot: string }
> = {
  BOOKED: { label: 'Terjadwal', bg: 'bg-amber-100', text: 'text-amber-800', dot: 'bg-amber-500' },
  CONFIRMED: { label: 'Dikonfirmasi', bg: 'bg-blue-100', text: 'text-blue-800', dot: 'bg-blue-500' },
  CHECKED_IN: { label: 'Check-In', bg: 'bg-purple-100', text: 'text-purple-800', dot: 'bg-purple-500' },
  COMPLETED: { label: 'Selesai', bg: 'bg-green-100', text: 'text-green-800', dot: 'bg-green-600' },
  CANCELLED: { label: 'Dibatalkan', bg: 'bg-red-100', text: 'text-red-700', dot: 'bg-red-500' },
  NO_SHOW: { label: 'Tidak Hadir', bg: 'bg-stone-200', text: 'text-stone-700', dot: 'bg-stone-500' },
}

const BOOKING_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function generateBookingCode(dateStr?: string): string {
  const clean = dateStr && /^\d{4}-\d{2}/.test(dateStr) ? dateStr : toDateKey(new Date())
  const yy = clean.slice(2, 4)
  const mm = clean.slice(5, 7)
  let suffix = ''
  for (let i = 0; i < 4; i++) {
    suffix += BOOKING_CODE_CHARS[Math.floor(Math.random() * BOOKING_CODE_CHARS.length)]
  }
  return `BK-${yy}${mm}-${suffix}`
}

export function normalizePhoneToWa(phone?: string | null): string {
  const digits = (phone || '').replace(/\D/g, '')
  if (digits.length < 9) return ''
  if (digits.startsWith('62')) return digits
  if (digits.startsWith('0')) return `62${digits.slice(1)}`
  if (digits.startsWith('8')) return `62${digits}`
  return digits
}

export function getLastPhoneDigits(phone?: string | null, count = 4): string {
  const digits = (phone || '').replace(/\D/g, '')
  if (digits.length < count) return ''
  return digits.slice(-count)
}

export function maskDisplayName(name?: string | null): string {
  const trimmed = (name || '').trim()
  if (!trimmed) return 'Tamu'
  const parts = trimmed.split(/\s+/)
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[1][0].toUpperCase()}.`
}

export function formatBookingDateId(dateStr: string): string {
  const clean = toDateKey(dateStr)
  const [y, m, d] = clean.split('-').map(Number)
  if (!y || !m || !d) return clean
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ]
  return `${getIndonesianDayName(clean)}, ${d} ${months[m - 1] || ''} ${y}`
}

export function buildBookingWhatsAppUrl(params: {
  phone?: string | null
  name: string
  bookingCode?: string | null
  serviceName?: string | null
  bookingDate: string
  startTime: string
  endTime: string
  staffName?: string | null
  status: string
  feedbackNote?: string | null
  clinicName?: string
}): string | null {
  const waNumber = normalizePhoneToWa(params.phone)
  if (!waNumber) return null

  const clinic = params.clinicName || 'Sunrise Healthy Skin & Anti Aging'
  const service = params.serviceName || 'Konsultasi / Treatment'
  const dateLabel = formatBookingDateId(params.bookingDate)
  const codePart = params.bookingCode ? ` (*${params.bookingCode}*)` : ''
  const staffPart = params.staffName ? `\n• Dokter/Terapis: ${params.staffName}` : ''
  const notePart = params.feedbackNote?.trim()
    ? `\n\nCatatan dari klinik:\n${params.feedbackNote.trim()}`
    : ''

  let body = ''
  switch (params.status) {
    case 'CONFIRMED':
      body = `Halo Kak ${params.name}, booking Anda${codePart} di *${clinic}* sudah *DIKONFIRMASI*.\n\n• Layanan: ${service}\n• Jadwal: ${dateLabel}\n• Jam: ${params.startTime}–${params.endTime}${staffPart}${notePart}\n\nMohon hadir 10 menit sebelum jadwal ya Kak. Sampai jumpa!`
      break
    case 'CANCELLED':
      body = `Halo Kak ${params.name}, mohon maaf jadwal booking Anda${codePart} di *${clinic}* (${service}, ${dateLabel} jam ${params.startTime}–${params.endTime}) saat ini *DIBATALKAN*.${notePart}\n\nJika ingin mengatur jadwal ulang, silakan balas pesan ini ya Kak.`
      break
    case 'NO_SHOW':
      body = `Halo Kak ${params.name}, kami menginformasikan bahwa jadwal booking Anda${codePart} di *${clinic}* (${service}, ${dateLabel} jam ${params.startTime}) belum sempat dihadiri.${notePart}\n\nBila Kakak ingin menjadwalkan ulang, silakan kabari kami ya.`
      break
    case 'CHECKED_IN':
    case 'COMPLETED':
      body = `Terima kasih sudah berkunjung ke *${clinic}*, Kak ${params.name}!${codePart}${notePart}\n\nSemoga puas dengan perawatan ${service} hari ini. Jika ada pertanyaan lanjutan, silakan hubungi kami.`
      break
    default:
      body = `Halo Kak ${params.name}, permintaan booking Anda${codePart} di *${clinic}* sudah kami terima.\n\n• Layanan: ${service}\n• Jadwal: ${dateLabel}\n• Jam: ${params.startTime}–${params.endTime}${staffPart}${notePart}\n\nTim kami akan segera mengonfirmasi ketersediaan jadwalnya ya Kak.`
      break
  }

  return `https://wa.me/${waNumber}?text=${encodeURIComponent(body)}`
}

export interface ParsedBookingStatusQuery {
  code: string | null
  last4: string | null
  isIntent: boolean
}

export function extractBookingStatusQuery(text: string): ParsedBookingStatusQuery {
  const clean = (text || '').trim()
  const lower = clean.toLowerCase()

  // Match BK-2612-A7K2 or BK2612A7K2 (case-insensitive)
  const codeMatch = /\b(BK)[-\s]?(\d{4})[-\s]?([A-Z0-9]{4})\b/i.exec(clean)
  const code = codeMatch
    ? `BK-${codeMatch[2].toUpperCase()}-${codeMatch[3].toUpperCase()}`
    : null

  // Remove the code before searching for trailing phone / 4 digits
  const withoutCode = codeMatch
    ? `${clean.slice(0, codeMatch.index)} ${clean.slice(codeMatch.index + codeMatch[0].length)}`
    : clean

  let last4: string | null = null
  const fullPhoneMatch = /(?:\+?62|0)8\d{7,12}/.exec(withoutCode.replace(/[\s-]/g, ''))
  if (fullPhoneMatch) {
    last4 = getLastPhoneDigits(fullPhoneMatch[0], 4)
  } else {
    const fourDigitMatch = /\b(\d{4})\b/.exec(withoutCode)
    if (fourDigitMatch) {
      // Avoid mistaking a calendar year like 2026 only when user clearly says booking without phone keyword
      const candidate = fourDigitMatch[1]
      const hasPhoneKeyword = /(hp|wa|whatsapp|telepon|telp|nomor|no\.?|digit|akhir)/i.test(withoutCode)
      if (hasPhoneKeyword || !/^20[2-3]\d$/.test(candidate)) {
        last4 = candidate
      }
    }
  }

  const isIntent =
    Boolean(code) ||
    /(cek|status|pantau|lihat|gimana|bagaimana|konfirmasi|balasan|progress|sudah di.?acc|sudah dikonfirmasi).*(booking|reservasi|jadwal|kode)/i.test(lower) ||
    /(booking|reservasi).*(kode|status|sudah|dikonfirmasi|acc|diterima)/i.test(lower)

  return { code, last4, isIntent }
}

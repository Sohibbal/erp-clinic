import { NextRequest, NextResponse } from 'next/server'
import { lookupPublicBookingStatus } from '@/actions/booking'
import { extractBookingStatusQuery } from '@/lib/booking-utils'
import { buildCopilotSnapshot } from '@/lib/copilot/context-builder'
import { buildSystemPrompt } from '@/lib/copilot/prompt-builder'
import { generateLocalReply } from '@/lib/copilot/local-copilot'
import { requestLlmCompletion, logAiUsageNonBlocking } from '@/lib/llm/llm-completion'

function formatStatusReply(
  result: Awaited<ReturnType<typeof lookupPublicBookingStatus>>
): string {
  if (result.ok) {
    const b = result.booking
    const statusHint: Record<string, string> = {
      BOOKED: 'Permintaan Anda sudah masuk dan sedang menunggu konfirmasi tim kami.',
      CONFIRMED: 'Jadwal Anda sudah **terkonfirmasi**. Mohon hadir 10 menit sebelum jam mulai ya!',
      CHECKED_IN: 'Anda sudah tercatat check-in di klinik.',
      COMPLETED: 'Kunjungan dan perawatan Anda sudah selesai. Terima kasih telah berkunjung!',
      CANCELLED: 'Jadwal ini telah dibatalkan. Silakan buat permintaan baru atau hubungi WA klinik jika ingin reschedule.',
      NO_SHOW: 'Jadwal ini tercatat tidak hadir. Silakan hubungi kami bila ingin menjadwalkan ulang.',
    }
    const lines = [
      `**Status Booking \`${b.bookingCode}\`:**`,
      `- **Status**: **${b.statusLabel}**`,
      `- **Nama**: ${b.displayName}`,
      `- **Layanan**: ${b.serviceName}`,
      `- **Jadwal**: ${b.bookingDateLabel} jam **${b.startTime}–${b.endTime}**`,
    ]
    if (b.staffName) {
      lines.push(`- **Dokter/Terapis**: ${b.staffName}`)
    }
    if (b.feedbackNote) {
      lines.push(`\n**Balasan dari Klinik:**\n${b.feedbackNote}`)
    }
    if (statusHint[b.status]) {
      lines.push(`\n${statusHint[b.status]}`)
    }
    return lines.join('\n')
  }

  if (result.needsPhone) {
    return `Kode booking **\`${result.bookingCode}\`** ditemukan! Demi menjaga privasi Anda, mohon ketik **4 digit terakhir nomor WA/HP** yang digunakan saat booking.\n\nContoh: \`${result.bookingCode} 7890\` atau cukup balas 4 digit angkanya saja.`
  }

  return `Maaf, data booking untuk kode **\`${result.bookingCode}\`** tidak ditemukan atau **4 digit terakhir nomor HP tidak sesuai**.\n\nPastikan penulisan sudah benar, contoh: \`cek booking BK-2612-A7K2 7890\`.`
}

const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX = 20
const MAX_TRACKED_KEYS = 1000
const ipRateMap = new Map<string, number[]>()

function isIpLimited(ip: string): boolean {
  const now = Date.now()
  if (ipRateMap.size > MAX_TRACKED_KEYS) {
    const oldest = ipRateMap.keys().next().value
    if (oldest) ipRateMap.delete(oldest)
  }
  const timestamps = (ipRateMap.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS)
  if (timestamps.length >= RATE_LIMIT_MAX) {
    ipRateMap.set(ip, timestamps)
    return true
  }
  timestamps.push(now)
  ipRateMap.set(ip, timestamps)
  return false
}

function sanitizeHistory(raw: unknown): { role: 'user' | 'assistant'; content: string }[] {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(-6)
    .map((item) => {
      const role = item?.role === 'user' ? 'user' : 'assistant'
      const content = typeof item?.content === 'string' ? item.content.slice(0, 800).trim() : ''
      return content ? { role, content } : null
    })
    .filter((v): v is { role: 'user' | 'assistant'; content: string } => v !== null)
}

export async function GET() {
  const snapshot = await buildCopilotSnapshot('PUBLIC', 'Pengunjung')
  return NextResponse.json({ snapshot })
}

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'

  if (isIpLimited(ip)) {
    return NextResponse.json(
      { error: 'Terlalu banyak permintaan. Mohon tunggu sebentar.' },
      { status: 429 }
    )
  }

  let body: { message?: unknown; history?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Format JSON tidak valid.' }, { status: 400 })
  }

  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > 1000) {
    return NextResponse.json(
      { error: 'Pesan tidak boleh kosong dan maksimal 1000 karakter.' },
      { status: 400 }
    )
  }

  const history = sanitizeHistory(body.history)

  // Deterministic booking-status lookup (zero LLM hallucination, privacy-safe)
  const parsedStatus = extractBookingStatusQuery(message)
  let statusCode = parsedStatus.code
  let statusLast4 = parsedStatus.last4

  // Support natural 2-turn follow-up: user sends just "7890" right after bot asked for last 4 digits
  if (!statusCode && /^(?:\+?62|0)?8?\d{4,12}$/.test(message.replace(/[\s-]/g, ''))) {
    const lastAssistant = [...history].reverse().find((h) => h.role === 'assistant')
    const pendingCodeMatch = lastAssistant
      ? /\b(BK-\d{4}-[A-Z0-9]{4})\b/i.exec(lastAssistant.content)
      : null
    if (pendingCodeMatch && /4 digit terakhir/i.test(lastAssistant?.content || '')) {
      statusCode = pendingCodeMatch[1].toUpperCase()
      statusLast4 = message.replace(/\D/g, '').slice(-4)
    }
  }

  if (statusCode) {
    const lookup = await lookupPublicBookingStatus(statusCode, statusLast4)
    const snapshot = await buildCopilotSnapshot('PUBLIC', 'Pengunjung')
    return NextResponse.json({
      reply: formatStatusReply(lookup),
      source: 'booking_status',
      snapshot,
    })
  }

  if (parsedStatus.isIntent) {
    const snapshot = await buildCopilotSnapshot('PUBLIC', 'Pengunjung')
    return NextResponse.json({
      reply: `Untuk mengecek status booking Anda, ketik kode booking beserta **4 digit terakhir nomor WA/HP** yang dipakai saat booking.\n\nContoh: \`cek booking BK-2612-A7K2 7890\`\n*(Atau cukup tulis kodenya dulu, nanti saya pandu.)*`,
      source: 'booking_status',
      snapshot,
    })
  }

  // Strict PUBLIC snapshot ONLY — zero internal/patient/financial data!
  const snapshot = await buildCopilotSnapshot('PUBLIC', 'Pengunjung')
  const systemPrompt = buildSystemPrompt(snapshot)

  const llmResult = await requestLlmCompletion({
    userId: null,
    scope: 'PUBLIC',
    systemPrompt,
    history,
    userMessage: message,
  })

  if (llmResult) {
    return NextResponse.json({
      reply: llmResult.content,
      source: 'llm',
      model: llmResult.model,
      provider: llmResult.provider,
      snapshot,
    })
  }

  const fallbackReply = generateLocalReply(message, snapshot)
  void logAiUsageNonBlocking({
    userId: null,
    scope: 'PUBLIC',
    source: 'facts_fallback',
    success: true,
  })

  return NextResponse.json({
    reply: fallbackReply,
    source: 'facts_fallback',
    snapshot,
  })
}

import { NextRequest, NextResponse } from 'next/server'
import { requireActiveSession } from '@/lib/session'
import { buildCopilotSnapshot } from '@/lib/copilot/context-builder'
import { buildSystemPrompt } from '@/lib/copilot/prompt-builder'
import { generateLocalReply } from '@/lib/copilot/local-copilot'
import { requestLlmCompletion, logAiUsageNonBlocking } from '@/lib/llm/llm-completion'
import type { UserRole } from '@/generated/prisma/client'

// In-memory bounded per-user rate limiter (30 req / 60s)
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX = 30
const MAX_TRACKED_KEYS = 500
const rateMap = new Map<string, number[]>()

function isRateLimited(key: string): boolean {
  const now = Date.now()
  if (rateMap.size > MAX_TRACKED_KEYS) {
    const oldestKey = rateMap.keys().next().value
    if (oldestKey) rateMap.delete(oldestKey)
  }
  const timestamps = (rateMap.get(key) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS)
  if (timestamps.length >= RATE_LIMIT_MAX) {
    rateMap.set(key, timestamps)
    return true
  }
  timestamps.push(now)
  rateMap.set(key, timestamps)
  return false
}

function sanitizeHistory(raw: unknown): { role: 'user' | 'assistant'; content: string }[] {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(-6)
    .map((item) => {
      const role = item?.role === 'user' ? 'user' : 'assistant'
      const content = typeof item?.content === 'string' ? item.content.slice(0, 1000).trim() : ''
      return content ? { role, content } : null
    })
    .filter((v): v is { role: 'user' | 'assistant'; content: string } => v !== null)
}

export async function POST(req: NextRequest) {
  let body: { message?: unknown; history?: unknown; role?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Format JSON tidak valid.' }, { status: 400 })
  }

  const requestedRole =
    typeof body.role === 'string' && ['OWNER', 'KASIR', 'APOTEKER'].includes(body.role.toUpperCase())
      ? ([body.role.toUpperCase() as UserRole] as UserRole[])
      : undefined

  let session
  try {
    session = await requireActiveSession(requestedRole)
  } catch {
    return NextResponse.json({ error: 'Sesi tidak valid. Silakan login kembali.' }, { status: 401 })
  }

  if (isRateLimited(session.userId)) {
    return NextResponse.json(
      { error: 'Terlalu banyak pesan dalam 1 menit. Mohon tunggu sebentar.' },
      { status: 429 }
    )
  }

  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > 2000) {
    return NextResponse.json(
      { error: 'Pesan tidak boleh kosong dan maksimal 2000 karakter.' },
      { status: 400 }
    )
  }

  const history = sanitizeHistory(body.history)
  const scope = session.role
  const snapshot = await buildCopilotSnapshot(scope, session.employeeName || session.email)
  const systemPrompt = buildSystemPrompt(snapshot)

  const llmResult = await requestLlmCompletion({
    userId: session.userId,
    scope,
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
    userId: session.userId,
    scope,
    source: 'facts_fallback',
    success: true,
  })

  return NextResponse.json({
    reply: fallbackReply,
    source: 'facts_fallback',
    snapshot,
  })
}

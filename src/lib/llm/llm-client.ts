export interface LlmMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmCallResult {
  content: string
  model: string
  provider: string
  promptTokens: number
  completionTokens: number
  totalTokens: number
  latencyMs: number
  rollIndex: number
}

declare const globalThis: {
  __sunriseLlmRollCursor?: number
} & typeof global

function detectProvider(baseUrl: string): string {
  const lower = baseUrl.toLowerCase()
  if (lower.includes('groq.com')) return 'groq'
  if (lower.includes('generativelanguage.googleapis.com')) return 'gemini'
  if (lower.includes('openrouter.ai')) return 'openrouter'
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return 'local'
  return 'openai'
}

export function resolveLlmConfig() {
  const groqKey = process.env.GROQ_API_KEY?.trim()
  const openAiKey = process.env.OPENAI_API_KEY?.trim()
  const apiKey = groqKey || openAiKey || ''

  const looksLikeGroqKey = apiKey.startsWith('gsk_')
  const rawBaseUrl = (process.env.OPENAI_BASE_URL || '').trim().replace(/\/+$/, '')

  // Auto-correct base URL if user put a Groq key (`gsk_...`) while OPENAI_BASE_URL is still OpenAI default
  const baseUrl =
    (groqKey || looksLikeGroqKey) && (!rawBaseUrl || rawBaseUrl.includes('api.openai.com'))
      ? 'https://api.groq.com/openai/v1'
      : rawBaseUrl || 'https://api.openai.com/v1'

  const primaryModel = (process.env.OPENAI_MODEL || '').trim()
  const fallbackList = (process.env.OPENAI_FALLBACK_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)

  const defaultGroqModels = [
    'openai/gpt-oss-20b',
    'openai/gpt-oss-120b',
    'qwen/qwen3.8-27b',
    'allam-2-7b',
  ]

  const configured = Array.from(new Set([primaryModel, ...fallbackList].filter(Boolean)))
  const pool =
    configured.length > 0
      ? configured
      : detectProvider(baseUrl) === 'groq'
      ? defaultGroqModels
      : ['gpt-4o-mini']

  return {
    apiKey,
    baseUrl,
    provider: detectProvider(baseUrl),
    models: pool,
  }
}

export function isLlmConfigured(): boolean {
  return resolveLlmConfig().apiKey.length > 0
}

/**
 * Returns the model list rotated by a persistent round-robin counter
 * so each incoming chat request hits the next model in the pool first,
 * falling back cleanly through the remaining models on error/rate-limit.
 */
function getRolledModels(models: string[]): { ordered: string[]; rollIndex: number } {
  const current = globalThis.__sunriseLlmRollCursor ?? 0
  const startIdx = current % models.length
  globalThis.__sunriseLlmRollCursor = (current + 1) % Number.MAX_SAFE_INTEGER

  const ordered = [...models.slice(startIdx), ...models.slice(0, startIdx)]
  return { ordered, rollIndex: current + 1 }
}

export async function callOpenAiCompatibleLlm(
  messages: LlmMessage[],
  options?: { temperature?: number; maxTokens?: number; timeoutMs?: number }
): Promise<LlmCallResult | null> {
  const config = resolveLlmConfig()
  if (!config.apiKey) return null

  const { ordered, rollIndex } = getRolledModels(config.models)
  const timeoutMs = options?.timeoutMs ?? 15000

  for (const model of ordered) {
    const started = Date.now()
    try {
      const isGptOss = model.startsWith('openai/gpt-oss')
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: options?.temperature ?? 0.3,
          max_tokens: options?.maxTokens ?? 900,
          ...(isGptOss ? { reasoning_effort: 'low' } : {}),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      })

      if (!response.ok) {
        console.warn(`[copilot:llm] roll #${rollIndex} model ${model} returned ${response.status}`)
        continue
      }

      const json = await response.json()
      const content = json?.choices?.[0]?.message?.content?.trim()
      if (!content) {
        console.warn(`[copilot:llm] roll #${rollIndex} model ${model} returned empty content`)
        continue
      }

      const latencyMs = Date.now() - started
      const usage = json?.usage || {}
      console.info(
        `[copilot:llm] roll #${rollIndex} -> ${config.provider}/${model} (${latencyMs}ms)`
      )

      return {
        content,
        model,
        provider: config.provider,
        promptTokens: Number(usage.prompt_tokens || 0),
        completionTokens: Number(usage.completion_tokens || 0),
        totalTokens: Number(usage.total_tokens || 0),
        latencyMs,
        rollIndex,
      }
    } catch (error) {
      console.warn(
        `[copilot:llm] roll #${rollIndex} model ${model} failed:`,
        error instanceof Error ? error.message : 'unknown'
      )
    }
  }

  return null
}

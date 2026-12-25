import prisma from '@/lib/prisma'
import type { CopilotScope } from '@/lib/copilot/types'
import { callOpenAiCompatibleLlm, isLlmConfigured, type LlmMessage } from '@/lib/llm/llm-client'

export async function logAiUsageNonBlocking(params: {
  userId?: string | null
  scope: CopilotScope
  source: 'llm' | 'facts_fallback' | 'action_card'
  provider?: string | null
  model?: string | null
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
  latencyMs?: number
  success?: boolean
  errorMessage?: string | null
}) {
  try {
    await prisma.aiUsageLog.create({
      data: {
        userId: params.userId || null,
        scope: params.scope,
        source: params.source,
        provider: params.provider || null,
        model: params.model || null,
        promptTokens: params.promptTokens || 0,
        completionTokens: params.completionTokens || 0,
        totalTokens: params.totalTokens || 0,
        latencyMs: params.latencyMs || 0,
        success: params.success ?? true,
        errorMessage: params.errorMessage || null,
      },
    })
  } catch (err) {
    console.warn('[copilot:log] failed to write AiUsageLog:', err)
  }
}

export async function requestLlmCompletion(params: {
  userId?: string | null
  scope: CopilotScope
  systemPrompt: string
  history: { role: 'user' | 'assistant'; content: string }[]
  userMessage: string
}) {
  if (!isLlmConfigured()) {
    return null
  }

  const messages: LlmMessage[] = [
    { role: 'system', content: params.systemPrompt },
    ...params.history,
    { role: 'user', content: params.userMessage },
  ]

  const result = await callOpenAiCompatibleLlm(messages, {
    temperature: 0.25,
    maxTokens: 900,
    timeoutMs: 15000,
  })

  if (result) {
    void logAiUsageNonBlocking({
      userId: params.userId,
      scope: params.scope,
      source: 'llm',
      provider: result.provider,
      model: result.model,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      totalTokens: result.totalTokens,
      latencyMs: result.latencyMs,
      success: true,
    })
    return result
  }

  void logAiUsageNonBlocking({
    userId: params.userId,
    scope: params.scope,
    source: 'facts_fallback',
    success: false,
    errorMessage: 'All LLM candidates failed or timed out',
  })
  return null
}

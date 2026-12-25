import type { BotChatMessage } from '@/lib/copilot/types'

const STORAGE_PREFIX = 'sunrise_chat::'
const RESET_EVENT_NAME = 'sunrise-copilot-reset'

export function getChatStorageKey(userScope: string): string {
  return `${STORAGE_PREFIX}${userScope}`
}

export function loadScopedChat(userScope: string): BotChatMessage[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(getChatStorageKey(userScope))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveScopedChat(userScope: string, messages: BotChatMessage[]) {
  if (typeof window === 'undefined') return
  try {
    // Keep last 50 messages to avoid bloating localStorage
    const trimmed = messages.slice(-50)
    window.localStorage.setItem(getChatStorageKey(userScope), JSON.stringify(trimmed))
  } catch {
    // Ignore storage quota errors
  }
}

export function clearScopedChat(userScope: string) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(getChatStorageKey(userScope))
    window.dispatchEvent(new CustomEvent(RESET_EVENT_NAME, { detail: { userScope } }))
  } catch {
    // Ignore
  }
}

export function subscribeChatReset(userScope: string, onReset: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<{ userScope?: string }>
    if (!custom.detail?.userScope || custom.detail.userScope === userScope) {
      onReset()
    }
  }
  window.addEventListener(RESET_EVENT_NAME, handler)
  return () => window.removeEventListener(RESET_EVENT_NAME, handler)
}

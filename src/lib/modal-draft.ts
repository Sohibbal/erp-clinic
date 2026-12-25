const DRAFT_PREFIX = 'sunrise_draft::'

export function loadDraft<T>(key: string): T | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(`${DRAFT_PREFIX}${key}`)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function saveDraft<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(`${DRAFT_PREFIX}${key}`, JSON.stringify(data))
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDraft(key: string): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(`${DRAFT_PREFIX}${key}`)
  } catch {
    // Ignore
  }
}

export function hasDraft(key: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.sessionStorage.getItem(`${DRAFT_PREFIX}${key}`) !== null
  } catch {
    return false
  }
}

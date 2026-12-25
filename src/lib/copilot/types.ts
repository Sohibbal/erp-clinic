export type CopilotScope = 'OWNER' | 'KASIR' | 'APOTEKER' | 'PUBLIC'

export interface PendingActionDraft {
  id: string
  actionType: 'CREATE_BOOKING' | 'RESTOCK_PRODUCT' | 'PUBLIC_BOOKING_REQUEST'
  label: string
  summary: string
  payload: Record<string, unknown>
}

export interface BotChatMessage {
  id: string
  sender: 'user' | 'copilot'
  text: string
  timestamp: string
  source?: 'llm' | 'facts_fallback' | 'action_card' | 'booking_status'
  model?: string
  pendingActions?: PendingActionDraft[]
  actionStatus?: 'pending' | 'saved' | 'cancelled' | 'error'
  actionResultNote?: string
}

export interface QuickPrompt {
  id: string
  label: string
  prompt: string
}

export interface SummaryMetric {
  label: string
  value: string
  subtext?: string
}

export interface CopilotSnapshot {
  scope: CopilotScope
  userName: string
  generatedAt: string
  summaryMetrics: SummaryMetric[]
  facts: {
    clinic?: {
      name: string
      address: string | null
      phone: string | null
      operatingHours: { dayOfWeek: string; openTime: string; closeTime: string; isOpen: boolean }[]
    }
    services?: {
      id: string
      name: string
      description: string | null
      basePrice: number
      finalPrice: number
      promoLabel: string | null
    }[]
    financial?: {
      todayRevenue: number
      todayPaidCount: number
      todayPendingCount: number
      monthRevenue: number
      monthExpense: number
      monthProfit: number
      totalRevenue: number
      totalExpense: number
      totalProfit: number
      topService: string
      topServiceCount: number
      topPayment: string
    }
    bookings?: {
      todayActive: number
      todayCheckedIn: number
      tomorrowActive: number
      upcomingTotal: number
      todayList: { time: string; label: string; service: string; staff: string; status: string }[]
    }
    queues?: {
      todayWaiting: number
      todayInRoom: number
      todayDone: number
    }
    inventory?: {
      totalProducts: number
      outOfStock: { id: string; name: string; stock: number; category: string }[]
      lowStock: { id: string; name: string; stock: number; category: string }[]
      expiring: { id: string; name: string; stock: number; expiryDate: string | null }[]
      allProductsShort: { id: string; name: string; stock: number; price: number }[]
      recentMovements: { product: string; type: string; qty: number; note: string | null }[]
    }
  }
}

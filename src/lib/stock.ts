import type { StockStatus } from '@/generated/prisma/client'

export const LOW_STOCK_THRESHOLD = 5
export const EXPIRING_DAYS_THRESHOLD = 90

export function calculateStockStatus(
  stock: number,
  expiryDate: Date | string | null | undefined
): StockStatus {
  if (stock <= 0) return 'OUT_OF_STOCK'

  if (expiryDate) {
    const exp = expiryDate instanceof Date ? expiryDate : new Date(expiryDate)
    if (!Number.isNaN(exp.getTime())) {
      const diffMs = exp.getTime() - Date.now()
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24))
      if (diffDays <= EXPIRING_DAYS_THRESHOLD) return 'EXPIRING'
    }
  }

  if (stock <= LOW_STOCK_THRESHOLD) return 'LOW_STOCK'
  return 'IN_STOCK'
}

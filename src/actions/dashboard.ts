'use server'

import prisma from '@/lib/prisma'
import { requireActiveSession } from '@/lib/session'
import { LOW_STOCK_THRESHOLD } from '@/lib/stock'
import { toDateKey } from '@/lib/booking-utils'

// ============================================================
// DASHBOARD — Server Actions (Aggregation queries)
// ============================================================

export async function getOwnerDashboardStats() {
  await requireActiveSession(['OWNER'])

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1)
  const todayUtcKey = toDateKey(today)
  const todayUtcStart = new Date(`${todayUtcKey}T00:00:00.000Z`)
  const tomorrowUtcStart = new Date(todayUtcStart.getTime() + 24 * 60 * 60 * 1000)

  const [
    totalPatients,
    totalEmployees,
    totalProducts,
    totalRevenueAgg,
    monthlyRevenueAgg,
    paidTransactionsCount,
    pendingTransactions,
    outOfStock,
    lowStock,
    allPaidTransactions,
    thisMonthPaidTransactions,
    todayBookingsCount,
    upcomingBookingsCount,
  ] = await Promise.all([
    prisma.patient.count(),
    prisma.employee.count({ where: { status: 'ACTIVE' } }),
    prisma.product.count(),
    prisma.transaction.aggregate({
      where: { status: 'PAID' },
      _sum: { totalAmount: true },
    }),
    prisma.transaction.aggregate({
      where: { status: 'PAID', createdAt: { gte: thisMonth } },
      _sum: { totalAmount: true },
    }),
    prisma.transaction.count({ where: { status: 'PAID' } }),
    prisma.transaction.count({ where: { status: 'PENDING' } }),
    prisma.product.count({ where: { stockStatus: 'OUT_OF_STOCK' } }),
    prisma.product.count({ where: { stockStatus: 'LOW_STOCK' } }),
    prisma.transaction.findMany({
      where: { status: 'PAID' },
      include: {
        items: {
          select: {
            itemType: true,
            quantity: true,
            doctorFee: true,
            therapistFee: true,
            itemName: true,
            service: { select: { name: true } },
          },
        },
      },
    }),
    prisma.transaction.findMany({
      where: { status: 'PAID', createdAt: { gte: thisMonth } },
      include: {
        items: {
          select: {
            doctorFee: true,
            therapistFee: true,
          },
        },
      },
    }),
    prisma.booking.count({
      where: {
        bookingDate: { gte: todayUtcStart, lt: tomorrowUtcStart },
        status: { in: ['BOOKED', 'CONFIRMED', 'CHECKED_IN'] },
      },
    }),
    prisma.booking.count({
      where: {
        bookingDate: { gte: todayUtcStart },
        status: { in: ['BOOKED', 'CONFIRMED'] },
      },
    }),
  ])

  // ALWAYS use locked snapshot doctorFee & therapistFee from TransactionItem (matches Payroll exactly!)
  const calculateSnapshotExpense = (
    txs: { items: { doctorFee: unknown; therapistFee: unknown }[] }[]
  ) => {
    let expense = 0
    for (const tx of txs) {
      for (const item of tx.items) {
        expense += Number(item.doctorFee || 0) + Number(item.therapistFee || 0)
      }
    }
    return Math.round(expense)
  }

  const totalExpense = calculateSnapshotExpense(allPaidTransactions)
  const monthlyExpense = calculateSnapshotExpense(thisMonthPaidTransactions)
  const totalRevenue = Number(totalRevenueAgg._sum.totalAmount || 0)
  const monthlyRevenue = Number(monthlyRevenueAgg._sum.totalAmount || 0)

  const serviceCounts: Record<string, number> = {}
  const paymentCounts: Record<string, number> = {}

  for (const tx of allPaidTransactions) {
    if (tx.paymentMethod) {
      paymentCounts[tx.paymentMethod] = (paymentCounts[tx.paymentMethod] || 0) + 1
    }
    for (const item of tx.items) {
      if (item.itemType === 'SERVICE') {
        const label = item.service?.name || item.itemName
        serviceCounts[label] = (serviceCounts[label] || 0) + item.quantity
      }
    }
  }

  let topService = 'Belum Ada'
  let maxServiceCount = 0
  for (const [name, count] of Object.entries(serviceCounts)) {
    if (count > maxServiceCount) {
      maxServiceCount = count
      topService = name
    }
  }

  let topPayment = 'Belum Ada'
  let maxPaymentCount = 0
  for (const [method, count] of Object.entries(paymentCounts)) {
    if (count > maxPaymentCount) {
      maxPaymentCount = count
      topPayment = method.replace(/_/g, ' ')
    }
  }

  return {
    totalPatients,
    totalEmployees,
    totalProducts,
    totalRevenue,
    monthlyRevenue,
    totalExpense,
    monthlyExpense,
    totalProfit: totalRevenue - totalExpense,
    monthlyProfit: monthlyRevenue - monthlyExpense,
    paidTransactions: paidTransactionsCount,
    pendingTransactions,
    outOfStock,
    lowStock,
    topService,
    topServiceCount: maxServiceCount,
    topPayment,
    topPaymentCount: maxPaymentCount,
    todayBookingsCount,
    upcomingBookingsCount,
  }
}

export async function getRevenueReport(filters?: {
  method?: string
  status?: string
  search?: string
}) {
  await requireActiveSession(['OWNER'])

  const where: Record<string, unknown> = {}

  if (filters?.method && filters.method !== 'All') {
    where.paymentMethod = filters.method
  }
  if (filters?.status && filters.status !== 'All') {
    const statusMap: Record<string, string> = {
      Paid: 'PAID',
      PAID: 'PAID',
      Pending: 'PENDING',
      PENDING: 'PENDING',
      Cancelled: 'CANCELLED',
      CANCELLED: 'CANCELLED',
      Refunded: 'REFUNDED',
      REFUNDED: 'REFUNDED',
    }
    const mapped = statusMap[filters.status]
    if (mapped) where.status = mapped
  }
  if (filters?.search) {
    where.OR = [
      { invoiceId: { contains: filters.search, mode: 'insensitive' } },
      { patient: { name: { contains: filters.search, mode: 'insensitive' } } },
    ]
  }

  const transactions = await prisma.transaction.findMany({
    where,
    include: {
      patient: { select: { name: true } },
      items: { select: { itemName: true, quantity: true, itemType: true } },
    },
    orderBy: { createdAt: 'desc' },
  })

  const totalRevenue = transactions
    .filter((tx) => tx.status === 'PAID')
    .reduce((sum, tx) => sum + Number(tx.totalAmount), 0)

  const totalPending = transactions
    .filter((tx) => tx.status === 'PENDING')
    .reduce((sum, tx) => sum + Number(tx.totalAmount), 0)

  return {
    transactions: JSON.parse(JSON.stringify(transactions)),
    totalRevenue,
    totalPending,
    paidCount: transactions.filter((tx) => tx.status === 'PAID').length,
    pendingCount: transactions.filter((tx) => tx.status === 'PENDING').length,
  }
}

export async function getGlobalReport() {
  await requireActiveSession(['OWNER'])

  const [
    paidTransactions,
    pendingRevenue,
    totalProducts,
    totalStockItems,
    totalAssetValue,
    outOfStock,
    lowStock,
    totalPatients,
    activeStaff,
  ] = await Promise.all([
    prisma.transaction.aggregate({
      where: { status: 'PAID' },
      _sum: { totalAmount: true },
      _count: true,
    }),
    prisma.transaction.aggregate({
      where: { status: 'PENDING' },
      _sum: { totalAmount: true },
    }),
    prisma.product.count(),
    prisma.product.aggregate({ _sum: { stock: true } }),
    prisma.product.findMany({ select: { stock: true, price: true } }),
    prisma.product.count({ where: { stockStatus: 'OUT_OF_STOCK' } }),
    // Unified threshold matching calculateStockStatus (<= LOW_STOCK_THRESHOLD)
    prisma.product.count({ where: { stock: { gt: 0, lte: LOW_STOCK_THRESHOLD } } }),
    prisma.patient.count(),
    prisma.employee.count({ where: { status: 'ACTIVE' } }),
  ])

  const assetValue = totalAssetValue.reduce(
    (sum, p) => sum + p.stock * Number(p.price),
    0
  )

  return {
    totalRevenue: Number(paidTransactions._sum.totalAmount || 0),
    paidCount: paidTransactions._count,
    pendingRevenue: Number(pendingRevenue._sum.totalAmount || 0),
    totalProducts,
    totalStockItems: Number(totalStockItems._sum.stock || 0),
    totalAssetValue: Number(assetValue),
    outOfStock,
    lowStock,
    totalPatients,
    activeStaff,
  }
}

export async function getRevenueChartData(year?: number) {
  await requireActiveSession(['OWNER'])

  const currentYear = year || new Date().getFullYear()
  const startOfYear = new Date(currentYear, 0, 1)
  const endOfYear = new Date(currentYear, 11, 31, 23, 59, 59)

  const transactions = await prisma.transaction.findMany({
    where: {
      status: 'PAID',
      createdAt: {
        gte: startOfYear,
        lte: endOfYear,
      },
    },
    include: {
      items: {
        select: {
          doctorFee: true,
          therapistFee: true,
        },
      },
    },
  })

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des']
  const monthlyData = monthNames.map((name) => ({ name, pemasukan: 0, pengeluaran: 0 }))

  for (const tx of transactions) {
    const monthIndex = new Date(tx.createdAt).getMonth()
    monthlyData[monthIndex].pemasukan += Number(tx.totalAmount || 0)

    // ALWAYS use locked snapshot doctorFee & therapistFee (matches Payroll!)
    let totalFeeExpense = 0
    for (const item of tx.items) {
      totalFeeExpense += Number(item.doctorFee || 0) + Number(item.therapistFee || 0)
    }

    monthlyData[monthIndex].pengeluaran += Math.round(totalFeeExpense)
  }

  return monthlyData
}

'use server'

import prisma from '@/lib/prisma'
import type { Prisma, TransactionStatus, PaymentMethod, TransactionType } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'
import { calculateStockStatus } from '@/lib/stock'
import {
  allocateCombinedDiscount,
  allocateEqualDiscount,
  calculateCombinedDiscount,
} from '@/lib/discount'
import { generateNextInvoiceId } from '@/actions/queue'

// ============================================================
// TRANSACTION — Server Actions
// ============================================================

async function syncBillingGroupTotals(
  tx: Prisma.TransactionClient,
  billingGroupId: string
) {
  const siblings = await tx.transaction.findMany({
    where: { billingGroupId },
    select: {
      status: true,
      subtotal: true,
      discountNominal: true,
      discountPercentAmount: true,
      discountAmount: true,
      totalAmount: true,
    },
  })

  if (siblings.length === 0) {
    await tx.billingGroup.delete({ where: { id: billingGroupId } })
    return
  }

  const active = siblings.filter((s) => s.status !== 'CANCELLED' && s.status !== 'REFUNDED')
  const subtotal = active.reduce((sum, s) => sum + Number(s.subtotal || 0), 0)
  const discountNominal = active.reduce((sum, s) => sum + Number(s.discountNominal || 0), 0)
  const discountPercentAmount = active.reduce(
    (sum, s) => sum + Number(s.discountPercentAmount || 0),
    0
  )
  const discountAmount = active.reduce((sum, s) => sum + Number(s.discountAmount || 0), 0)
  const totalAmount = active.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0)
  const discountPercent =
    subtotal > 0 && discountPercentAmount > 0
      ? Number(((discountPercentAmount / subtotal) * 100).toFixed(2))
      : 0

  await tx.billingGroup.update({
    where: { id: billingGroupId },
    data: {
      subtotal,
      discountNominal,
      discountPercent,
      discountPercentAmount,
      discountAmount,
      totalAmount,
    },
  })
}

export async function getTransactions(filters?: {
  status?: TransactionStatus
  dateFrom?: string
  dateTo?: string
  search?: string
  transactionType?: TransactionType
}) {
  await requireActiveSession(['OWNER', 'KASIR'])

  const where: Record<string, unknown> = {}

  if (filters?.status) where.status = filters.status
  if (filters?.transactionType) where.transactionType = filters.transactionType
  if (filters?.search) {
    where.OR = [
      { invoiceId: { contains: filters.search, mode: 'insensitive' } },
      { patient: { name: { contains: filters.search, mode: 'insensitive' } } },
    ]
  }
  if (filters?.dateFrom || filters?.dateTo) {
    where.createdAt = {
      ...(filters.dateFrom ? { gte: new Date(filters.dateFrom) } : {}),
      ...(filters.dateTo ? { lte: new Date(filters.dateTo) } : {}),
    }
  }

  const transactions = await prisma.transaction.findMany({
    where,
    include: {
      patient: {
        select: {
          name: true,
          noRM: true,
          queues: {
            include: { doctor: { select: { name: true } }, therapist: { select: { name: true } } },
          },
        },
      },
      queue: {
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
          booking: { select: { id: true, serviceId: true, notes: true } },
        },
      },
      cashier: { select: { email: true } },
      items: {
        include: {
          service: { select: { name: true } },
          product: { select: { name: true } },
        },
      },
      medicalRecords: {
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
        },
      },
      billingGroup: {
        select: {
          id: true,
          groupCode: true,
          totalAmount: true,
          discountAmount: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  return JSON.parse(JSON.stringify(transactions))
}

export async function getTransactionById(id: string) {
  await requireActiveSession(['OWNER', 'KASIR'])

  const transaction = await prisma.transaction.findUnique({
    where: { id },
    include: {
      patient: {
        include: {
          queues: {
            include: { doctor: { select: { name: true } }, therapist: { select: { name: true } } },
          },
        },
      },
      queue: {
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
        },
      },
      cashier: { select: { email: true } },
      items: {
        include: {
          service: { select: { name: true, basePrice: true } },
          product: { select: { name: true, price: true } },
        },
      },
      medicalRecords: {
        include: {
          doctor: { select: { name: true } },
          therapist: { select: { name: true } },
        },
      },
      billingGroup: {
        include: {
          transactions: {
            include: {
              patient: { select: { id: true, name: true, noRM: true } },
              queue: {
                include: {
                  doctor: { select: { name: true } },
                  therapist: { select: { name: true } },
                },
              },
              items: {
                include: {
                  service: { select: { name: true, basePrice: true } },
                  product: { select: { name: true, price: true } },
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
  })

  return JSON.parse(JSON.stringify(transaction))
}

function getEffectiveServicePrice(service: {
  basePrice: unknown
  promotions: { isActive: boolean; discountType: string; discountValue: unknown }[]
}): number {
  const base = Number(service.basePrice || 0)
  const activePromo = service.promotions?.[0]
  if (activePromo?.isActive) {
    const val = Number(activePromo.discountValue || 0)
    if (activePromo.discountType === 'PERCENTAGE') {
      return Math.max(0, Math.round(base - (base * val) / 100))
    }
    return Math.max(0, Math.round(base - val))
  }
  return Math.max(0, Math.round(base))
}

export async function createTransaction(data: {
  patientId?: string
  cashierId?: string
  transactionType: TransactionType
  items: {
    itemType: 'SERVICE' | 'PRODUCT'
    serviceId?: string
    productId?: string
    itemName: string
    quantity: number
    unitPrice: number
  }[]
  discountNominal?: number
  discountPercent?: number
  discountAmount?: number
  notes?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  if (!data.items || data.items.length === 0) {
    throw new Error('Transaksi harus memiliki minimal 1 item.')
  }

  for (const item of data.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error(`Kuantitas untuk "${item.itemName}" tidak valid.`)
    }
  }

  const transaction = await prisma.$transaction(async (tx) => {
    // Re-verify unit prices from DB to prevent client-side price tampering
    const serviceIds = data.items
      .filter((i) => i.itemType === 'SERVICE' && i.serviceId)
      .map((i) => i.serviceId as string)
    const productIds = data.items
      .filter((i) => i.itemType === 'PRODUCT' && i.productId)
      .map((i) => i.productId as string)

    const [services, products] = await Promise.all([
      serviceIds.length > 0
        ? tx.service.findMany({
            where: { id: { in: serviceIds } },
            include: {
              promotions: { where: { isActive: true }, take: 1 },
              linkedProducts: { select: { productId: true } },
            },
          })
        : Promise.resolve([]),
      productIds.length > 0
        ? tx.product.findMany({ where: { id: { in: productIds } } })
        : Promise.resolve([]),
    ])

    const serviceMap = new Map(services.map((s) => [s.id, s]))
    const productMap = new Map(products.map((p) => [p.id, p]))
    const linkedProductIds = new Set<string>()
    services.forEach((s) => s.linkedProducts.forEach((lp) => linkedProductIds.add(lp.productId)))

    const verifiedItems = data.items.map((item) => {
      if (item.itemType === 'SERVICE' && item.serviceId) {
        const svc = serviceMap.get(item.serviceId)
        if (!svc) throw new Error(`Layanan "${item.itemName}" tidak ditemukan.`)
        const unitPrice = getEffectiveServicePrice(svc)
        return {
          itemType: 'SERVICE' as const,
          serviceId: svc.id,
          productId: null,
          itemName: svc.name,
          quantity: item.quantity,
          unitPrice,
          subtotal: unitPrice * item.quantity,
        }
      }

      if (item.itemType === 'PRODUCT' && item.productId) {
        const prod = productMap.get(item.productId)
        if (!prod) throw new Error(`Produk "${item.itemName}" tidak ditemukan.`)
        const isLinked = linkedProductIds.has(prod.id)
        const unitPrice = isLinked ? 0 : Math.max(0, Math.round(Number(prod.price)))
        return {
          itemType: 'PRODUCT' as const,
          serviceId: null,
          productId: prod.id,
          itemName: prod.name,
          quantity: item.quantity,
          unitPrice,
          subtotal: unitPrice * item.quantity,
        }
      }

      throw new Error(`Item "${item.itemName}" tidak memiliki referensi layanan/produk yang valid.`)
    })

    const subtotal = verifiedItems.reduce((sum, i) => sum + i.subtotal, 0)
    const discountCalc = calculateCombinedDiscount({
      subtotal,
      discountNominal: data.discountNominal,
      discountPercent: data.discountPercent,
      discountAmount: data.discountAmount,
    })

    const invoiceId = await generateNextInvoiceId(tx)

    const created = await tx.transaction.create({
      data: {
        invoiceId,
        patientId: data.patientId || null,
        cashierId: data.cashierId || actor.userId,
        transactionType: data.transactionType,
        subtotal: discountCalc.subtotal,
        discountNominal: discountCalc.discountNominal,
        discountPercent: discountCalc.discountPercent,
        discountPercentAmount: discountCalc.discountPercentAmount,
        discountAmount: discountCalc.discountAmount,
        totalAmount: discountCalc.totalAmount,
        status: 'PENDING',
        notes: data.notes?.trim() || null,
        items: {
          create: verifiedItems,
        },
      },
      include: { items: true },
    })

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'CREATE',
        entityType: 'Transaction',
        entityId: created.id,
        newValue: JSON.stringify({
          invoiceId,
          totalAmount: discountCalc.totalAmount,
          discountAmount: discountCalc.discountAmount,
          status: 'PENDING',
        }),
      },
    })

    return created
  })

  return JSON.parse(JSON.stringify(transaction))
}

export async function processPayment(
  transactionId: string,
  data: {
    paymentMethod: PaymentMethod
    items: {
      itemType: 'SERVICE' | 'PRODUCT'
      serviceId?: string
      productId?: string
      itemName: string
      quantity: number
      unitPrice: number
    }[]
    discountNominal?: number
    discountPercent?: number
    discountAmount?: number
    notes?: string
  }
) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  if (!data.items || data.items.length === 0) {
    throw new Error('Pilih minimal 1 layanan atau produk untuk memproses pembayaran.')
  }

  for (const item of data.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error(`Kuantitas untuk "${item.itemName}" harus bilangan bulat minimal 1.`)
    }
  }

  const calculateFee = (
    feeType: string | null | undefined,
    feeValue: number | null | undefined,
    unitPrice: number,
    quantity: number
  ) => {
    if (!feeType || !feeValue) return 0
    if (feeType === 'PERCENTAGE') {
      return Math.round(unitPrice * (Number(feeValue) / 100) * quantity)
    }
    return Math.round(Number(feeValue) * quantity)
  }

  const transaction = await prisma.$transaction(async (tx) => {
    const oldTx = await tx.transaction.findUnique({
      where: { id: transactionId },
      include: { queue: { include: { booking: true } } },
    })

    if (!oldTx) throw new Error('Transaksi tidak ditemukan.')
    if (oldTx.status === 'PAID') {
      throw new Error('Transaksi ini sudah berstatus LUNAS dan tidak bisa dibayar ulang.')
    }
    if (oldTx.status === 'CANCELLED' || oldTx.status === 'REFUNDED') {
      throw new Error('Transaksi yang dibatalkan/refund tidak bisa diproses.')
    }

    // Aggregate duplicate product/service IDs safely
    const serviceIds = Array.from(
      new Set(
        data.items
          .filter((item) => item.itemType === 'SERVICE' && item.serviceId)
          .map((item) => item.serviceId as string)
      )
    )
    const productIds = Array.from(
      new Set(
        data.items
          .filter((item) => item.itemType === 'PRODUCT' && item.productId)
          .map((item) => item.productId as string)
      )
    )

    const [services, products] = await Promise.all([
      serviceIds.length > 0
        ? tx.service.findMany({
            where: { id: { in: serviceIds } },
            include: {
              promotions: { where: { isActive: true }, take: 1 },
              linkedProducts: { select: { productId: true } },
            },
          })
        : Promise.resolve([]),
      productIds.length > 0
        ? tx.product.findMany({ where: { id: { in: productIds } } })
        : Promise.resolve([]),
    ])

    const serviceMap = new Map(services.map((s) => [s.id, s]))
    const productMap = new Map(products.map((p) => [p.id, p]))
    const linkedProductIds = new Set<string>()
    services.forEach((s) => s.linkedProducts.forEach((lp) => linkedProductIds.add(lp.productId)))

    // Verify stock availability for all product items before committing payment
    const requestedProductQty = new Map<string, number>()
    for (const item of data.items) {
      if (item.itemType === 'PRODUCT' && item.productId) {
        requestedProductQty.set(
          item.productId,
          (requestedProductQty.get(item.productId) || 0) + item.quantity
        )
      }
    }

    for (const [productId, neededQty] of requestedProductQty.entries()) {
      const product = productMap.get(productId)
      if (!product) throw new Error('Salah satu produk tidak ditemukan di inventori.')
      if (product.stock < neededQty) {
        throw new Error(
          `Stok "${product.name}" tidak mencukupi (tersisa ${product.stock}, dibutuhkan ${neededQty}).`
        )
      }
    }

    // Build verified TransactionItems; doctor/therapist fees are calculated from unitPrice BEFORE voucher discount
    const builtItems = data.items.map((item) => {
      if (item.itemType === 'SERVICE' && item.serviceId) {
        const service = serviceMap.get(item.serviceId)
        if (!service) throw new Error(`Layanan "${item.itemName}" tidak ditemukan.`)
        const unitPrice = getEffectiveServicePrice(service)
        const hasQueue = Boolean(oldTx.queue)
        const shouldPayDoctor =
          oldTx.transactionType === 'CLINIC_SERVICE' &&
          (!hasQueue || Boolean(oldTx.queue?.doctorId))
        const shouldPayTherapist =
          oldTx.transactionType === 'CLINIC_SERVICE' &&
          (!hasQueue || Boolean(oldTx.queue?.therapistId))
        const doctorFee = shouldPayDoctor
          ? calculateFee(
              service.doctorFeeType,
              Number(service.doctorFeeValue),
              unitPrice,
              item.quantity
            )
          : 0
        const therapistFee = shouldPayTherapist
          ? calculateFee(
              service.therapistFeeType,
              Number(service.therapistFeeValue),
              unitPrice,
              item.quantity
            )
          : 0
        return {
          itemType: 'SERVICE' as const,
          serviceId: service.id,
          productId: null,
          itemName: service.name,
          quantity: item.quantity,
          unitPrice,
          subtotal: unitPrice * item.quantity,
          doctorFee,
          therapistFee,
        }
      }

      if (item.itemType === 'PRODUCT' && item.productId) {
        const product = productMap.get(item.productId)
        if (!product) throw new Error(`Produk "${item.itemName}" tidak ditemukan.`)
        const isLinked = linkedProductIds.has(product.id)
        const unitPrice = isLinked ? 0 : Math.max(0, Math.round(Number(product.price)))
        return {
          itemType: 'PRODUCT' as const,
          serviceId: null,
          productId: product.id,
          itemName: product.name,
          quantity: item.quantity,
          unitPrice,
          subtotal: unitPrice * item.quantity,
          doctorFee: 0,
          therapistFee: 0,
        }
      }

      throw new Error(`Item "${item.itemName}" tidak valid.`)
    })

    const subtotal = builtItems.reduce((sum, item) => sum + item.subtotal, 0)

    const hasIncomingDiscount =
      data.discountNominal !== undefined ||
      data.discountPercent !== undefined ||
      data.discountAmount !== undefined

    const discountCalc = hasIncomingDiscount
      ? calculateCombinedDiscount({
          subtotal,
          discountNominal: data.discountNominal,
          discountPercent: data.discountPercent,
          discountAmount: data.discountAmount,
        })
      : calculateCombinedDiscount({
          subtotal,
          discountNominal: Number(oldTx.discountNominal || 0),
          discountPercent: Number(oldTx.discountPercent || 0),
          discountAmount: Number(oldTx.discountAmount || 0),
        })

    // Replace items atomically inside the transaction
    await tx.transactionItem.deleteMany({ where: { transactionId } })

    const updatedTx = await tx.transaction.update({
      where: { id: transactionId },
      data: {
        status: 'PAID',
        paymentMethod: data.paymentMethod,
        cashierId: oldTx.cashierId || actor.userId,
        paidAt: new Date(),
        subtotal: discountCalc.subtotal,
        discountNominal: discountCalc.discountNominal,
        discountPercent: discountCalc.discountPercent,
        discountPercentAmount: discountCalc.discountPercentAmount,
        discountAmount: discountCalc.discountAmount,
        totalAmount: discountCalc.totalAmount,
        notes: data.notes !== undefined ? data.notes.trim() || null : oldTx.notes,
        items: {
          create: builtItems,
        },
      },
      include: { items: true },
    })

    // Deduct stock atomically and preserve EXPIRING status via shared helper
    for (const [productId, qty] of requestedProductQty.entries()) {
      const product = productMap.get(productId)!
      const newStock = product.stock - qty
      await tx.product.update({
        where: { id: productId },
        data: {
          stock: newStock,
          stockStatus: calculateStockStatus(newStock, product.expiryDate),
        },
      })

      await tx.stockMovement.create({
        data: {
          productId,
          performedById: actor.employeeId,
          movementType: 'SALE',
          quantity: qty,
          stockBefore: product.stock,
          stockAfter: newStock,
          referenceNote: `Transaksi ${updatedTx.invoiceId}`,
        },
      })
    }

    // Complete linked queue and booking if applicable
    if (oldTx.queueId) {
      await tx.queue.update({
        where: { id: oldTx.queueId },
        data: { status: 'DONE' },
      })
      if (oldTx.queue?.booking) {
        await tx.booking.update({
          where: { id: oldTx.queue.booking.id },
          data: { status: 'COMPLETED' },
        })
      }
    }

    // Auto-create medical record for clinic service transactions with a patient
    const hasServiceItems = builtItems.some((i) => i.itemType === 'SERVICE')
    if (oldTx.patientId && oldTx.transactionType === 'CLINIC_SERVICE' && hasServiceItems) {
      let doctorId = oldTx.queue?.doctorId || null
      let therapistId = oldTx.queue?.therapistId || null

      if (!oldTx.queueId) {
        const latestQueue = await tx.queue.findFirst({
          where: { patientId: oldTx.patientId },
          orderBy: { createdAt: 'desc' },
        })
        doctorId = latestQueue?.doctorId || null
        therapistId = latestQueue?.therapistId || null
      }

      await tx.medicalRecord.create({
        data: {
          patientId: oldTx.patientId,
          transactionId: updatedTx.id,
          doctorId,
          therapistId,
          visitDate: new Date(),
          anamnesis: null,
          diagnosis: null,
          treatment: null,
          notes: null,
        },
      })

      // Mark patient as RETURNING after paying for a clinic visit
      await tx.patient.update({
        where: { id: oldTx.patientId },
        data: { status: 'RETURNING' },
      })
    }

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'Transaction',
        entityId: transactionId,
        oldValue: JSON.stringify({ status: oldTx.status }),
        newValue: JSON.stringify({
          status: 'PAID',
          paymentMethod: data.paymentMethod,
          subtotal: discountCalc.subtotal,
          discountNominal: discountCalc.discountNominal,
          discountPercent: discountCalc.discountPercent,
          discountAmount: discountCalc.discountAmount,
          totalAmount: discountCalc.totalAmount,
        }),
      },
    })

    return updatedTx
  })

  return JSON.parse(JSON.stringify(transaction))
}

export async function processCombinedPayment(data: {
  entries: {
    transactionId: string
    items: {
      itemType: 'SERVICE' | 'PRODUCT'
      serviceId?: string
      productId?: string
      itemName: string
      quantity: number
      unitPrice: number
    }[]
    discountNominal?: number
    discountPercent?: number
  }[]
  paymentMethod: PaymentMethod
  discountMode?: 'PER_PATIENT' | 'EQUAL' | 'PROPORTIONAL'
  discountNominal?: number
  discountPercent?: number
  notes?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'KASIR'])

  if (!data.entries || data.entries.length < 2) {
    throw new Error('Pilih minimal 2 tagihan tertunda untuk pembayaran gabungan.')
  }

  const uniqueIds = new Set(data.entries.map((e) => e.transactionId))
  if (uniqueIds.size !== data.entries.length) {
    throw new Error('Terdapat tagihan duplikat dalam daftar pembayaran gabungan.')
  }

  for (const entry of data.entries) {
    if (!entry.items || entry.items.length === 0) {
      throw new Error('Setiap pasien dalam bill gabungan wajib memiliki minimal 1 layanan atau produk.')
    }
    for (const item of entry.items) {
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new Error(`Kuantitas untuk "${item.itemName}" harus bilangan bulat minimal 1.`)
      }
    }
  }

  const calculateFee = (
    feeType: string | null | undefined,
    feeValue: number | null | undefined,
    unitPrice: number,
    quantity: number
  ) => {
    if (!feeType || !feeValue) return 0
    if (feeType === 'PERCENTAGE') {
      return Math.round(unitPrice * (Number(feeValue) / 100) * quantity)
    }
    return Math.round(Number(feeValue) * quantity)
  }

  const result = await prisma.$transaction(async (tx) => {
    const txIds = data.entries.map((e) => e.transactionId)
    const oldTxs = await tx.transaction.findMany({
      where: { id: { in: txIds } },
      include: {
        patient: { select: { id: true, name: true, noRM: true } },
        queue: { include: { booking: true } },
      },
    })

    if (oldTxs.length !== txIds.length) {
      throw new Error('Salah satu tagihan tidak ditemukan.')
    }

    const oldTxMap = new Map(oldTxs.map((t) => [t.id, t]))

    for (const oldTx of oldTxs) {
      if (oldTx.status !== 'PENDING') {
        throw new Error(
          `Faktur ${oldTx.invoiceId} bukan berstatus Tertunda dan tidak dapat digabungkan.`
        )
      }
      if (oldTx.billingGroupId) {
        throw new Error(`Faktur ${oldTx.invoiceId} sudah tergabung dalam pembayaran lain.`)
      }
    }

    // Load all unique services & products across ALL merged entries
    const allServiceIds = Array.from(
      new Set(
        data.entries.flatMap((e) =>
          e.items
            .filter((i) => i.itemType === 'SERVICE' && i.serviceId)
            .map((i) => i.serviceId as string)
        )
      )
    )
    const allProductIds = Array.from(
      new Set(
        data.entries.flatMap((e) =>
          e.items
            .filter((i) => i.itemType === 'PRODUCT' && i.productId)
            .map((i) => i.productId as string)
        )
      )
    )

    const [services, products] = await Promise.all([
      allServiceIds.length > 0
        ? tx.service.findMany({
            where: { id: { in: allServiceIds } },
            include: {
              promotions: { where: { isActive: true }, take: 1 },
              linkedProducts: { select: { productId: true } },
            },
          })
        : Promise.resolve([]),
      allProductIds.length > 0
        ? tx.product.findMany({ where: { id: { in: allProductIds } } })
        : Promise.resolve([]),
    ])

    const serviceMap = new Map(services.map((s) => [s.id, s]))
    const productMap = new Map(products.map((p) => [p.id, p]))

    // Aggregate total requested stock across ALL merged patients to prevent overselling
    const totalRequestedProductQty = new Map<string, number>()
    for (const entry of data.entries) {
      for (const item of entry.items) {
        if (item.itemType === 'PRODUCT' && item.productId) {
          totalRequestedProductQty.set(
            item.productId,
            (totalRequestedProductQty.get(item.productId) || 0) + item.quantity
          )
        }
      }
    }

    for (const [productId, neededQty] of totalRequestedProductQty.entries()) {
      const product = productMap.get(productId)
      if (!product) throw new Error('Salah satu produk tidak ditemukan di inventori.')
      if (product.stock < neededQty) {
        throw new Error(
          `Stok "${product.name}" tidak mencukupi untuk pembayaran gabungan (tersisa ${product.stock}, total dibutuhkan ${neededQty}).`
        )
      }
    }

    // Build verified items per transaction entry
    const builtEntries = data.entries.map((entry) => {
      const oldTx = oldTxMap.get(entry.transactionId)!
      const entryLinkedIds = new Set<string>()
      entry.items.forEach((i) => {
        if (i.itemType === 'SERVICE' && i.serviceId) {
          const svc = serviceMap.get(i.serviceId)
          svc?.linkedProducts.forEach((lp) => entryLinkedIds.add(lp.productId))
        }
      })

      const builtItems = entry.items.map((item) => {
        if (item.itemType === 'SERVICE' && item.serviceId) {
          const service = serviceMap.get(item.serviceId)
          if (!service) throw new Error(`Layanan "${item.itemName}" tidak ditemukan.`)
          const unitPrice = getEffectiveServicePrice(service)
          const doctorFee = oldTx.queue?.doctorId
            ? calculateFee(service.doctorFeeType, Number(service.doctorFeeValue), unitPrice, item.quantity)
            : 0
          const therapistFee = oldTx.queue?.therapistId
            ? calculateFee(service.therapistFeeType, Number(service.therapistFeeValue), unitPrice, item.quantity)
            : 0
          return {
            itemType: 'SERVICE' as const,
            serviceId: service.id,
            productId: null,
            itemName: service.name,
            quantity: item.quantity,
            unitPrice,
            subtotal: unitPrice * item.quantity,
            doctorFee,
            therapistFee,
          }
        }
        if (item.itemType === 'PRODUCT' && item.productId) {
          const product = productMap.get(item.productId)
          if (!product) throw new Error(`Produk "${item.itemName}" tidak ditemukan.`)
          const isLinked = entryLinkedIds.has(product.id)
          const unitPrice = isLinked ? 0 : Math.max(0, Math.round(Number(product.price)))
          return {
            itemType: 'PRODUCT' as const,
            serviceId: null,
            productId: product.id,
            itemName: product.name,
            quantity: item.quantity,
            unitPrice,
            subtotal: unitPrice * item.quantity,
            doctorFee: 0,
            therapistFee: 0,
          }
        }
        throw new Error(`Item "${item.itemName}" tidak valid.`)
      })

      const entrySubtotal = builtItems.reduce((s, i) => s + i.subtotal, 0)
      return {
        oldTx,
        builtItems,
        entrySubtotal,
        discountNominal: entry.discountNominal,
        discountPercent: entry.discountPercent,
      }
    })

    const grandSubtotal = builtEntries.reduce((s, e) => s + e.entrySubtotal, 0)
    const discountMode = data.discountMode || 'EQUAL'

    let allocatedDiscounts
    let combinedDiscount

    if (discountMode === 'PER_PATIENT') {
      allocatedDiscounts = builtEntries.map((e) =>
        calculateCombinedDiscount({
          subtotal: e.entrySubtotal,
          discountNominal: e.discountNominal,
          discountPercent: e.discountPercent,
        })
      )
      const totalNominal = allocatedDiscounts.reduce((s, d) => s + d.discountNominal, 0)
      const totalPctAmt = allocatedDiscounts.reduce((s, d) => s + d.discountPercentAmount, 0)
      const totalDiscount = allocatedDiscounts.reduce((s, d) => s + d.discountAmount, 0)
      const totalAmount = allocatedDiscounts.reduce((s, d) => s + d.totalAmount, 0)
      const effectivePct =
        grandSubtotal > 0 && totalPctAmt > 0
          ? Number(((totalPctAmt / grandSubtotal) * 100).toFixed(2))
          : 0
      combinedDiscount = {
        subtotal: grandSubtotal,
        discountPercent: effectivePct,
        discountPercentAmount: totalPctAmt,
        discountNominal: totalNominal,
        discountAmount: totalDiscount,
        totalAmount,
      }
    } else if (discountMode === 'EQUAL') {
      combinedDiscount = calculateCombinedDiscount({
        subtotal: grandSubtotal,
        discountNominal: data.discountNominal,
        discountPercent: data.discountPercent,
      })
      allocatedDiscounts = allocateEqualDiscount(
        builtEntries.map((e) => e.entrySubtotal),
        combinedDiscount
      )
    } else {
      combinedDiscount = calculateCombinedDiscount({
        subtotal: grandSubtotal,
        discountNominal: data.discountNominal,
        discountPercent: data.discountPercent,
      })
      allocatedDiscounts = allocateCombinedDiscount(
        builtEntries.map((e) => e.entrySubtotal),
        combinedDiscount
      )
    }

    // Generate group code #GRP-YYYYMMDD-N
    const now = new Date()
    const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate()
    ).padStart(2, '0')}`
    const groupPrefix = `#GRP-${datePart}-`
    const existingGroups = await tx.billingGroup.findMany({
      where: { groupCode: { startsWith: groupPrefix } },
      select: { groupCode: true },
    })
    let maxGroupSeq = 0
    for (const g of existingGroups) {
      const seq = parseInt(g.groupCode.slice(groupPrefix.length), 10)
      if (!Number.isNaN(seq) && seq > maxGroupSeq) maxGroupSeq = seq
    }
    const groupCode = `${groupPrefix}${maxGroupSeq + 1}`

    const patientNames = builtEntries
      .map((e) => e.oldTx.patient?.name)
      .filter(Boolean)
      .join(' & ')
    const combinedNote = data.notes?.trim()
      ? data.notes.trim()
      : patientNames
      ? `Pembayaran gabungan: ${patientNames}`
      : 'Pembayaran gabungan'

    const billingGroup = await tx.billingGroup.create({
      data: {
        groupCode,
        payerPatientId: builtEntries[0].oldTx.patientId || null,
        cashierId: actor.userId,
        subtotal: combinedDiscount.subtotal,
        discountNominal: combinedDiscount.discountNominal,
        discountPercent: combinedDiscount.discountPercent,
        discountPercentAmount: combinedDiscount.discountPercentAmount,
        discountAmount: combinedDiscount.discountAmount,
        totalAmount: combinedDiscount.totalAmount,
        paymentMethod: data.paymentMethod,
        notes: combinedNote,
        paidAt: now,
      },
    })

    // Track live stock across sequential per-transaction deductions
    const runningStock = new Map(products.map((p) => [p.id, p.stock]))
    const primaryTxId = builtEntries[0].oldTx.id

    for (let idx = 0; idx < builtEntries.length; idx++) {
      const { oldTx, builtItems } = builtEntries[idx]
      const alloc = allocatedDiscounts[idx]

      await tx.transactionItem.deleteMany({ where: { transactionId: oldTx.id } })

      await tx.transaction.update({
        where: { id: oldTx.id },
        data: {
          billingGroupId: billingGroup.id,
          status: 'PAID',
          paymentMethod: data.paymentMethod,
          cashierId: oldTx.cashierId || actor.userId,
          paidAt: now,
          subtotal: alloc.subtotal,
          discountNominal: alloc.discountNominal,
          discountPercent: alloc.discountPercent,
          discountPercentAmount: alloc.discountPercentAmount,
          discountAmount: alloc.discountAmount,
          totalAmount: alloc.totalAmount,
          notes: `[${groupCode}] ${combinedNote}`,
          items: { create: builtItems },
        },
      })

      // Deduct stock per item used in this transaction
      const entryProdQty = new Map<string, number>()
      builtItems.forEach((bi) => {
        if (bi.itemType === 'PRODUCT' && bi.productId) {
          entryProdQty.set(bi.productId, (entryProdQty.get(bi.productId) || 0) + bi.quantity)
        }
      })

      for (const [productId, qty] of entryProdQty.entries()) {
        const product = productMap.get(productId)!
        const before = runningStock.get(productId) ?? product.stock
        const after = before - qty
        runningStock.set(productId, after)

        await tx.product.update({
          where: { id: productId },
          data: {
            stock: after,
            stockStatus: calculateStockStatus(after, product.expiryDate),
          },
        })
        await tx.stockMovement.create({
          data: {
            productId,
            performedById: actor.employeeId,
            movementType: 'SALE',
            quantity: qty,
            stockBefore: before,
            stockAfter: after,
            referenceNote: `Gabung Bill ${groupCode} (${oldTx.invoiceId})`,
          },
        })
      }

      // Close queue & booking
      if (oldTx.queueId) {
        await tx.queue.update({
          where: { id: oldTx.queueId },
          data: { status: 'DONE' },
        })
        if (oldTx.queue?.booking) {
          await tx.booking.update({
            where: { id: oldTx.queue.booking.id },
            data: { status: 'COMPLETED' },
          })
        }
      }

      // Create separate MedicalRecord for EACH patient in the combined bill!
      const hasServiceItems = builtItems.some((i) => i.itemType === 'SERVICE')
      if (oldTx.patientId && oldTx.transactionType === 'CLINIC_SERVICE' && hasServiceItems) {
        await tx.medicalRecord.create({
          data: {
            patientId: oldTx.patientId,
            transactionId: oldTx.id,
            doctorId: oldTx.queue?.doctorId || null,
            therapistId: oldTx.queue?.therapistId || null,
            visitDate: oldTx.createdAt,
            anamnesis: null,
            diagnosis: null,
            treatment: null,
            notes: null,
          },
        })
        await tx.patient.update({
          where: { id: oldTx.patientId },
          data: { status: 'RETURNING' },
        })
      }
    }

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'CREATE',
        entityType: 'BillingGroup',
        entityId: billingGroup.id,
        newValue: JSON.stringify({
          groupCode,
          transactionIds: txIds,
          totalAmount: combinedDiscount.totalAmount,
          discountAmount: combinedDiscount.discountAmount,
          paymentMethod: data.paymentMethod,
        }),
      },
    })

    return {
      billingGroupId: billingGroup.id,
      groupCode,
      primaryTransactionId: primaryTxId,
      totalAmount: combinedDiscount.totalAmount,
    }
  })

  return JSON.parse(JSON.stringify(result))
}

export async function getTransactionStats() {
  await requireActiveSession(['OWNER', 'KASIR'])

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const [todayPaid, todayPending, todayRevenue] = await Promise.all([
    prisma.transaction.count({
      where: { status: 'PAID', createdAt: { gte: today } },
    }),
    prisma.transaction.count({
      where: { status: 'PENDING', createdAt: { gte: today } },
    }),
    prisma.transaction.aggregate({
      where: { status: 'PAID', createdAt: { gte: today } },
      _sum: { totalAmount: true },
    }),
  ])

  return {
    todayPaidCount: todayPaid,
    todayPendingCount: todayPending,
    todayRevenue: Number(todayRevenue._sum.totalAmount || 0),
    todayTotalTransactions: todayPaid + todayPending,
  }
}

export async function updateTransaction(
  id: string,
  data: {
    status?: TransactionStatus
    paymentMethod?: PaymentMethod
    totalAmount?: number
    discountAmount?: number
    discountNominal?: number
    discountPercent?: number
    notes?: string
  }
) {
  const actor = await requireActiveSession(['OWNER'])

  const ALLOWED_STATUS_TRANSITIONS: Record<TransactionStatus, TransactionStatus[]> = {
    PENDING: ['PENDING', 'CANCELLED'],
    PAID: ['PAID', 'CANCELLED', 'REFUNDED'],
    CANCELLED: ['CANCELLED'],
    REFUNDED: ['REFUNDED'],
  }

  const updated = await prisma.$transaction(async (tx) => {
    const oldTx = await tx.transaction.findUnique({
      where: { id },
      include: { items: true, queue: { include: { booking: true } } },
    })
    if (!oldTx) throw new Error('Transaksi tidak ditemukan.')

    const nextStatus = data.status ?? oldTx.status
    const allowedTargets = ALLOWED_STATUS_TRANSITIONS[oldTx.status] || [oldTx.status]

    if (!allowedTargets.includes(nextStatus)) {
      if (oldTx.status === 'PENDING' && nextStatus === 'PAID') {
        throw new Error(
          'Tagihan tertunda tidak bisa diubah langsung ke Lunas dari sini. Silakan proses lewat menu Kasir → Billing agar stok, fee staf, dan rekam medis tercatat otomatis.'
        )
      }
      if (oldTx.status === 'PAID' && nextStatus === 'PENDING') {
        throw new Error(
          'Transaksi yang sudah Lunas tidak bisa dikembalikan ke Tertunda agar stok tidak terpotong dua kali. Gunakan status Dibatalkan atau Refund.'
        )
      }
      throw new Error(
        'Transaksi yang sudah Dibatalkan atau Refund bersifat final dan tidak dapat diaktifkan kembali. Silakan buat transaksi baru.'
      )
    }

    const subtotal = Number(oldTx.subtotal || 0)
    const isFinalUnpaid = oldTx.status === 'CANCELLED' || oldTx.status === 'REFUNDED'
    const hasDiscountInput =
      data.discountNominal !== undefined ||
      data.discountPercent !== undefined ||
      data.discountAmount !== undefined

    // Only allow recalculating discounts on PAID transactions with items; preserve values on final/PENDING empty bills
    const discountCalc =
      oldTx.status === 'PAID' && hasDiscountInput
        ? calculateCombinedDiscount({
            subtotal,
            discountNominal: data.discountNominal,
            discountPercent: data.discountPercent,
            discountAmount: data.discountAmount,
          })
        : {
            subtotal,
            discountNominal: Number(oldTx.discountNominal || 0),
            discountPercent: Number(oldTx.discountPercent || 0),
            discountPercentAmount: Number(oldTx.discountPercentAmount || 0),
            discountAmount: Number(oldTx.discountAmount || 0),
            totalAmount: isFinalUnpaid
              ? Number(oldTx.totalAmount || 0)
              : subtotal > 0
              ? Math.max(0, subtotal - Number(oldTx.discountAmount || 0))
              : Number(oldTx.totalAmount || 0),
          }

    // Restore stock when transitioning PAID -> CANCELLED or REFUNDED
    const shouldRestoreStock =
      oldTx.status === 'PAID' && (nextStatus === 'CANCELLED' || nextStatus === 'REFUNDED')

    if (shouldRestoreStock) {
      for (const item of oldTx.items) {
        if (item.productId) {
          const product = await tx.product.findUnique({ where: { id: item.productId } })
          if (product) {
            const newStock = product.stock + item.quantity
            await tx.product.update({
              where: { id: item.productId },
              data: {
                stock: newStock,
                stockStatus: calculateStockStatus(newStock, product.expiryDate),
              },
            })
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                performedById: actor.employeeId,
                movementType: 'ADJUSTMENT',
                quantity: item.quantity,
                stockBefore: product.stock,
                stockAfter: newStock,
                referenceNote: `Pengembalian stok (${nextStatus}) ${oldTx.invoiceId}`,
              },
            })
          }
        }
      }
    }

    // If cancelling a PENDING transaction, also cancel its linked active queue/booking
    if (oldTx.status === 'PENDING' && nextStatus === 'CANCELLED' && oldTx.queueId) {
      if (oldTx.queue && (oldTx.queue.status === 'WAITING' || oldTx.queue.status === 'IN_ROOM')) {
        await tx.queue.update({
          where: { id: oldTx.queueId },
          data: { status: 'CANCELLED' },
        })
      }
      if (
        oldTx.queue?.booking &&
        ['BOOKED', 'CONFIRMED', 'CHECKED_IN'].includes(oldTx.queue.booking.status)
      ) {
        await tx.booking.update({
          where: { id: oldTx.queue.booking.id },
          data: { status: 'CANCELLED' },
        })
      }
    }

    const saved = await tx.transaction.update({
      where: { id },
      data: {
        status: nextStatus,
        paymentMethod: oldTx.status === 'PENDING' ? oldTx.paymentMethod : (data.paymentMethod ?? oldTx.paymentMethod),
        subtotal: discountCalc.subtotal,
        discountNominal: discountCalc.discountNominal,
        discountPercent: discountCalc.discountPercent,
        discountPercentAmount: discountCalc.discountPercentAmount,
        discountAmount: discountCalc.discountAmount,
        totalAmount: discountCalc.totalAmount,
        notes: data.notes !== undefined ? data.notes.trim() || null : oldTx.notes,
      },
    })

    if (oldTx.billingGroupId) {
      await syncBillingGroupTotals(tx, oldTx.billingGroupId)
    }

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'Transaction',
        entityId: id,
        oldValue: JSON.stringify({
          status: oldTx.status,
          discountAmount: oldTx.discountAmount,
          totalAmount: oldTx.totalAmount,
        }),
        newValue: JSON.stringify({
          status: saved.status,
          paymentMethod: saved.paymentMethod,
          discountAmount: saved.discountAmount,
          totalAmount: saved.totalAmount,
        }),
      },
    })

    return saved
  })

  return JSON.parse(JSON.stringify(updated))
}

export async function deleteTransaction(id: string) {
  const actor = await requireActiveSession(['OWNER'])

  const deleted = await prisma.$transaction(async (tx) => {
    const existing = await tx.transaction.findUnique({
      where: { id },
      include: { items: true, queue: { include: { booking: true } } },
    })
    if (!existing) throw new Error('Transaksi tidak ditemukan.')

    // If deleting a PENDING transaction, also cancel its linked active queue & booking
    if (existing.status === 'PENDING' && existing.queueId) {
      if (existing.queue && (existing.queue.status === 'WAITING' || existing.queue.status === 'IN_ROOM')) {
        await tx.queue.update({
          where: { id: existing.queueId },
          data: { status: 'CANCELLED' },
        })
      }
      if (
        existing.queue?.booking &&
        ['BOOKED', 'CONFIRMED', 'CHECKED_IN'].includes(existing.queue.booking.status)
      ) {
        await tx.booking.update({
          where: { id: existing.queue.booking.id },
          data: { status: 'CANCELLED' },
        })
      }
    }

    // Restore stock, recompute stockStatus, and record StockMovement if deleting a PAID transaction
    if (existing.status === 'PAID') {
      for (const item of existing.items) {
        if (item.productId) {
          const product = await tx.product.findUnique({ where: { id: item.productId } })
          if (product) {
            const newStock = product.stock + item.quantity
            await tx.product.update({
              where: { id: item.productId },
              data: {
                stock: newStock,
                stockStatus: calculateStockStatus(newStock, product.expiryDate),
              },
            })
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                performedById: actor.employeeId,
                movementType: 'ADJUSTMENT',
                quantity: item.quantity,
                stockBefore: product.stock,
                stockAfter: newStock,
                referenceNote: `Hapus transaksi ${existing.invoiceId}`,
              },
            })
          }
        }
      }
    }

    await tx.transactionItem.deleteMany({ where: { transactionId: id } })
    await tx.medicalRecord.deleteMany({ where: { transactionId: id } })

    const removed = await tx.transaction.delete({ where: { id } })

    if (existing.billingGroupId) {
      await syncBillingGroupTotals(tx, existing.billingGroupId)
    }

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'DELETE',
        entityType: 'Transaction',
        entityId: id,
        oldValue: JSON.stringify({
          invoiceId: existing.invoiceId,
          status: existing.status,
          totalAmount: existing.totalAmount,
        }),
        newValue: '',
      },
    })

    return removed
  })

  return JSON.parse(JSON.stringify(deleted))
}

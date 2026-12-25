'use server'

import prisma from '@/lib/prisma'
import type { StockStatus, StockMovementType } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'
import { calculateStockStatus } from '@/lib/stock'

// ============================================================
// PRODUCT / INVENTORY — Server Actions
// ============================================================

export async function getProducts(filters?: {
  search?: string
  status?: StockStatus | 'ALL'
  category?: string
}) {
  await requireActiveSession(['OWNER', 'KASIR', 'APOTEKER'])

  const where: Record<string, unknown> = {}

  if (filters?.search) {
    where.name = { contains: filters.search, mode: 'insensitive' }
  }
  if (filters?.status && filters.status !== 'ALL') {
    where.stockStatus = filters.status
  }
  if (filters?.category) {
    where.category = filters.category
  }

  const products = await prisma.product.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  })

  // Compute accurate live status in memory without spamming DB writes on every poll
  const syncedProducts = products.map((product) => ({
    ...product,
    stockStatus: calculateStockStatus(product.stock, product.expiryDate),
  }))

  const finalProducts =
    filters?.status && filters.status !== 'ALL'
      ? syncedProducts.filter((p) => p.stockStatus === filters.status)
      : syncedProducts

  return JSON.parse(JSON.stringify(finalProducts))
}

export async function getProductById(id: string) {
  await requireActiveSession(['OWNER', 'KASIR', 'APOTEKER'])

  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      stockMovements: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { performedBy: { select: { name: true } } },
      },
      serviceProducts: {
        include: { service: { select: { name: true } } },
      },
    },
  })

  return JSON.parse(JSON.stringify(product))
}

export async function createProduct(data: {
  name: string
  category: string
  stock: number
  price: number
  batchNo?: string
  expiryDate?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'APOTEKER'])

  const stock = Math.max(0, Math.round(Number(data.stock || 0)))
  const price = Math.max(0, Math.round(Number(data.price || 0)))
  const expiryDateObj = data.expiryDate ? new Date(data.expiryDate) : null
  const stockStatus = calculateStockStatus(stock, expiryDateObj)

  const product = await prisma.$transaction(async (tx) => {
    const created = await tx.product.create({
      data: {
        name: data.name.trim(),
        category: data.category.trim(),
        stock,
        price,
        stockStatus,
        icon: 'medication',
        batchNo: data.batchNo?.trim() || `NEW-${Date.now()}`,
        lastRestock: new Date(),
        expiryDate: expiryDateObj,
      },
    })

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'CREATE',
        entityType: 'Product',
        entityId: created.id,
        newValue: JSON.stringify(created),
      },
    })

    if (stock > 0) {
      await tx.stockMovement.create({
        data: {
          productId: created.id,
          performedById: actor.employeeId,
          movementType: 'RESTOCK',
          quantity: stock,
          stockBefore: 0,
          stockAfter: stock,
          referenceNote: 'Stok awal saat penambahan produk',
        },
      })
    }

    return created
  })

  return JSON.parse(JSON.stringify(product))
}

export async function updateProduct(
  id: string,
  data: { name?: string; category?: string; stock?: number; price?: number; expiryDate?: string }
) {
  const actor = await requireActiveSession(['OWNER', 'APOTEKER'])

  const product = await prisma.$transaction(async (tx) => {
    const oldProduct = await tx.product.findUnique({ where: { id } })
    if (!oldProduct) throw new Error('Produk tidak ditemukan.')

    const currentStock =
      data.stock !== undefined ? Math.max(0, Math.round(Number(data.stock))) : oldProduct.stock
    const currentExpiry =
      data.expiryDate !== undefined
        ? data.expiryDate
          ? new Date(data.expiryDate)
          : null
        : oldProduct.expiryDate

    const stockStatus = calculateStockStatus(currentStock, currentExpiry)

    const updated = await tx.product.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.category !== undefined ? { category: data.category.trim() } : {}),
        ...(data.stock !== undefined ? { stock: currentStock } : {}),
        ...(data.price !== undefined ? { price: Math.max(0, Math.round(Number(data.price))) } : {}),
        expiryDate:
          data.expiryDate !== undefined
            ? data.expiryDate
              ? new Date(data.expiryDate)
              : null
            : undefined,
        stockStatus,
      },
    })

    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'Product',
        entityId: id,
        oldValue: JSON.stringify(oldProduct),
        newValue: JSON.stringify(updated),
      },
    })

    if (data.stock !== undefined && currentStock !== oldProduct.stock) {
      const diff = currentStock - oldProduct.stock
      await tx.stockMovement.create({
        data: {
          productId: updated.id,
          performedById: actor.employeeId,
          movementType: 'ADJUSTMENT',
          quantity: Math.abs(diff),
          stockBefore: oldProduct.stock,
          stockAfter: currentStock,
          referenceNote: `Penyesuaian stok manual (${diff > 0 ? `+${diff}` : diff})`,
        },
      })
    }

    return updated
  })

  return JSON.parse(JSON.stringify(product))
}

export async function restockProduct(
  productId: string,
  quantity: number,
  performedById?: string
) {
  const actor = await requireActiveSession(['OWNER', 'APOTEKER'])
  const qty = Math.round(Number(quantity))
  if (!Number.isFinite(qty) || qty < 1) {
    throw new Error('Jumlah restock minimal 1 unit.')
  }

  const updated = await prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: productId } })
    if (!product) throw new Error('Produk tidak ditemukan.')

    const newStock = product.stock + qty

    const saved = await tx.product.update({
      where: { id: productId },
      data: {
        stock: newStock,
        stockStatus: calculateStockStatus(newStock, product.expiryDate),
        lastRestock: new Date(),
      },
    })

    await tx.stockMovement.create({
      data: {
        productId,
        performedById: performedById || actor.employeeId || null,
        movementType: 'RESTOCK',
        quantity: qty,
        stockBefore: product.stock,
        stockAfter: newStock,
        referenceNote: `Restock manual +${qty} unit`,
      },
    })

    return saved
  })

  return JSON.parse(JSON.stringify(updated))
}

export async function recordStockMovement(data: {
  productId: string
  movementType: StockMovementType
  quantity: number
  performedById?: string
  referenceNote?: string
}) {
  const actor = await requireActiveSession(['OWNER', 'APOTEKER'])
  const qty = Math.round(Number(data.quantity))
  if (!Number.isFinite(qty) || qty < 1) {
    throw new Error('Jumlah mutasi minimal 1 unit.')
  }

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: data.productId } })
    if (!product) throw new Error('Produk tidak ditemukan.')

    const isDeduction = ['SALE', 'USAGE', 'EXPIRED'].includes(data.movementType)
    if (isDeduction && product.stock < qty) {
      throw new Error(
        `Stok "${product.name}" tidak mencukupi (tersisa ${product.stock}, diminta keluar ${qty}).`
      )
    }
    const newStock = isDeduction ? product.stock - qty : product.stock + qty

    await tx.product.update({
      where: { id: data.productId },
      data: {
        stock: newStock,
        stockStatus: calculateStockStatus(newStock, product.expiryDate),
      },
    })

    return tx.stockMovement.create({
      data: {
        productId: data.productId,
        performedById: data.performedById || actor.employeeId || null,
        movementType: data.movementType,
        quantity: qty,
        stockBefore: product.stock,
        stockAfter: newStock,
        referenceNote: data.referenceNote || null,
      },
    })
  })
}

export async function getAllStockMovements() {
  await requireActiveSession(['OWNER', 'APOTEKER'])

  const movements = await prisma.stockMovement.findMany({
    include: {
      product: { select: { name: true } },
      performedBy: { select: { name: true } },
    },
    orderBy: { createdAt: 'desc' },
  })

  return JSON.parse(JSON.stringify(movements))
}

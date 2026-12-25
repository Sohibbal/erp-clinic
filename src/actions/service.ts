'use server'

import prisma from '@/lib/prisma'
import type { DiscountType } from '@/generated/prisma/client'
import { requireActiveSession } from '@/lib/session'

// ============================================================
// SERVICE — Server Actions
// ============================================================

export async function getServices(search?: string) {
  const where = search
    ? {
        OR: [
          { name: { contains: search, mode: 'insensitive' as const } },
          { id: { contains: search, mode: 'insensitive' as const } },
        ],
      }
    : {}

  const services = await prisma.service.findMany({
    where,
    include: {
      linkedProducts: {
        include: {
          product: {
            select: { name: true, stock: true, stockStatus: true, price: true },
          },
        },
      },
      promotions: {
        where: { isActive: true },
        take: 1,
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  return JSON.parse(JSON.stringify(services))
}

export async function getServiceById(id: string) {
  const service = await prisma.service.findUnique({
    where: { id },
    include: {
      linkedProducts: {
        include: {
          product: true,
        },
      },
      promotions: true,
    },
  })

  return JSON.parse(JSON.stringify(service))
}

export async function createService(data: {
  name: string
  description?: string
  basePrice: number
  promoActive?: boolean
  promoType?: DiscountType
  promoValue?: number
  linkedProductIds?: string[]
  doctorFeeType?: DiscountType
  doctorFeeValue?: number
  therapistFeeType?: DiscountType
  therapistFeeValue?: number
}) {
  const actor = await requireActiveSession(['OWNER'])

  const service = await prisma.service.create({
    data: {
      name: data.name.trim(),
      description: data.description?.trim() || null,
      basePrice: Math.max(0, Number(data.basePrice || 0)),
      isActive: true,
      doctorFeeType: data.doctorFeeType || null,
      doctorFeeValue: Math.max(0, Number(data.doctorFeeValue || 0)),
      therapistFeeType: data.therapistFeeType || null,
      therapistFeeValue: Math.max(0, Number(data.therapistFeeValue || 0)),
      ...(data.promoActive
        ? {
            promotions: {
              create: {
                isActive: true,
                discountType: data.promoType || 'PERCENTAGE',
                discountValue: Math.max(0, Number(data.promoValue || 0)),
              },
            },
          }
        : {}),
      ...(data.linkedProductIds && data.linkedProductIds.length > 0
        ? {
            linkedProducts: {
              create: data.linkedProductIds.map((productId) => ({
                product: { connect: { id: productId } },
                defaultQty: 1,
              })),
            },
          }
        : {}),
    },
  })

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'Service',
      entityId: service.id,
      newValue: JSON.stringify(service),
    },
  })

  return JSON.parse(JSON.stringify(service))
}

export async function updateService(
  id: string,
  data: {
    name?: string
    description?: string
    basePrice?: number
    promoActive?: boolean
    promoType?: DiscountType
    promoValue?: number
    linkedProductIds?: string[]
    doctorFeeType?: DiscountType
    doctorFeeValue?: number
    therapistFeeType?: DiscountType
    therapistFeeValue?: number
  }
) {
  const actor = await requireActiveSession(['OWNER'])

  const service = await prisma.service.update({
    where: { id },
    data: {
      ...(data.name ? { name: data.name.trim() } : {}),
      ...(data.description !== undefined ? { description: data.description.trim() || null } : {}),
      ...(data.basePrice !== undefined ? { basePrice: Math.max(0, Number(data.basePrice)) } : {}),
      ...(data.doctorFeeType !== undefined ? { doctorFeeType: data.doctorFeeType } : {}),
      ...(data.doctorFeeValue !== undefined ? { doctorFeeValue: Math.max(0, Number(data.doctorFeeValue)) } : {}),
      ...(data.therapistFeeType !== undefined ? { therapistFeeType: data.therapistFeeType } : {}),
      ...(data.therapistFeeValue !== undefined ? { therapistFeeValue: Math.max(0, Number(data.therapistFeeValue)) } : {}),
    },
  })

  if (data.promoActive !== undefined) {
    const existingPromo = await prisma.promotion.findFirst({
      where: { serviceId: id },
      orderBy: { createdAt: 'desc' },
    })

    if (existingPromo) {
      await prisma.promotion.update({
        where: { id: existingPromo.id },
        data: {
          isActive: data.promoActive,
          ...(data.promoType ? { discountType: data.promoType } : {}),
          ...(data.promoValue !== undefined ? { discountValue: Math.max(0, Number(data.promoValue)) } : {}),
        },
      })
    } else if (data.promoActive) {
      await prisma.promotion.create({
        data: {
          serviceId: id,
          isActive: true,
          discountType: data.promoType || 'PERCENTAGE',
          discountValue: Math.max(0, Number(data.promoValue || 0)),
        },
      })
    }
  }

  if (data.linkedProductIds !== undefined) {
    await prisma.serviceProduct.deleteMany({
      where: { serviceId: id },
    })

    if (data.linkedProductIds.length > 0) {
      await prisma.serviceProduct.createMany({
        data: data.linkedProductIds.map((productId) => ({
          serviceId: id,
          productId,
          defaultQty: 1,
        })),
      })
    }
  }

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'Service',
      entityId: id,
      newValue: JSON.stringify(data),
    },
  })

  return JSON.parse(JSON.stringify(service))
}

export async function deleteService(id: string) {
  const actor = await requireActiveSession(['OWNER'])
  const service = await prisma.service.findUnique({ where: { id } })
  if (!service) throw new Error('Layanan tidak ditemukan.')

  try {
    const deleted = await prisma.$transaction(async (tx) => {
      const removed = await tx.service.delete({ where: { id } })
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'DELETE',
          entityType: 'Service',
          entityId: id,
          oldValue: JSON.stringify(service),
        },
      })
      return removed
    })
    return JSON.parse(JSON.stringify(deleted))
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code
    if (code === 'P2003') {
      throw new Error('Layanan masih digunakan pada riwayat transaksi atau booking sehingga tidak dapat dihapus.')
    }
    throw error
  }
}

'use server'

import prisma from '@/lib/prisma'
import { requireActiveSession } from '@/lib/session'
import { sortOperatingHours, timeToMinutes } from '@/lib/booking-utils'

// ============================================================
// CLINIC — Server Actions (Profile & Operating Hours)
// ============================================================

export async function getClinicProfile() {
  const clinic = await prisma.clinic.findFirst({
    include: { operatingHours: true },
  })

  if (!clinic) {
    const created = await prisma.clinic.create({
      data: {
        name: 'Sunrise Healthy Skin & Anti Aging',
        address: 'Jl. Sei Rumbai, Kota Lama, Kunto Darussalam, Rokan Hulu, Riau',
        phone: '082362187886',
        email: 'info@sunrise-clinic.co.id',
        licenseNumber: 'SIP-2023-JKT-00412',
        operatingHours: {
          create: [
            { dayOfWeek: 'Senin', openTime: '09:00', closeTime: '18:00', isOpen: true },
            { dayOfWeek: 'Selasa', openTime: '09:00', closeTime: '18:00', isOpen: true },
            { dayOfWeek: 'Rabu', openTime: '09:00', closeTime: '18:00', isOpen: true },
            { dayOfWeek: 'Kamis', openTime: '09:00', closeTime: '18:00', isOpen: true },
            { dayOfWeek: 'Jumat', openTime: '09:00', closeTime: '18:00', isOpen: true },
            { dayOfWeek: 'Sabtu', openTime: '10:00', closeTime: '15:00', isOpen: true },
            { dayOfWeek: 'Minggu', openTime: '00:00', closeTime: '00:00', isOpen: false },
          ],
        },
      },
      include: { operatingHours: true },
    })
    return {
      ...created,
      operatingHours: sortOperatingHours(created.operatingHours),
    }
  }

  return {
    ...clinic,
    operatingHours: sortOperatingHours(clinic.operatingHours),
  }
}

export async function updateClinicProfile(data: {
  name: string
  address: string
  phone: string
  email: string
}) {
  const actor = await requireActiveSession(['OWNER'])
  const clinic = await prisma.clinic.findFirst()
  if (!clinic) throw new Error('Clinic not found')

  const updated = await prisma.clinic.update({
    where: { id: clinic.id },
    data,
  })

  await prisma.auditLog.create({
    data: {
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'Clinic',
      entityId: clinic.id,
      oldValue: JSON.stringify(clinic),
      newValue: JSON.stringify(updated),
    },
  })

  return updated
}

export async function updateOperatingHours(
  hours: {
    dayOfWeek: string
    openTime: string
    closeTime: string
    isOpen: boolean
  }[]
) {
  await requireActiveSession(['OWNER'])
  const clinic = await prisma.clinic.findFirst()
  if (!clinic) throw new Error('Clinic not found')

  for (const hour of hours) {
    if (hour.isOpen) {
      const openMin = timeToMinutes(hour.openTime)
      const closeMin = timeToMinutes(hour.closeTime)
      if (openMin < 0 || closeMin <= openMin) {
        throw new Error(
          `Jam tutup hari ${hour.dayOfWeek} harus lebih besar dari jam buka.`
        )
      }
    }
    await prisma.operatingHours.upsert({
      where: {
        clinicId_dayOfWeek: {
          clinicId: clinic.id,
          dayOfWeek: hour.dayOfWeek,
        },
      },
      update: {
        openTime: hour.openTime,
        closeTime: hour.closeTime,
        isOpen: hour.isOpen,
      },
      create: {
        clinicId: clinic.id,
        dayOfWeek: hour.dayOfWeek,
        openTime: hour.openTime,
        closeTime: hour.closeTime,
        isOpen: hour.isOpen,
      },
    })
  }

  const updated = await prisma.operatingHours.findMany({
    where: { clinicId: clinic.id },
  })
  return sortOperatingHours(updated)
}

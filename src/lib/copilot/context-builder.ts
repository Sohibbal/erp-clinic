import prisma from '@/lib/prisma'
import { calculateStockStatus } from '@/lib/stock'
import { formatCurrency } from '@/lib/utils'
import { sortOperatingHours, toDateKey } from '@/lib/booking-utils'
import type { CopilotScope, CopilotSnapshot } from '@/lib/copilot/types'

function getEffectiveServiceInfo(s: {
  id: string
  name: string
  description: string | null
  basePrice: unknown
  promotions: { isActive: boolean; discountType: string; discountValue: unknown }[]
}) {
  const basePrice = Math.round(Number(s.basePrice || 0))
  const promo = s.promotions?.[0]
  let finalPrice = basePrice
  let promoLabel: string | null = null

  if (promo?.isActive) {
    const val = Number(promo.discountValue || 0)
    if (promo.discountType === 'PERCENTAGE') {
      finalPrice = Math.max(0, Math.round(basePrice - (basePrice * val) / 100))
      promoLabel = `Diskon ${val}%`
    } else {
      finalPrice = Math.max(0, Math.round(basePrice - val))
      promoLabel = `Potongan ${formatCurrency(val)}`
    }
  }

  return {
    id: s.id,
    name: s.name,
    description: s.description,
    basePrice,
    finalPrice,
    promoLabel,
  }
}

export async function buildCopilotSnapshot(
  scope: CopilotScope,
  userName = 'Tim Sunrise'
): Promise<CopilotSnapshot> {
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
  const tomorrowStart = new Date(todayStart)
  tomorrowStart.setDate(tomorrowStart.getDate() + 1)
  const dayAfterStart = new Date(tomorrowStart)
  dayAfterStart.setDate(dayAfterStart.getDate() + 1)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

  const todayUtc = new Date(`${toDateKey(now)}T00:00:00.000Z`)
  const tomorrowUtc = new Date(`${toDateKey(tomorrowStart)}T00:00:00.000Z`)

  // PUBLIC: strictly clinic profile, operating hours, and active services/promos ONLY
  if (scope === 'PUBLIC') {
    const [clinic, services] = await Promise.all([
      prisma.clinic.findFirst({
        include: { operatingHours: true },
      }),
      prisma.service.findMany({
        where: { isActive: true },
        include: { promotions: { where: { isActive: true }, take: 1 } },
        orderBy: { name: 'asc' },
      }),
    ])

    const serviceInfos = services.map(getEffectiveServiceInfo)
    const activePromoCount = serviceInfos.filter((s) => s.promoLabel).length

    return {
      scope: 'PUBLIC',
      userName: 'Pengunjung',
      generatedAt: now.toISOString(),
      summaryMetrics: [
        { label: 'Treatment', value: `${serviceInfos.length} Layanan` },
        { label: 'Promo Aktif', value: `${activePromoCount} Promo` },
      ],
      facts: {
        clinic: clinic
          ? {
              name: clinic.name,
              address: clinic.address,
              phone: clinic.phone,
              operatingHours: sortOperatingHours(clinic.operatingHours).map((h) => ({
                dayOfWeek: h.dayOfWeek,
                openTime: h.openTime,
                closeTime: h.closeTime,
                isOpen: h.isOpen,
              })),
            }
          : {
              name: 'Sunrise Healthy Skin & Anti Aging',
              address: 'Jl. Sei Rumbai, Kota Lama, Kunto Darussalam, Rokan Hulu, Riau',
              phone: '082362187886',
              operatingHours: [],
            },
        services: serviceInfos,
      },
    }
  }

  // Shared non-PII queries for internal roles
  const [clinic, services, products] = await Promise.all([
    prisma.clinic.findFirst({
      include: { operatingHours: true },
    }),
    scope === 'OWNER' || scope === 'KASIR'
      ? prisma.service.findMany({
          where: { isActive: true },
          include: { promotions: { where: { isActive: true }, take: 1 } },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
    prisma.product.findMany({ orderBy: { stock: 'asc' } }),
  ])

  const liveProducts = products.map((p) => ({
    ...p,
    liveStatus: calculateStockStatus(p.stock, p.expiryDate),
  }))

  const outOfStock = liveProducts
    .filter((p) => p.liveStatus === 'OUT_OF_STOCK')
    .map((p) => ({ id: p.id, name: p.name, stock: p.stock, category: p.category }))
  const lowStock = liveProducts
    .filter((p) => p.liveStatus === 'LOW_STOCK')
    .map((p) => ({ id: p.id, name: p.name, stock: p.stock, category: p.category }))
  const expiring = liveProducts
    .filter((p) => p.liveStatus === 'EXPIRING')
    .map((p) => ({
      id: p.id,
      name: p.name,
      stock: p.stock,
      expiryDate: p.expiryDate ? toDateKey(p.expiryDate) : null,
    }))

  const recentMovements =
    scope === 'APOTEKER' || scope === 'OWNER'
      ? await prisma.stockMovement.findMany({
          take: 8,
          orderBy: { createdAt: 'desc' },
          include: { product: { select: { name: true } } },
        })
      : []

  const inventoryFacts = {
    totalProducts: liveProducts.length,
    outOfStock,
    lowStock,
    expiring,
    allProductsShort: liveProducts.map((p) => ({
      id: p.id,
      name: p.name,
      stock: p.stock,
      price: Math.round(Number(p.price)),
    })),
    recentMovements: recentMovements.map((m) => ({
      product: m.product.name,
      type: m.movementType,
      qty: m.quantity,
      note: m.referenceNote,
    })),
  }

  // APOTEKER snapshot (no financial/patient PII)
  if (scope === 'APOTEKER') {
    return {
      scope,
      userName,
      generatedAt: now.toISOString(),
      summaryMetrics: [
        { label: 'Stok Habis', value: `${outOfStock.length}`, subtext: 'perlu restock segera' },
        { label: 'Stok Menipis', value: `${lowStock.length}`, subtext: '≤ 5 unit' },
        { label: 'Hampir Expired', value: `${expiring.length}`, subtext: '≤ 90 hari' },
      ],
      facts: {
        inventory: inventoryFacts,
      },
    }
  }

  // Bookings & Queues for OWNER & KASIR (use masked/first names — NO NIK, phone, or diagnosis!)
  const [todayBookings, tomorrowActive, upcomingTotal, todayQueues] = await Promise.all([
    prisma.booking.findMany({
      where: { bookingDate: todayUtc },
      include: {
        patient: { select: { name: true } },
        service: { select: { name: true } },
        doctor: { select: { name: true } },
        therapist: { select: { name: true } },
      },
      orderBy: { startTime: 'asc' },
    }),
    prisma.booking.count({
      where: {
        bookingDate: { gte: tomorrowUtc, lt: new Date(tomorrowUtc.getTime() + 86400000) },
        status: { in: ['BOOKED', 'CONFIRMED'] },
      },
    }),
    prisma.booking.count({
      where: {
        bookingDate: { gte: todayUtc },
        status: { in: ['BOOKED', 'CONFIRMED'] },
      },
    }),
    prisma.queue.findMany({
      where: { queueDate: { gte: todayStart, lt: dayAfterStart } },
      select: { status: true },
    }),
  ])

  const maskFirstName = (fullName?: string | null) => {
    const clean = (fullName || 'Tamu').trim()
    return clean.split(/\s+/)[0] || 'Tamu'
  }

  const bookingsFacts = {
    todayActive: todayBookings.filter((b) => ['BOOKED', 'CONFIRMED', 'CHECKED_IN'].includes(b.status))
      .length,
    todayCheckedIn: todayBookings.filter((b) => b.status === 'CHECKED_IN').length,
    tomorrowActive,
    upcomingTotal,
    todayList: todayBookings.slice(0, 12).map((b) => ({
      time: `${b.startTime}-${b.endTime}`,
      label: maskFirstName(b.patient?.name || b.guestName),
      service: b.service?.name || 'Konsultasi',
      staff: [b.doctor?.name, b.therapist?.name].filter(Boolean).join(' & ') || '-',
      status: b.status,
    })),
  }

  const queuesFacts = {
    todayWaiting: todayQueues.filter((q) => q.status === 'WAITING').length,
    todayInRoom: todayQueues.filter((q) => q.status === 'IN_ROOM').length,
    todayDone: todayQueues.filter((q) => q.status === 'DONE').length,
  }

  const serviceInfos = services.map(getEffectiveServiceInfo)

  // KASIR snapshot (NO profit / payroll data)
  if (scope === 'KASIR') {
    const [todayPaidCount, todayPendingCount] = await Promise.all([
      prisma.transaction.count({ where: { status: 'PAID', createdAt: { gte: todayStart } } }),
      prisma.transaction.count({ where: { status: 'PENDING', createdAt: { gte: todayStart } } }),
    ])

    return {
      scope,
      userName,
      generatedAt: now.toISOString(),
      summaryMetrics: [
        { label: 'Booking Hari Ini', value: `${bookingsFacts.todayActive}`, subtext: `${bookingsFacts.todayCheckedIn} check-in` },
        { label: 'Tagihan Pending', value: `${todayPendingCount}`, subtext: `${todayPaidCount} lunas hari ini` },
        { label: 'Stok Habis/Menipis', value: `${outOfStock.length + lowStock.length}`, subtext: `${expiring.length} hampir exp` },
      ],
      facts: {
        clinic: clinic
          ? {
              name: clinic.name,
              address: clinic.address,
              phone: clinic.phone,
              operatingHours: sortOperatingHours(clinic.operatingHours).map((h) => ({
                dayOfWeek: h.dayOfWeek,
                openTime: h.openTime,
                closeTime: h.closeTime,
                isOpen: h.isOpen,
              })),
            }
          : undefined,
        services: serviceInfos,
        bookings: bookingsFacts,
        queues: queuesFacts,
        inventory: inventoryFacts,
      },
    }
  }

  // OWNER snapshot (uses locked snapshot doctorFee & therapistFee!)
  const [paidTxs, todayPendingCount] = await Promise.all([
    prisma.transaction.findMany({
      where: { status: 'PAID' },
      select: {
        totalAmount: true,
        paymentMethod: true,
        createdAt: true,
        items: {
          select: {
            itemType: true,
            itemName: true,
            quantity: true,
            doctorFee: true,
            therapistFee: true,
            service: { select: { name: true } },
          },
        },
      },
    }),
    prisma.transaction.count({ where: { status: 'PENDING', createdAt: { gte: todayStart } } }),
  ])

  let todayRevenue = 0
  let todayPaidCount = 0
  let monthRevenue = 0
  let monthExpense = 0
  let totalRevenue = 0
  let totalExpense = 0
  const serviceCounts: Record<string, number> = {}
  const paymentCounts: Record<string, number> = {}

  for (const tx of paidTxs) {
    const amt = Number(tx.totalAmount || 0)
    const txFee = tx.items.reduce(
      (s, i) => s + Number(i.doctorFee || 0) + Number(i.therapistFee || 0),
      0
    )
    const txDate = new Date(tx.createdAt)
    totalRevenue += amt
    totalExpense += txFee

    if (txDate >= monthStart) {
      monthRevenue += amt
      monthExpense += txFee
    }
    if (txDate >= todayStart) {
      todayRevenue += amt
      todayPaidCount += 1
    }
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
  let topServiceCount = 0
  for (const [k, v] of Object.entries(serviceCounts)) {
    if (v > topServiceCount) {
      topServiceCount = v
      topService = k
    }
  }

  let topPayment = 'Belum Ada'
  let topPaymentCount = 0
  for (const [k, v] of Object.entries(paymentCounts)) {
    if (v > topPaymentCount) {
      topPaymentCount = v
      topPayment = k
    }
  }

  const financialFacts = {
    todayRevenue: Math.round(todayRevenue),
    todayPaidCount,
    todayPendingCount,
    monthRevenue: Math.round(monthRevenue),
    monthExpense: Math.round(monthExpense),
    monthProfit: Math.round(monthRevenue - monthExpense),
    totalRevenue: Math.round(totalRevenue),
    totalExpense: Math.round(totalExpense),
    totalProfit: Math.round(totalRevenue - totalExpense),
    topService,
    topServiceCount,
    topPayment,
  }

  return {
    scope: 'OWNER',
    userName,
    generatedAt: now.toISOString(),
    summaryMetrics: [
      { label: 'Omzet Bulan Ini', value: formatCurrency(financialFacts.monthRevenue), subtext: `Profit ${formatCurrency(financialFacts.monthProfit)}` },
      { label: 'Booking Hari Ini', value: `${bookingsFacts.todayActive}`, subtext: `${tomorrowActive} besok` },
      { label: 'Peringatan Stok', value: `${outOfStock.length + lowStock.length}`, subtext: `${expiring.length} hampir exp` },
    ],
    facts: {
      clinic: clinic
        ? {
            name: clinic.name,
            address: clinic.address,
            phone: clinic.phone,
            operatingHours: sortOperatingHours(clinic.operatingHours).map((h) => ({
              dayOfWeek: h.dayOfWeek,
              openTime: h.openTime,
              closeTime: h.closeTime,
              isOpen: h.isOpen,
            })),
          }
        : undefined,
      services: serviceInfos,
      financial: financialFacts,
      bookings: bookingsFacts,
      queues: queuesFacts,
      inventory: inventoryFacts,
    },
  }
}

export function formatContextForLLM(snapshot: CopilotSnapshot): string {
  const sections: string[] = ['DATA FAKTA LIVE (SUMBER RESMI, JANGAN MENGARANG DI LUAR DATA INI):']
  let idx = 0

  if (snapshot.facts.clinic) {
    const c = snapshot.facts.clinic
    const hours =
      c.operatingHours.length > 0
        ? c.operatingHours
            .map((h) => `${h.dayOfWeek}: ${h.isOpen ? `${h.openTime}-${h.closeTime}` : 'Tutup'}`)
            .join('; ')
        : 'Senin-Sabtu (cek halaman klinik)'
    sections.push(
      `\n${idx++}. PROFIL & JAM OPERASIONAL KLINIK\n- Nama: ${c.name}\n- Alamat: ${c.address || '-'}\n- Telepon/WA: ${c.phone || '-'}\n- Jam Buka: ${hours}`
    )
  }

  if (snapshot.facts.financial) {
    const f = snapshot.facts.financial
    sections.push(
      `\n${idx++}. KEUANGAN (DIPISAH PER PERIODE)\n- Hari Ini: Omzet ${formatCurrency(f.todayRevenue)} (${f.todayPaidCount} lunas, ${f.todayPendingCount} pending)\n- Bulan Berjalan: Omzet ${formatCurrency(f.monthRevenue)}, Pengeluaran Fee Staf ${formatCurrency(f.monthExpense)}, Profit Bersih ${formatCurrency(f.monthProfit)}\n- Total Akumulasi: Omzet ${formatCurrency(f.totalRevenue)}, Fee Staf ${formatCurrency(f.totalExpense)}, Profit Bersih ${formatCurrency(f.totalProfit)}\n- Layanan Terlaris: ${f.topService} (${f.topServiceCount} tindakan)\n- Metode Bayar Favorit: ${f.topPayment}`
    )
  }

  if (snapshot.facts.bookings) {
    const b = snapshot.facts.bookings
    const listText =
      b.todayList.length > 0
        ? b.todayList
            .map((x) => `  * ${x.time} | ${x.label} | ${x.service} | ${x.staff} | ${x.status}`)
            .join('\n')
        : '  * Belum ada jadwal booking hari ini'
    sections.push(
      `\n${idx++}. JADWAL BOOKING\n- Aktif Hari Ini: ${b.todayActive} (${b.todayCheckedIn} sudah check-in)\n- Aktif Besok: ${b.tomorrowActive}\n- Total Mendatang (BOOKED/CONFIRMED): ${b.upcomingTotal}\n- Daftar Hari Ini:\n${listText}`
    )
  }

  if (snapshot.facts.queues) {
    const q = snapshot.facts.queues
    sections.push(
      `\n${idx++}. ANTREAN HARI INI\n- Menunggu: ${q.todayWaiting}, Di Ruang: ${q.todayInRoom}, Selesai: ${q.todayDone}`
    )
  }

  if (snapshot.facts.services && snapshot.facts.services.length > 0) {
    const svcList = snapshot.facts.services
      .map((s) => {
        const promoText = s.promoLabel ? ` (${s.promoLabel}, normal ${formatCurrency(s.basePrice)})` : ''
        return `  * ${s.name}: ${formatCurrency(s.finalPrice)}${promoText}`
      })
      .join('\n')
    sections.push(`\n${idx++}. KATALOG LAYANAN & PROMO AKTIF\n${svcList}`)
  }

  if (snapshot.facts.inventory) {
    const inv = snapshot.facts.inventory
    const oos = inv.outOfStock.slice(0, 8).map((p) => p.name).join(', ') || 'Tidak ada'
    const low = inv.lowStock.slice(0, 8).map((p) => `${p.name} (${p.stock})`).join(', ') || 'Tidak ada'
    const exp =
      inv.expiring
        .slice(0, 8)
        .map((p) => `${p.name} (exp: ${p.expiryDate || '-'})`)
        .join(', ') || 'Tidak ada'
    const recent =
      inv.recentMovements
        .slice(0, 5)
        .map((m) => `  * ${m.type}: ${m.product} (${m.qty} unit)`)
        .join('\n') || '  * Belum ada mutasi terbaru'
    sections.push(
      `\n${idx++}. INVENTORI & STOK (${inv.totalProducts} PRODUK)\n- Habis (${inv.outOfStock.length}): ${oos}\n- Menipis ≤5 (${inv.lowStock.length}): ${low}\n- Hampir Expired ≤90 hari (${inv.expiring.length}): ${exp}\n- Mutasi Terbaru:\n${recent}`
    )
  }

  return sections.join('\n')
}

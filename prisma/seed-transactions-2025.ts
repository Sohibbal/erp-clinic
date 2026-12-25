import {
  PrismaClient,
  type PaymentMethod,
  type TransactionStatus,
  type TransactionType,
  type Gender,
} from '../src/generated/prisma/client'
import { calculateCombinedDiscount } from '../src/lib/discount'

const prisma = new PrismaClient()

const TARGET_YEAR = 2025
const CLEAR_ONLY = process.argv.includes('--clear-only')
const DRY_RUN = process.argv.includes('--dry-run')

// Deterministic PRNG (Mulberry32) so repeated runs generate consistent data
function createRng(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min
}

function pick<T>(rng: () => number, items: T[]): T {
  return items[Math.floor(rng() * items.length)]
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function pad3(n: number): string {
  return String(n).padStart(3, '0')
}

function pad4(n: number): string {
  return String(n).padStart(4, '0')
}

function calculateFee(
  feeType: string | null | undefined,
  feeValue: number | null | undefined,
  unitPrice: number,
  quantity: number
): number {
  if (!feeType || !feeValue) return 0
  if (feeType === 'PERCENTAGE') {
    return Math.round(unitPrice * (Number(feeValue) / 100) * quantity)
  }
  return Math.round(Number(feeValue) * quantity)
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

function pickPaymentMethod(rng: () => number): PaymentMethod {
  const r = rng()
  if (r < 0.45) return 'QRIS'
  if (r < 0.75) return 'TRANSFER'
  return 'CASH'
}

function pickStatus(rng: () => number): TransactionStatus {
  const r = rng()
  if (r < 0.92) return 'PAID'
  if (r < 0.97) return 'CANCELLED'
  return 'REFUNDED'
}

// Operating days in 2025 (Mon–Sat; clinic is closed on Sundays)
function getOperatingDaysInMonth(year: number, monthIndex: number): Date[] {
  const days: Date[] = []
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(year, monthIndex, day, 9, 0, 0, 0)
    if (d.getDay() !== 0) {
      days.push(d)
    }
  }
  return days
}

// Build a timestamp inside clinic operating hours in WIB (+07:00)
function buildOperatingTimestamp(day: Date, rng: () => number): Date {
  const isSaturday = day.getDay() === 6
  const hour = isSaturday ? randomInt(rng, 10, 14) : randomInt(rng, 9, 17)
  const minute = randomInt(rng, 0, 59)
  const second = randomInt(rng, 0, 59)
  const y = day.getFullYear()
  const m = pad2(day.getMonth() + 1)
  const d = pad2(day.getDate())
  return new Date(`${y}-${m}-${d}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+07:00`)
}

function formatDateKeyWib(date: Date): string {
  // Date was constructed in +07:00; shift by +7h to format WIB calendar date deterministically
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000)
  return `${wib.getUTCFullYear()}${pad2(wib.getUTCMonth() + 1)}${pad2(wib.getUTCDate())}`
}

const SAMPLE_PATIENTS: { name: string; gender: Gender; phone: string; address: string }[] = [
  { name: 'Ayu Lestari', gender: 'FEMALE', phone: '081234560001', address: 'Kota Lama, Kunto Darussalam' },
  { name: 'Nadia Putri Rahma', gender: 'FEMALE', phone: '081234560002', address: 'Pasir Pengaraian, Rokan Hulu' },
  { name: 'Siska Wulandari', gender: 'FEMALE', phone: '081234560003', address: 'Ujung Batu, Rokan Hulu' },
  { name: 'Dewi Sartika', gender: 'FEMALE', phone: '081234560004', address: 'Kota Lama, Kunto Darussalam' },
  { name: 'Intan Permatasari', gender: 'FEMALE', phone: '081234560005', address: 'Rambah Hilir, Rokan Hulu' },
  { name: 'Fitri Handayani', gender: 'FEMALE', phone: '081234560006', address: 'Kota Baru, Kunto Darussalam' },
  { name: 'Maya Safitri', gender: 'FEMALE', phone: '081234560007', address: 'Tandun, Rokan Hulu' },
  { name: 'Larasati Ningrum', gender: 'FEMALE', phone: '081234560008', address: 'Kabun, Rokan Hulu' },
  { name: 'Rani Oktaviani', gender: 'FEMALE', phone: '081234560009', address: 'Sei Rumbai, Kunto Darussalam' },
  { name: 'Putri Amelia', gender: 'FEMALE', phone: '081234560010', address: 'Kota Lama, Kunto Darussalam' },
  { name: 'Bella Kartika', gender: 'FEMALE', phone: '081234560011', address: 'Rambah, Rokan Hulu' },
  { name: 'Citra Maharani', gender: 'FEMALE', phone: '081234560012', address: 'Ujung Batu, Rokan Hulu' },
  { name: 'Gita Puspita', gender: 'FEMALE', phone: '081234560013', address: 'Pagaran Tapah, Rokan Hulu' },
  { name: 'Hana Maulida', gender: 'FEMALE', phone: '081234560014', address: 'Kota Lama, Kunto Darussalam' },
  { name: 'Karin Salsabila', gender: 'FEMALE', phone: '081234560015', address: 'Pasir Pengaraian, Rokan Hulu' },
  { name: 'Mega Kurniawati', gender: 'FEMALE', phone: '081234560016', address: 'Kepenuhan, Rokan Hulu' },
  { name: 'Dinda Azzahra', gender: 'FEMALE', phone: '081234560017', address: 'Sei Rumbai, Kunto Darussalam' },
  { name: 'Rizky Pratama', gender: 'MALE', phone: '081234560018', address: 'Kota Lama, Kunto Darussalam' },
  { name: 'Budi Santoso', gender: 'MALE', phone: '081234560019', address: 'Ujung Batu, Rokan Hulu' },
  { name: 'Fajar Nugroho', gender: 'MALE', phone: '081234560020', address: 'Pasir Pengaraian, Rokan Hulu' },
  { name: 'Ratna Sari', gender: 'FEMALE', phone: '081234560021', address: 'Tandun, Rokan Hulu' },
  { name: 'Wulan Dari', gender: 'FEMALE', phone: '081234560022', address: 'Kota Baru, Kunto Darussalam' },
  { name: 'Shinta Dewi', gender: 'FEMALE', phone: '081234560023', address: 'Rambah Samo, Rokan Hulu' },
  { name: 'Yulia Anggraini', gender: 'FEMALE', phone: '081234560024', address: 'Kota Lama, Kunto Darussalam' },
]

// Monthly transaction volume targets for 2025 (realistic slight seasonal bump mid-year & year-end)
const MONTHLY_TX_COUNTS = [
  16, // Jan
  14, // Feb
  18, // Mar
  20, // Apr
  17, // Mei
  21, // Jun
  19, // Jul
  18, // Agt
  17, // Sep
  19, // Okt
  21, // Nov
  24, // Des
]

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des']

async function clearTransactionData() {
  console.log('🧹 Mengosongkan data terkait transaksi...')
  const result = await prisma.$transaction(async (tx) => {
    const deletedAuditLogs = await tx.auditLog.deleteMany({
      where: {
        entityType: { in: ['Transaction', 'TransactionItem', 'BillingGroup'] },
      },
    })
    const unlinkedMedicalRecords = await tx.medicalRecord.updateMany({
      where: { transactionId: { not: null } },
      data: { transactionId: null },
    })
    const deletedItems = await tx.transactionItem.deleteMany()
    const deletedTransactions = await tx.transaction.deleteMany()
    const deletedBillingGroups = await tx.billingGroup.deleteMany()
    const deletedQueues = await tx.queue.deleteMany()

    return {
      deletedAuditLogs: deletedAuditLogs.count,
      unlinkedMedicalRecords: unlinkedMedicalRecords.count,
      deletedItems: deletedItems.count,
      deletedTransactions: deletedTransactions.count,
      deletedBillingGroups: deletedBillingGroups.count,
      deletedQueues: deletedQueues.count,
    }
  })

  console.log('   - audit_logs (tx/item/group) dihapus :', result.deletedAuditLogs)
  console.log('   - medical_records di-unlink           :', result.unlinkedMedicalRecords)
  console.log('   - transaction_items dihapus           :', result.deletedItems)
  console.log('   - transactions dihapus                :', result.deletedTransactions)
  console.log('   - billing_groups dihapus              :', result.deletedBillingGroups)
  console.log('   - queues dihapus                      :', result.deletedQueues)
  return result
}

async function ensurePatients(rng: () => number) {
  const existing = await prisma.patient.findMany({
    select: { id: true, name: true, noRM: true },
    orderBy: { noRM: 'asc' },
  })
  if (existing.length > 0) {
    console.log(`👥 Menggunakan ${existing.length} pasien yang sudah ada di database.`)
    return existing
  }

  console.log(`👥 Tabel pasien kosong — menyiapkan ${SAMPLE_PATIENTS.length} pasien untuk transaksi 2025...`)
  if (DRY_RUN) {
    return SAMPLE_PATIENTS.map((p, idx) => ({
      id: `dry-patient-${idx + 1}`,
      name: p.name,
      noRM: `RM-${pad4(idx + 1)}`,
    }))
  }

  const created: { id: string; name: string; noRM: string }[] = []
  for (let i = 0; i < SAMPLE_PATIENTS.length; i++) {
    const sample = SAMPLE_PATIENTS[i]
    const regMonth = randomInt(rng, 0, 2)
    const regDay = randomInt(rng, 1, 20)
    const registeredAt = new Date(`2024-${pad2(10 + regMonth)}-${pad2(regDay)}T09:00:00+07:00`)
    const birthYear = randomInt(rng, 1982, 2004)
    const birthMonth = randomInt(rng, 1, 12)
    const birthDay = randomInt(rng, 1, 28)

    const patient = await prisma.patient.create({
      data: {
        noRM: `RM-${pad4(i + 1)}`,
        nik: `14060125${pad2(birthMonth)}${pad2(birthDay)}${pad4(i + 1)}`,
        name: sample.name,
        gender: sample.gender,
        phone: sample.phone,
        dateOfBirth: new Date(`${birthYear}-${pad2(birthMonth)}-${pad2(birthDay)}T00:00:00.000Z`),
        address: sample.address,
        status: i % 3 === 0 ? 'NEW_PATIENT' : 'RETURNING',
        registeredAt,
      },
      select: { id: true, name: true, noRM: true },
    })
    created.push(patient)
  }

  return created
}

async function main() {
  console.log(
    DRY_RUN
      ? `🔎 [DRY RUN] Simulasi seeder transaksi tahun ${TARGET_YEAR}...`
      : `🌱 Seeder transaksi tahun ${TARGET_YEAR} dimulai...`
  )

  if (!DRY_RUN) {
    await clearTransactionData()
  }

  if (CLEAR_ONLY) {
    console.log('✅ Mode --clear-only selesai. Database terkait transaksi sudah kosong.')
    return
  }

  const rng = createRng(20250101)

  const [services, products, employees, users] = await Promise.all([
    prisma.service.findMany({
      where: { isActive: true },
      include: {
        promotions: {
          where: { isActive: true },
          take: 1,
        },
        linkedProducts: true,
      },
      orderBy: { name: 'asc' },
    }),
    prisma.product.findMany({ orderBy: { name: 'asc' } }),
    prisma.employee.findMany({ where: { status: 'ACTIVE' }, orderBy: { name: 'asc' } }),
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, role: true } }),
  ])

  if (services.length === 0) {
    throw new Error('Tidak ada layanan (services) aktif di database. Tambahkan master layanan terlebih dahulu.')
  }
  if (products.length === 0) {
    throw new Error('Tidak ada produk (products) di database. Tambahkan master produk terlebih dahulu.')
  }

  const doctors = employees.filter((e) => e.role === 'DOCTOR')
  const therapists = employees.filter((e) => e.role === 'THERAPIST')
  const cashierUser = users.find((u) => u.role === 'KASIR') || users.find((u) => u.role === 'OWNER') || null

  const patients = await ensurePatients(rng)

  const invoiceSeqByDate = new Map<string, number>()
  const queueSeqByDate = new Map<string, number>()

  const monthlySummary = MONTH_NAMES.map((name) => ({
    name,
    totalTx: 0,
    paidTx: 0,
    cancelledTx: 0,
    refundedTx: 0,
    revenue: 0,
    fees: 0,
  }))

  let totalCreated = 0
  let totalClinic = 0
  let totalRetail = 0

  for (let monthIndex = 0; monthIndex < 12; monthIndex++) {
    const operatingDays = getOperatingDaysInMonth(TARGET_YEAR, monthIndex)
    const txCount = MONTHLY_TX_COUNTS[monthIndex]

    // Pick random operating days and sort chronologically within the month
    const chosenTimestamps: Date[] = []
    for (let i = 0; i < txCount; i++) {
      const day = pick(rng, operatingDays)
      chosenTimestamps.push(buildOperatingTimestamp(day, rng))
    }
    chosenTimestamps.sort((a, b) => a.getTime() - b.getTime())

    for (const txDate of chosenTimestamps) {
      const dateKey = formatDateKeyWib(txDate)
      const invSeq = (invoiceSeqByDate.get(dateKey) || 0) + 1
      invoiceSeqByDate.set(dateKey, invSeq)
      const invoiceId = `#INV-${dateKey}-${pad3(invSeq)}`

      const status = pickStatus(rng)
      const paymentMethod = status === 'CANCELLED' ? null : pickPaymentMethod(rng)
      const isClinicService = rng() < 0.75
      const transactionType: TransactionType = isClinicService ? 'CLINIC_SERVICE' : 'RETAIL'

      const items: {
        itemType: 'SERVICE' | 'PRODUCT'
        serviceId: string | null
        productId: string | null
        itemName: string
        quantity: number
        unitPrice: number
        subtotal: number
        doctorFee: number
        therapistFee: number
      }[] = []

      let patientId: string | null = null
      let queueData: {
        patientId: string
        doctorId: string | null
        therapistId: string | null
        serviceName: string
        status: 'DONE' | 'CANCELLED'
        queueNumber: number
        estimatedTime: string
        queueDate: Date
        createdAt: Date
        updatedAt: Date
      } | null = null

      if (isClinicService) {
        totalClinic++
        const patient = pick(rng, patients)
        patientId = patient.id

        const selectedService = pick(rng, services)
        const servicePrice = getEffectiveServicePrice(selectedService)
        const doctor = doctors.length > 0 ? pick(rng, doctors) : null
        const therapist = therapists.length > 0 ? pick(rng, therapists) : null

        const needsDoctor = Number(selectedService.doctorFeeValue || 0) > 0 && doctor !== null
        const assignedDoctorId = needsDoctor ? doctor.id : null
        const assignedTherapistId = therapist ? therapist.id : null

        const doctorFee = assignedDoctorId
          ? calculateFee(selectedService.doctorFeeType, Number(selectedService.doctorFeeValue), servicePrice, 1)
          : 0
        const therapistFee = assignedTherapistId
          ? calculateFee(selectedService.therapistFeeType, Number(selectedService.therapistFeeValue), servicePrice, 1)
          : 0

        items.push({
          itemType: 'SERVICE',
          serviceId: selectedService.id,
          productId: null,
          itemName: selectedService.name,
          quantity: 1,
          unitPrice: servicePrice,
          subtotal: servicePrice,
          doctorFee,
          therapistFee,
        })

        // 30% chance to add a second different service
        if (services.length > 1 && rng() < 0.3) {
          const secondService = pick(
            rng,
            services.filter((s) => s.id !== selectedService.id)
          )
          const secondPrice = getEffectiveServicePrice(secondService)
          const secondDoctorFee =
            assignedDoctorId && Number(secondService.doctorFeeValue || 0) > 0
              ? calculateFee(secondService.doctorFeeType, Number(secondService.doctorFeeValue), secondPrice, 1)
              : 0
          const secondTherapistFee = assignedTherapistId
            ? calculateFee(secondService.therapistFeeType, Number(secondService.therapistFeeValue), secondPrice, 1)
            : 0
          items.push({
            itemType: 'SERVICE',
            serviceId: secondService.id,
            productId: null,
            itemName: secondService.name,
            quantity: 1,
            unitPrice: secondPrice,
            subtotal: secondPrice,
            doctorFee: secondDoctorFee,
            therapistFee: secondTherapistFee,
          })
        }

        // 40% chance to include 1 retail add-on product
        if (rng() < 0.4) {
          const product = pick(rng, products)
          const linkedSet = new Set(selectedService.linkedProducts.map((lp) => lp.productId))
          const isLinked = linkedSet.has(product.id)
          const unitPrice = isLinked ? 0 : Math.max(0, Math.round(Number(product.price)))
          const qty = isLinked ? 1 : randomInt(rng, 1, 2)
          items.push({
            itemType: 'PRODUCT',
            serviceId: null,
            productId: product.id,
            itemName: product.name,
            quantity: qty,
            unitPrice,
            subtotal: unitPrice * qty,
            doctorFee: 0,
            therapistFee: 0,
          })
        }

        const qSeq = (queueSeqByDate.get(dateKey) || 0) + 1
        queueSeqByDate.set(dateKey, qSeq)

        const wibDateStr = `${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}`
        const wibClock = new Date(txDate.getTime() + 7 * 60 * 60 * 1000)
        const estimatedTime = `${pad2(wibClock.getUTCHours())}:${pad2(wibClock.getUTCMinutes())}`

        queueData = {
          patientId: patient.id,
          doctorId: assignedDoctorId,
          therapistId: assignedTherapistId,
          serviceName: items
            .filter((i) => i.itemType === 'SERVICE')
            .map((i) => i.itemName)
            .join(', '),
          status: status === 'CANCELLED' ? 'CANCELLED' : 'DONE',
          queueNumber: qSeq,
          estimatedTime,
          queueDate: new Date(`${wibDateStr}T00:00:00.000Z`),
          createdAt: txDate,
          updatedAt: txDate,
        }
      } else {
        totalRetail++
        // 50% of retail transactions are walk-ins (patientId: null)
        patientId = rng() < 0.5 ? null : pick(rng, patients).id

        const productCount = randomInt(rng, 1, 3)
        const shuffled = [...products].sort(() => rng() - 0.5).slice(0, productCount)
        for (const product of shuffled) {
          const qty = randomInt(rng, 1, 2)
          const unitPrice = Math.max(0, Math.round(Number(product.price)))
          items.push({
            itemType: 'PRODUCT',
            serviceId: null,
            productId: product.id,
            itemName: product.name,
            quantity: qty,
            unitPrice,
            subtotal: unitPrice * qty,
            doctorFee: 0,
            therapistFee: 0,
          })
        }
      }

      const rawSubtotal = items.reduce((sum, i) => sum + i.subtotal, 0)

      // Occasional voucher/nominal discounts (25% of transactions)
      let discountPercent = 0
      let discountNominal = 0
      const discRoll = rng()
      if (discRoll < 0.12 && rawSubtotal >= 100000) {
        discountPercent = pick(rng, [5, 10, 15])
      } else if (discRoll < 0.25 && rawSubtotal >= 100000) {
        discountNominal = pick(rng, [10000, 15000, 20000, 25000, 50000])
      }

      const discount = calculateCombinedDiscount({
        subtotal: rawSubtotal,
        discountPercent,
        discountNominal,
      })

      // Keep paidAt strictly in 2025 (15–45 minutes after createdAt, clamped to 2025-12-31T23:59:59+07:00)
      const endOf2025 = new Date('2025-12-31T23:59:59+07:00').getTime()
      const paidAtDate =
        status === 'PAID' || status === 'REFUNDED'
          ? new Date(Math.min(txDate.getTime() + randomInt(rng, 15, 45) * 60 * 1000, endOf2025))
          : null

      const note =
        status === 'CANCELLED'
          ? 'Dibatalkan oleh pasien (seed 2025)'
          : status === 'REFUNDED'
          ? 'Refund transaksi (seed 2025)'
          : null

      if (!DRY_RUN) {
        await prisma.$transaction(async (tx) => {
          const createdQueue = queueData
            ? await tx.queue.create({ data: queueData, select: { id: true } })
            : null

          await tx.transaction.create({
            data: {
              invoiceId,
              patientId,
              cashierId: cashierUser?.id || null,
              queueId: createdQueue?.id || null,
              transactionType,
              subtotal: discount.subtotal,
              discountNominal: discount.discountNominal,
              discountPercent: discount.discountPercent,
              discountPercentAmount: discount.discountPercentAmount,
              discountAmount: discount.discountAmount,
              totalAmount: discount.totalAmount,
              paymentMethod,
              status,
              notes: note,
              paidAt: paidAtDate,
              createdAt: txDate,
              updatedAt: paidAtDate || txDate,
              items: {
                create: items,
              },
            },
          })
        })
      }

      totalCreated++
      const bucket = monthlySummary[monthIndex]
      bucket.totalTx++
      if (status === 'PAID') {
        bucket.paidTx++
        bucket.revenue += discount.totalAmount
        bucket.fees += items.reduce((s, i) => s + i.doctorFee + i.therapistFee, 0)
      } else if (status === 'CANCELLED') {
        bucket.cancelledTx++
      } else if (status === 'REFUNDED') {
        bucket.refundedTx++
      }
    }
  }

  console.log('')
  console.log(`📊 Ringkasan Transaksi ${TARGET_YEAR}${DRY_RUN ? ' (DRY RUN)' : ''}:`)
  console.log('--------------------------------------------------------------------------')
  console.log('Bulan | Total | Paid | Batal | Refund |   Pemasukan (PAID) |   Fee (Dok+Ter)')
  console.log('--------------------------------------------------------------------------')
  let grandTotal = 0
  let grandPaid = 0
  let grandCancelled = 0
  let grandRefunded = 0
  let grandRevenue = 0
  let grandFees = 0
  for (const row of monthlySummary) {
    grandTotal += row.totalTx
    grandPaid += row.paidTx
    grandCancelled += row.cancelledTx
    grandRefunded += row.refundedTx
    grandRevenue += row.revenue
    grandFees += row.fees
    console.log(
      `${row.name.padEnd(5)} | ${String(row.totalTx).padStart(5)} | ${String(row.paidTx).padStart(4)} | ${String(row.cancelledTx).padStart(5)} | ${String(row.refundedTx).padStart(6)} | ${('Rp' + row.revenue.toLocaleString('id-ID')).padStart(18)} | ${('Rp' + row.fees.toLocaleString('id-ID')).padStart(17)}`
    )
  }
  console.log('--------------------------------------------------------------------------')
  console.log(
    `TOTAL | ${String(grandTotal).padStart(5)} | ${String(grandPaid).padStart(4)} | ${String(grandCancelled).padStart(5)} | ${String(grandRefunded).padStart(6)} | ${('Rp' + grandRevenue.toLocaleString('id-ID')).padStart(18)} | ${('Rp' + grandFees.toLocaleString('id-ID')).padStart(17)}`
  )
  console.log('')
  console.log(`Jenis: ${totalClinic} CLINIC_SERVICE, ${totalRetail} RETAIL (total ${totalCreated} transaksi).`)
  console.log('Catatan: stok produk live (products.stock) tidak diubah oleh seeder historis ini.')
  console.log(DRY_RUN ? '✅ Dry run selesai (tidak ada data yang ditulis).' : '✅ Seeder transaksi tahun 2025 selesai!')
}

main()
  .catch((e) => {
    console.error('❌ Gagal:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

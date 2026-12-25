import { toDateKey } from '@/lib/booking-utils'
import type { CopilotScope, CopilotSnapshot, PendingActionDraft, QuickPrompt } from '@/lib/copilot/types'

function resolveRelativeDate(text: string): string {
  const lower = text.toLowerCase()
  const base = new Date()
  if (/\blusa\b/.test(lower)) {
    base.setDate(base.getDate() + 2)
    return toDateKey(base)
  }
  if (/\bbesok\b/.test(lower)) {
    base.setDate(base.getDate() + 1)
    return toDateKey(base)
  }
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text)
  if (iso) return iso[1]
  return toDateKey(base)
}

function resolveTime(text: string): string {
  const match = /\bjam\s*(\d{1,2})(?:[:.](\d{2}))?\b/i.exec(text)
  if (!match) return '10:00'
  const h = Math.min(23, Math.max(0, Number(match[1])))
  const m = match[2] ? Math.min(59, Math.max(0, Number(match[2]))) : 0
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * Deterministic client-side action parser (zero LLM round-trip).
 * Skips pure questions/simulations so only direct command intents create confirmation cards.
 */
export function parseChatActionIntent(
  text: string,
  scope: CopilotScope,
  snapshot: CopilotSnapshot | null
): PendingActionDraft | null {
  const clean = text.trim()
  const lower = clean.toLowerCase()

  // Ignore clear question sentences or booking status lookup queries
  if (
    /\?$/.test(clean) ||
    /^(apa|berapa|siapa|kapan|dimana|di mana|gimana|bagaimana|kenapa|cek|lihat|tampilkan|daftar)\b/.test(lower) ||
    /\b(cek status|status booking|status reservasi|kode booking)\b/i.test(lower) ||
    /\bBK[-\s]?\d{4}[-\s]?[A-Z0-9]{4}\b/i.test(clean)
  ) {
    return null
  }

  // 1. RESTOCK command (APOTEKER / OWNER)
  if (
    (scope === 'APOTEKER' || scope === 'OWNER') &&
    /^(restock|tambah stok)\b/.test(lower)
  ) {
    const qtyMatch = /(\d+)\s*(?:pcs|unit|buah|botol|box)?\s*$/i.exec(clean)
    const qty = qtyMatch ? Math.max(1, Number(qtyMatch[1])) : 0
    if (qty <= 0) return null

    const productPhrase = clean
      .replace(/^(restock|tambah stok)\s+/i, '')
      .replace(/\s*\d+\s*(?:pcs|unit|buah|botol|box)?\s*$/i, '')
      .trim()

    if (!productPhrase) return null

    const products = snapshot?.facts.inventory?.allProductsShort || []
    const matched = products.find((p) =>
      p.name.toLowerCase().includes(productPhrase.toLowerCase())
    )

    if (!matched) return null

    return {
      id: `act-${Date.now()}`,
      actionType: 'RESTOCK_PRODUCT',
      label: 'Konfirmasi Restock Produk',
      summary: `Tambah stok **${matched.name}** sebanyak **+${qty} unit** (stok saat ini: ${matched.stock}).`,
      payload: {
        productId: matched.id,
        productName: matched.name,
        quantity: qty,
      },
    }
  }

  // 2. BOOKING command (PUBLIC)
  if (scope === 'PUBLIC' && /(mau\s+)?(booking|reservasi|pesan jadwal)\b/.test(lower)) {
    const dateStr = resolveRelativeDate(clean)
    const startTime = resolveTime(clean)
    const compactText = clean.replace(/[\s-]/g, '')
    const phoneMatch = /(\+?628\d{7,12}|08\d{7,12})/.exec(compactText)
    const nameMatch = /\b(?:nama|a\.?n\.?|atas nama)\s+([a-zA-Z\s]{2,30}?)(?=\s+(?:wa|hp|no|jam|besok|lusa|hari|08|\+62|628|$))/i.exec(clean)
    const guestName = nameMatch ? nameMatch[1].trim() : ''
    const guestPhone = phoneMatch ? phoneMatch[1] : ''

    if (!guestName) return null

    const services = snapshot?.facts.services || []
    const matchedService = services.find((s) =>
      lower.includes(s.name.toLowerCase())
    ) || services.find((s) => /facial/.test(lower) && /facial/.test(s.name.toLowerCase()))

    return {
      id: `act-${Date.now()}`,
      actionType: 'PUBLIC_BOOKING_REQUEST',
      label: 'Konfirmasi Permintaan Booking',
      summary: `Nama: **${guestName}**${guestPhone ? ` • WA: **${guestPhone}**` : ''}\nTanggal: **${dateStr}** jam **${startTime}**\nLayanan: **${matchedService?.name || 'Konsultasi Umum'}**`,
      payload: {
        guestName,
        guestPhone,
        serviceId: matchedService?.id || '',
        serviceName: matchedService?.name || 'Konsultasi Umum',
        bookingDate: dateStr,
        startTime,
      },
    }
  }

  // 3. BOOKING command (KASIR / OWNER)
  if (
    (scope === 'KASIR' || scope === 'OWNER') &&
    /^(booking|jadwalkan|buat booking|reservasi)\b/.test(lower)
  ) {
    const dateStr = resolveRelativeDate(clean)
    const startTime = resolveTime(clean)
    const services = snapshot?.facts.services || []
    const matchedService = services.find((s) =>
      lower.includes(s.name.toLowerCase())
    ) || services.find((s) => /facial/.test(lower) && /facial/.test(s.name.toLowerCase()))

    // Extract guest name heuristically
    let guestName = clean
      .replace(/^(booking|jadwalkan|buat booking|reservasi)\s+/i, '')
      .replace(/\b(besok|lusa|hari ini|jam\s*\d{1,2}(?:[:.]\d{2})?|\d{4}-\d{2}-\d{2})\b/gi, '')
      .replace(/\b(sama|dengan|dokter|dr\.?\s*popi(?:\s*novia)?)\b/gi, '')
    if (matchedService) {
      guestName = guestName.replace(new RegExp(matchedService.name, 'i'), '')
    }
    guestName = guestName.replace(/\bfacial\b/gi, '').replace(/\s+/g, ' ').trim()
    if (!guestName || guestName.length < 2) return null

    return {
      id: `act-${Date.now()}`,
      actionType: 'CREATE_BOOKING',
      label: 'Konfirmasi Tambah Booking',
      summary: `Tamu: **${guestName}**\nTanggal: **${dateStr}** jam **${startTime}**\nLayanan: **${matchedService?.name || 'Konsultasi Umum'}**`,
      payload: {
        guestName,
        serviceId: matchedService?.id || '',
        serviceName: matchedService?.name || 'Konsultasi Umum',
        bookingDate: dateStr,
        startTime,
      },
    }
  }

  return null
}

export function buildDynamicQuickPrompts(snapshot: CopilotSnapshot | null): QuickPrompt[] {
  if (!snapshot) return []

  if (snapshot.scope === 'PUBLIC') {
    const prompts: QuickPrompt[] = [
      { id: 'pub-services', label: 'Daftar Harga Treatment', prompt: 'Apa saja daftar layanan dan harganya?' },
      { id: 'pub-hours', label: 'Jam Buka & Alamat', prompt: 'Jam operasional dan alamat klinik di mana?' },
    ]
    const hasPromo = snapshot.facts.services?.some((s) => s.promoLabel)
    if (hasPromo) {
      prompts.unshift({ id: 'pub-promo', label: 'Promo Aktif', prompt: 'Ada promo layanan apa saja saat ini?' })
    }
    prompts.push({
      id: 'pub-book',
      label: 'Cara Booking',
      prompt: 'Bagaimana cara booking jadwal treatment?',
    })
    prompts.push({
      id: 'pub-status',
      label: 'Cek Status Booking',
      prompt: 'Bagaimana cara cek status booking saya?',
    })
    return prompts
  }

  if (snapshot.scope === 'APOTEKER') {
    const prompts: QuickPrompt[] = []
    const inv = snapshot.facts.inventory
    prompts.push({
      id: 'apo-oos',
      label: inv && inv.outOfStock.length > 0 ? `${inv.outOfStock.length} Stok Habis` : 'Cek Stok Habis',
      prompt: 'Tampilkan produk yang stoknya habis.',
    })
    prompts.push({
      id: 'apo-low',
      label: inv && inv.lowStock.length > 0 ? `${inv.lowStock.length} Stok Menipis` : 'Cek Stok Menipis',
      prompt: 'Tampilkan daftar produk yang stoknya menipis.',
    })
    prompts.push({
      id: 'apo-exp',
      label: inv && inv.expiring.length > 0 ? `${inv.expiring.length} Hampir Expired` : 'Cek Hampir Expired',
      prompt: 'Produk mana yang hampir kedaluwarsa dalam 90 hari?',
    })
    prompts.push(
      { id: 'apo-summary', label: 'Ringkasan Total Stok', prompt: 'Berikan ringkasan total stok semua produk saat ini.' },
      { id: 'apo-mov', label: 'Mutasi Stok Terbaru', prompt: 'Tampilkan riwayat mutasi stok terbaru.' },
      { id: 'apo-priority', label: 'Prioritas Restock', prompt: 'Produk mana yang paling prioritas untuk segera direstock?' },
      { id: 'apo-howto', label: 'Cara Cepat Restock', prompt: 'Bagaimana cara cepat mencatat restock produk lewat chat?' },
      { id: 'apo-hours', label: 'Jam Operasional Klinik', prompt: 'Jam operasional klinik hari ini?' },
    )
    return prompts
  }

  if (snapshot.scope === 'KASIR') {
    const inv = snapshot.facts.inventory
    const alertCount = inv ? inv.outOfStock.length + inv.lowStock.length : 0
    const prompts: QuickPrompt[] = [
      { id: 'kas-book', label: 'Booking Hari Ini', prompt: 'Siapa saja jadwal booking hari ini?' },
      { id: 'kas-queue', label: 'Status Antrean Hari Ini', prompt: 'Bagaimana status antrean pasien hari ini?' },
      { id: 'kas-price', label: 'Harga & Promo Layanan', prompt: 'Tampilkan daftar harga dan promo layanan aktif.' },
      { id: 'kas-promo', label: 'Promo Aktif Sekarang', prompt: 'Layanan apa saja yang sedang ada promo diskon?' },
      {
        id: 'kas-stock',
        label: alertCount > 0 ? `${alertCount} Produk Perlu Cek` : 'Cek Ketersediaan Stok',
        prompt: 'Produk apa saja yang habis atau menipis?',
      },
      { id: 'kas-exp', label: 'Produk Hampir Expired', prompt: 'Produk mana yang mendekati kedaluwarsa?' },
      { id: 'kas-hours', label: 'Jam Operasional & Alamat', prompt: 'Jam operasional dan alamat klinik hari ini?' },
      { id: 'kas-howto', label: 'Cara Cepat Buat Booking', prompt: 'Bagaimana format cepat membuat booking lewat chat?' },
    ]
    return prompts
  }

  // OWNER
  const inv = snapshot.facts.inventory
  const stockAlerts = inv ? inv.outOfStock.length + inv.lowStock.length + inv.expiring.length : 0
  const prompts: QuickPrompt[] = [
    { id: 'own-month', label: 'Omzet & Profit Bulan Ini', prompt: 'Bagaimana ringkasan omzet, fee staf, dan profit bulan ini?' },
    { id: 'own-today', label: 'Omzet Hari Ini', prompt: 'Berapa omzet dan transaksi hari ini?' },
    { id: 'own-total', label: 'Total Akumulasi Keuangan', prompt: 'Berapa total akumulasi omzet, fee staf, dan profit keseluruhan?' },
    { id: 'own-top', label: 'Layanan Terlaris', prompt: 'Apa layanan terlaris dan metode pembayaran favorit?' },
    { id: 'own-book', label: 'Jadwal Booking Hari Ini', prompt: 'Tampilkan jadwal booking hari ini.' },
    { id: 'own-queue', label: 'Status Antrean Hari Ini', prompt: 'Bagaimana status antrean pasien hari ini?' },
    {
      id: 'own-stock',
      label: stockAlerts > 0 ? `${stockAlerts} Peringatan Stok & Exp` : 'Ringkasan Stok Produk',
      prompt: 'Tampilkan peringatan stok habis, menipis, dan hampir expired.',
    },
    { id: 'own-catalog', label: 'Daftar Harga & Promo', prompt: 'Tampilkan daftar harga dan promo layanan aktif.' },
    { id: 'own-hours', label: 'Jam Operasional Klinik', prompt: 'Jam operasional dan alamat klinik?' },
  ]
  return prompts
}

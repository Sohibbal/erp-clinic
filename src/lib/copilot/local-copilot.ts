import { formatCurrency } from '@/lib/utils'
import type { CopilotSnapshot } from '@/lib/copilot/types'

export function generateLocalReply(message: string, snapshot: CopilotSnapshot): string {
  const q = message.toLowerCase().trim()
  const { clinic, services, financial, bookings, queues, inventory } = snapshot.facts

  // 1. Greeting
  if (/^(halo|hai|hi|hello|pagi|siang|sore|malam|assalamualaikum)\b/.test(q) && q.length < 30) {
    if (snapshot.scope === 'PUBLIC') {
      return `Halo! Selamat datang di **${clinic?.name || 'Sunrise Healthy Skin & Anti Aging'}**. Saya bisa bantu info **harga & promo treatment**, **jam operasional**, **alamat klinik**, atau membuat **permintaan booking**.`
    }
    return `Halo **${snapshot.userName}**! Saya siap bantu cek data live klinik sesuai akses **${snapshot.scope}**. Silakan tanya soal jadwal, layanan, stok, atau pilih menu Tanya Cepat.`
  }

  // 2. Operating hours & location (PUBLIC / KASIR / OWNER)
  if (/(jam buka|operasional|buka jam|tutup|alamat|lokasi|dimana|kontak|wa|whatsapp|telepon|telp)/.test(q) && clinic) {
    const hoursLines = clinic.operatingHours
      .map((h) => `- **${h.dayOfWeek}**: ${h.isOpen ? `${h.openTime} – ${h.closeTime}` : 'Tutup'}`)
      .join('\n')
    return `Info **${clinic.name}**:\n- **Alamat**: ${clinic.address || '-'}\n- **Telepon/WA**: ${clinic.phone || '-'}\n${hoursLines ? `\n**Jam Operasional:**\n${hoursLines}` : ''}`
  }

  // 3. Medical diagnosis safeguard for PUBLIC
  if (snapshot.scope === 'PUBLIC' && /(jerawat parah|infeksi|ruam|alergi|bengkak|diagnosa|diagnosis|obat resep|hamil|menyusui|gatal parah)/.test(q)) {
    return `Untuk keluhan kulit spesifik atau kondisi medis, saya **tidak bisa memberikan diagnosis atau resep**. Sebaiknya konsultasikan langsung dengan **dr. Popi Novia** di klinik agar kulit Anda diperiksa secara aman.`
  }

  // 4. Financial / Revenue / Profit / Fee (OWNER only)
  if (financial && /(omzet|pendapatan|revenue|profit|laba|untung|fee|pengeluaran|gaji|komisi|terlaris|top)/.test(q)) {
    if (/(hari ini|today)/.test(q)) {
      return `**Ringkasan Hari Ini:**\n- Omzet lunas: **${formatCurrency(financial.todayRevenue)}** (${financial.todayPaidCount} transaksi)\n- Tagihan tertunda: **${financial.todayPendingCount}** transaksi.`
    }
    if (/(total|semua|keseluruhan|akumulasi)/.test(q)) {
      return `**Total Akumulasi (Semua Waktu):**\n- Total Omzet: **${formatCurrency(financial.totalRevenue)}**\n- Total Fee Dokter & Terapis: **${formatCurrency(financial.totalExpense)}**\n- Profit Bersih: **${formatCurrency(financial.totalProfit)}**\n- Layanan Terlaris: **${financial.topService}** (${financial.topServiceCount}x).`
    }
    return `**Ringkasan Bulan Berjalan:**\n- Omzet: **${formatCurrency(financial.monthRevenue)}**\n- Pengeluaran Fee Staf: **${formatCurrency(financial.monthExpense)}**\n- Profit Bersih: **${formatCurrency(financial.monthProfit)}**\n- Layanan Terlaris: **${financial.topService}** (${financial.topServiceCount}x) • Metode Favorit: **${financial.topPayment}**.`
  }

  // 5. Bookings & Schedules (OWNER / KASIR)
  if (bookings && /(booking|jadwal|reservasi|janji|antrean|antrian)/.test(q)) {
    const listText =
      bookings.todayList.length > 0
        ? bookings.todayList
            .slice(0, 6)
            .map((b) => `- \`${b.time}\` **${b.label}** — ${b.service} (${b.staff}) [${b.status}]`)
            .join('\n')
        : '- Belum ada jadwal booking hari ini.'
    const queueLine = queues
      ? `\nAntrean hari ini: **${queues.todayWaiting}** menunggu, **${queues.todayInRoom}** di ruang, **${queues.todayDone}** selesai.`
      : ''
    return `**Ringkasan Jadwal Booking:**\n- Aktif hari ini: **${bookings.todayActive}** (${bookings.todayCheckedIn} check-in)\n- Aktif besok: **${bookings.tomorrowActive}** • Total mendatang: **${bookings.upcomingTotal}**\n\n**Daftar Hari Ini:**\n${listText}${queueLine}`
  }

  // 6. Public booking help
  if (snapshot.scope === 'PUBLIC' && /(cek|status).*(booking|reservasi|kode)/.test(q)) {
    return `Untuk mengecek status booking, ketik kode booking beserta **4 digit terakhir nomor WA/HP** Anda.\n- Contoh: \`cek booking BK-2612-A7K2 7890\``
  }
  if (snapshot.scope === 'PUBLIC' && /(booking|daftar|reservasi|pesan|jadwal)/.test(q)) {
    return `Untuk mengajukan jadwal booking, cukup tulis pesan dengan format:\n- \`Mau booking facial besok jam 10 nama Rina WA 081234567890\`\n\nNanti akan muncul **kartu konfirmasi**, lalu Anda mendapat **kode booking** untuk cek status kapan saja.`
  }

  // 6b. How-to command shortcuts for internal roles
  if (snapshot.scope === 'APOTEKER' && /(cara|format).*restock/.test(q)) {
    return `Untuk mencatat restock cepat lewat chat, ketik:\n- \`Restock [nama produk] 10 pcs\`\n\nNanti akan muncul **kartu konfirmasi** sebelum stok ditambahkan ke database.`
  }
  if (snapshot.scope === 'KASIR' && /(cara|format).*booking/.test(q)) {
    return `Untuk membuat booking cepat lewat chat, ketik:\n- \`Booking facial Ibu Rina besok jam 10\`\n\nNanti akan muncul **kartu konfirmasi** sebelum jadwal disimpan ke kalender.`
  }

  // 7. Inventory / Stock / Expired (OWNER / KASIR / APOTEKER)
  if (inventory && /(stok|stock|habis|menipis|expired|kadaluarsa|kedaluwarsa|produk|restock|mutasi|inventori)/.test(q)) {
    if (/(exp|kadaluarsa|kedaluwarsa)/.test(q)) {
      const list =
        inventory.expiring.length > 0
          ? inventory.expiring.slice(0, 8).map((p) => `- **${p.name}** (${p.stock} unit, exp: ${p.expiryDate || '-'})`).join('\n')
          : '- Tidak ada produk yang mendekati kedaluwarsa dalam 90 hari.'
      return `**Produk Hampir Kedaluwarsa (≤90 hari):**\n${list}`
    }
    if (/(mutasi|riwayat|log)/.test(q)) {
      const list =
        inventory.recentMovements.length > 0
          ? inventory.recentMovements.slice(0, 6).map((m) => `- **${m.type}**: ${m.product} (${m.qty} unit)`).join('\n')
          : '- Belum ada riwayat mutasi terbaru.'
      return `**Mutasi Stok Terbaru:**\n${list}`
    }
    const oos =
      inventory.outOfStock.length > 0
        ? inventory.outOfStock.slice(0, 6).map((p) => p.name).join(', ')
        : 'Tidak ada'
    const low =
      inventory.lowStock.length > 0
        ? inventory.lowStock.slice(0, 6).map((p) => `${p.name} (${p.stock})`).join(', ')
        : 'Tidak ada'
    return `**Ringkasan Stok (${inventory.totalProducts} produk):**\n- **Habis (${inventory.outOfStock.length})**: ${oos}\n- **Menipis ≤5 (${inventory.lowStock.length})**: ${low}\n- **Hampir Expired (${inventory.expiring.length})** produk.`
  }

  // 8. Service catalog / Price / Promo (PUBLIC / KASIR / OWNER)
  if (services && /(layanan|treatment|facial|harga|promo|diskon|biaya|tarif|menu)/.test(q)) {
    const wantsPromo = /(promo|diskon)/.test(q)
    const filtered = wantsPromo ? services.filter((s) => s.promoLabel) : services
    const list =
      filtered.length > 0
        ? filtered
            .slice(0, 10)
            .map(
              (s) =>
                `- **${s.name}**: **${formatCurrency(s.finalPrice)}**${
                  s.promoLabel ? ` (${s.promoLabel})` : ''
                }`
            )
            .join('\n')
        : wantsPromo
        ? '- Saat ini belum ada promo khusus per layanan yang aktif.'
        : '- Belum ada daftar layanan aktif.'
    return `${wantsPromo ? '**Promo Layanan Aktif:**' : '**Daftar Layanan & Harga:**'}\n${list}`
  }

  // 9. Scope-aware default helpful fallback
  if (snapshot.scope === 'PUBLIC') {
    return `Saya bisa membantu Anda dengan:\n- **Daftar harga & promo** treatment\n- **Jam operasional & alamat** klinik\n- **Permintaan booking** (\`Mau booking facial besok jam 10 nama Rina WA 0812...\`)\n- **Cek status booking** (\`Cek booking BK-2612-A7K2 7890\`).`
  }

  if (snapshot.scope === 'APOTEKER') {
    return `Saya dalam mode **Rule Based**. Coba tanyakan:\n- **Stok habis atau menipis**\n- **Produk hampir expired**\n- **Mutasi stok terbaru**\n- Atau ketik perintah: \`Restock [nama produk] 10 pcs\`.`
  }

  if (snapshot.scope === 'KASIR') {
    return `Saya dalam mode **Rule Based**. Coba tanyakan:\n- **Jadwal booking hari ini**\n- **Daftar harga & promo treatment**\n- **Stok produk habis/menipis**\n- Atau ketik perintah: \`Booking facial Ibu Rina besok jam 10\`.`
  }

  return `Saya dalam mode **Rule Based**. Coba tanyakan:\n- **Omzet & profit bulan ini**\n- **Jadwal booking hari ini**\n- **Stok habis, menipis, atau hampir expired**\n- **Harga & promo layanan**.`
}

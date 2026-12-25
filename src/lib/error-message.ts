/**
 * Converts any technical/database/network/JS error into a friendly,
 * easy-to-understand Indonesian message for clinic staff and visitors.
 */
export function toFriendlyErrorMessage(
  error: unknown,
  fallback = 'Terjadi kendala saat memproses permintaan. Silakan coba lagi.'
): string {
  if (!error) return fallback

  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : ''

  if (rawCode === 'P2002') {
    return 'Data yang Anda masukkan sudah terdaftar (duplikat). Silakan periksa kembali.'
  }
  if (rawCode === 'P2003') {
    return 'Data ini masih terhubung dengan data lain sehingga tidak dapat dihapus.'
  }
  if (rawCode === 'P2025') {
    return 'Data yang dimaksud tidak ditemukan. Silakan muat ulang halaman.'
  }
  if (rawCode === 'P1001' || rawCode === 'P1002') {
    return 'Koneksi ke server database sedang bermasalah. Silakan coba beberapa saat lagi.'
  }

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : ''

  if (!rawMessage) return fallback

  const lower = rawMessage.toLowerCase()

  if (lower.includes('unauthorized') || lower.includes('401')) {
    return 'Sesi login Anda sudah berakhir. Silakan masuk kembali.'
  }
  if (lower.includes('p2002') || lower.includes('unique constraint')) {
    if (lower.includes('nik')) return 'NIK yang dimasukkan sudah terdaftar pada pasien lain.'
    if (lower.includes('email')) return 'Email tersebut sudah digunakan oleh akun lain.'
    if (lower.includes('no_rm') || lower.includes('norm')) {
      return 'Nomor rekam medis sudah terdaftar. Silakan coba simpan ulang.'
    }
    return 'Data yang Anda masukkan sudah terdaftar (duplikat). Silakan periksa kembali.'
  }
  if (lower.includes('p2003') || lower.includes('foreign key constraint')) {
    return 'Data ini masih dipakai oleh data lain sehingga tidak dapat dihapus.'
  }
  if (lower.includes('p2025') || lower.includes('record to update not found')) {
    return 'Data yang dimaksud sudah tidak ada. Silakan muat ulang halaman.'
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('econnrefused') ||
    lower.includes('timeout')
  ) {
    return 'Koneksi ke server terputus. Periksa jaringan Anda lalu coba kembali.'
  }

  // Hide raw technical JS / Prisma / SQL stack messages from users
  const looksTechnical =
    lower.includes('typeerror') ||
    lower.includes('referenceerror') ||
    lower.includes('syntaxerror') ||
    lower.includes('invalid `prisma') ||
    lower.includes('prisma.') ||
    lower.includes('cannot read properties') ||
    lower.includes('is not a function') ||
    lower.includes('unexpected token') ||
    lower.includes('sqlstate') ||
    lower.includes('argument `') ||
    rawMessage.length > 220

  if (looksTechnical) {
    return fallback
  }

  return rawMessage
}

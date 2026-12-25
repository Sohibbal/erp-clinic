import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'

const SCRYPT_KEY_LENGTH = 64

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, SCRYPT_KEY_LENGTH).toString('hex')
  return `scrypt:${salt}:${derived}`
}

export function isLegacySha256Hash(storedHash: string): boolean {
  return /^[a-f0-9]{64}$/i.test(storedHash)
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false

  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':')
    if (parts.length !== 3) return false
    const [, salt, hexHash] = parts
    const expected = Buffer.from(hexHash, 'hex')
    const actual = scryptSync(password, salt, expected.length)
    if (expected.length !== actual.length) return false
    return timingSafeEqual(expected, actual)
  }

  // Backward compatibility for legacy unsalted SHA-256 hashes
  if (isLegacySha256Hash(storedHash)) {
    const legacy = createHash('sha256').update(password).digest('hex')
    const expected = Buffer.from(storedHash.toLowerCase(), 'hex')
    const actual = Buffer.from(legacy, 'hex')
    if (expected.length !== actual.length) return false
    return timingSafeEqual(expected, actual)
  }

  return false
}

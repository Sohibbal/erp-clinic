export const NOMINAL_DISCOUNT_STEP = 5000

export interface DiscountInput {
  subtotal: number
  discountPercent?: number | null
  discountNominal?: number | null
  /** Legacy fallback when old callers only send flat discountAmount */
  discountAmount?: number | null
}

export interface DiscountCalculation {
  subtotal: number
  discountPercent: number
  discountPercentAmount: number
  discountNominal: number
  discountAmount: number
  totalAmount: number
}

export function calculateCombinedDiscount(input: DiscountInput): DiscountCalculation {
  const subtotal = Math.max(0, Math.round(Number(input.subtotal || 0)))

  const hasStructuredDiscount =
    input.discountPercent !== undefined || input.discountNominal !== undefined

  if (!hasStructuredDiscount && input.discountAmount !== undefined && input.discountAmount !== null) {
    const flatDiscount = Math.min(subtotal, Math.max(0, Math.round(Number(input.discountAmount || 0))))
    return {
      subtotal,
      discountPercent: 0,
      discountPercentAmount: 0,
      discountNominal: flatDiscount,
      discountAmount: flatDiscount,
      totalAmount: Math.max(0, subtotal - flatDiscount),
    }
  }

  const rawPercent = Number(input.discountPercent || 0)
  const discountPercent = Number.isFinite(rawPercent)
    ? Math.min(100, Math.max(0, rawPercent))
    : 0

  const rawNominal = Number(input.discountNominal || 0)
  const roundedNominal = Number.isFinite(rawNominal)
    ? Math.max(0, Math.floor(rawNominal / NOMINAL_DISCOUNT_STEP) * NOMINAL_DISCOUNT_STEP)
    : 0

  const discountPercentAmount = Math.round((subtotal * discountPercent) / 100)
  const remainingAfterPercent = Math.max(0, subtotal - discountPercentAmount)
  const discountNominal = Math.min(remainingAfterPercent, roundedNominal)
  const discountAmount = Math.min(subtotal, discountPercentAmount + discountNominal)
  const totalAmount = Math.max(0, subtotal - discountAmount)

  return {
    subtotal,
    discountPercent,
    discountPercentAmount,
    discountNominal,
    discountAmount,
    totalAmount,
  }
}

export function formatDiscountParts(tx: {
  discountPercent?: number | string | null
  discountPercentAmount?: number | string | null
  discountNominal?: number | string | null
  discountAmount?: number | string | null
}): { label: string; amount: number }[] {
  const parts: { label: string; amount: number }[] = []
  const pct = Number(tx.discountPercent || 0)
  const pctAmt = Number(tx.discountPercentAmount || 0)
  const nom = Number(tx.discountNominal || 0)
  const total = Number(tx.discountAmount || 0)

  if (pct > 0 && pctAmt > 0) {
    parts.push({ label: `Voucher Diskon ${pct}%`, amount: pctAmt })
  }
  if (nom > 0) {
    const count5k = nom % NOMINAL_DISCOUNT_STEP === 0 ? nom / NOMINAL_DISCOUNT_STEP : 0
    parts.push({
      label: count5k > 0 ? `Potongan Nominal (${count5k} × Rp5.000)` : 'Potongan Nominal',
      amount: nom,
    })
  }
  if (parts.length === 0 && total > 0) {
    parts.push({ label: 'Diskon', amount: total })
  }

  return parts
}

/**
 * Proportionally allocates a combined discount across multiple subtotals (e.g. Ibu & Anak bills)
 * so SUM(allocations.totalAmount) === combined.totalAmount with zero rounding drift.
 * Any ±Rp1 rounding remainder is assigned to the largest subtotal entry.
 */
export function allocateCombinedDiscount(
  subtotals: number[],
  combined: DiscountCalculation
): DiscountCalculation[] {
  if (subtotals.length === 0) return []
  const grandSubtotal = subtotals.reduce((s, v) => s + Math.max(0, Math.round(v)), 0)

  if (grandSubtotal <= 0) {
    return subtotals.map((sub) => ({
      subtotal: Math.max(0, Math.round(sub)),
      discountPercent: combined.discountPercent,
      discountPercentAmount: 0,
      discountNominal: 0,
      discountAmount: 0,
      totalAmount: Math.max(0, Math.round(sub)),
    }))
  }

  let largestIdx = 0
  subtotals.forEach((v, idx) => {
    if (v > subtotals[largestIdx]) largestIdx = idx
  })

  const rawPctShares = subtotals.map((sub) =>
    Math.floor((Math.max(0, Math.round(sub)) * combined.discountPercentAmount) / grandSubtotal)
  )
  const pctRemainder = combined.discountPercentAmount - rawPctShares.reduce((s, v) => s + v, 0)
  rawPctShares[largestIdx] += pctRemainder

  const rawNomShares = subtotals.map((sub) =>
    Math.floor((Math.max(0, Math.round(sub)) * combined.discountNominal) / grandSubtotal)
  )
  const nomRemainder = combined.discountNominal - rawNomShares.reduce((s, v) => s + v, 0)
  rawNomShares[largestIdx] += nomRemainder

  return subtotals.map((rawSub, idx) => {
    const subtotal = Math.max(0, Math.round(rawSub))
    const discountPercentAmount = Math.min(subtotal, Math.max(0, rawPctShares[idx]))
    const discountNominal = Math.min(subtotal - discountPercentAmount, Math.max(0, rawNomShares[idx]))
    const discountAmount = Math.min(subtotal, discountPercentAmount + discountNominal)
    return {
      subtotal,
      discountPercent: combined.discountPercent,
      discountPercentAmount,
      discountNominal,
      discountAmount,
      totalAmount: Math.max(0, subtotal - discountAmount),
    }
  })
}

/**
 * Splits a combined discount equally across patients (e.g. Rp20.000 / 2 = Rp10.000 each).
 * If a patient's subtotal is smaller than their equal share, the leftover discount rolls
 * over to patients with remaining capacity so SUM(totalAmount) === combined.totalAmount.
 */
export function allocateEqualDiscount(
  subtotals: number[],
  combined: DiscountCalculation
): DiscountCalculation[] {
  const n = subtotals.length
  if (n === 0) return []

  const cleanSubs = subtotals.map((v) => Math.max(0, Math.round(v)))

  const splitEvenly = (targetTotal: number, capacities: number[]): number[] => {
    const shares = new Array(n).fill(0)
    let remaining = Math.max(0, Math.round(targetTotal))

    while (remaining > 0) {
      const eligible = capacities
        .map((cap, idx) => ({ idx, avail: cap - shares[idx] }))
        .filter((e) => e.avail > 0)
      if (eligible.length === 0) break

      const base = Math.floor(remaining / eligible.length)
      const mod = remaining % eligible.length

      if (base === 0) {
        // Distribute 1-rupiah remainders to the largest available entries
        eligible.sort((a, b) => b.avail - a.avail)
        for (let i = 0; i < mod && i < eligible.length; i++) {
          shares[eligible[i].idx] += 1
          remaining -= 1
        }
        break
      }

      let allocatedThisRound = 0
      for (const e of eligible) {
        const give = Math.min(e.avail, base)
        shares[e.idx] += give
        allocatedThisRound += give
      }
      remaining -= allocatedThisRound
      if (allocatedThisRound === 0) break
    }

    return shares
  }

  const pctShares = splitEvenly(combined.discountPercentAmount, cleanSubs)
  const nomCapacities = cleanSubs.map((sub, idx) => Math.max(0, sub - pctShares[idx]))
  const nomShares = splitEvenly(combined.discountNominal, nomCapacities)

  return cleanSubs.map((subtotal, idx) => {
    const discountPercentAmount = pctShares[idx]
    const discountNominal = nomShares[idx]
    const discountAmount = Math.min(subtotal, discountPercentAmount + discountNominal)
    return {
      subtotal,
      discountPercent: combined.discountPercent,
      discountPercentAmount,
      discountNominal,
      discountAmount,
      totalAmount: Math.max(0, subtotal - discountAmount),
    }
  })
}

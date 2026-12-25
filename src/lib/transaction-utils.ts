// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function resolveTransactionHandlers(tx: any): {
  doctorName: string | null
  therapistName: string | null
  handledBy: string
} {
  const directQueue = tx?.queue
  const firstMedicalRecord = tx?.medicalRecords?.[0]

  let matchedQueue = directQueue || null
  if (!matchedQueue && tx?.patient?.queues?.length > 0) {
    const txTime = new Date(tx.createdAt).getTime()
    // Prefer queues on the same calendar day with minimal time delta
    const sameDayQueues = tx.patient.queues.filter((q: any) => {
      return new Date(q.createdAt).toDateString() === new Date(tx.createdAt).toDateString()
    })
    const candidates = sameDayQueues.length > 0 ? sameDayQueues : tx.patient.queues
    matchedQueue = candidates.reduce((closest: any, q: any) => {
      const qTime = new Date(q.createdAt).getTime()
      if (!closest || Math.abs(qTime - txTime) < Math.abs(new Date(closest.createdAt).getTime() - txTime)) {
        return q
      }
      return closest
    }, null)
  }

  const doctorName = firstMedicalRecord?.doctor?.name || matchedQueue?.doctor?.name || null
  const therapistName = firstMedicalRecord?.therapist?.name || matchedQueue?.therapist?.name || null

  const servicesList = tx?.items?.filter((i: any) => i.itemType === 'SERVICE') || []
  const handlers: string[] = []
  if (doctorName) handlers.push(doctorName)
  if (therapistName) handlers.push(therapistName)

  const handledBy =
    servicesList.length === 0
      ? 'Resepsionis'
      : handlers.length > 0
      ? handlers.join(' & ')
      : '-'

  return { doctorName, therapistName, handledBy }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function formatServiceItemsSummary(servicesList: any[], emptyText = 'Produk Saja'): string {
  if (!servicesList || servicesList.length === 0) return emptyText
  return servicesList
    .map((s: any) => {
      const name = s.service?.name || s.itemName
      const qty = Number(s.quantity || 1)
      return qty > 1 ? `${name} ×${qty}` : name
    })
    .join(', ')
}

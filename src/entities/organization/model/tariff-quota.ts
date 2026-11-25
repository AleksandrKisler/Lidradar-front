import type { Schema } from '@/shared/api'

type Resource = 'locations' | 'seats'
type QuotaStatus = 'loading' | 'unavailable' | 'required' | 'unassigned' | 'available' | 'full'

interface QuotaCounts {
  used: number
  limit: number
}

interface TariffQuota {
  status: QuotaStatus
  counts: QuotaCounts | null
  canCreate: boolean
}

export function getTariffQuota(
  tariff: Schema<'OrganizationTariff'> | undefined,
  resource: Resource,
  { reading = false, failed = false }: { reading?: boolean; failed?: boolean } = {},
): TariffQuota {
  const used = resource === 'locations' ? tariff?.locationUsed : tariff?.seatUsed
  const limit = resource === 'locations' ? tariff?.locationLimit : tariff?.seatLimit
  const counts =
    tariff?.assignment &&
    typeof used === 'number' &&
    Number.isSafeInteger(used) &&
    used >= 0 &&
    typeof limit === 'number' &&
    Number.isSafeInteger(limit) &&
    limit >= 0
      ? { used, limit }
      : null

  if (failed) return { status: 'unavailable', counts, canCreate: false }
  if (reading) return { status: 'loading', counts, canCreate: false }
  if (tariff?.assignment === null) {
    if (tariff.required === true) return { status: 'required', counts: null, canCreate: false }
    if (tariff.required === false) return { status: 'unassigned', counts: null, canCreate: true }
  }
  if (!counts) return { status: 'unavailable', counts: null, canCreate: false }

  const canCreate = counts.used < counts.limit
  return { status: canCreate ? 'available' : 'full', counts, canCreate }
}

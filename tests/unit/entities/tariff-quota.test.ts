import { describe, expect, it } from 'vitest'
import { getTariffQuota } from '@/entities/organization'
import type { Schema } from '@/shared/api'

const tariff: Schema<'OrganizationTariff'> = {
  assignment: {
    tenantId: '00000000-0000-4000-8000-000000000002',
    tariffId: 'GROWTH',
    termsVersion: '2026-11-23',
    revision: 1,
    selectedBy: '00000000-0000-4000-8000-000000000001',
    selectedAt: '2026-11-23T00:00:00Z',
  },
  required: true,
  locationUsed: 1,
  locationLimit: 2,
  seatUsed: 5,
  seatLimit: 5,
  sourceUsed: 0,
  sourceLimit: 4,
}

describe('getTariffQuota', () => {
  it('reads each resource limit independently from the server', () => {
    expect(getTariffQuota(tariff, 'locations')).toEqual({
      status: 'available',
      counts: { used: 1, limit: 2 },
      canCreate: true,
    })
    expect(getTariffQuota(tariff, 'seats')).toEqual({
      status: 'full',
      counts: { used: 5, limit: 5 },
      canCreate: false,
    })
  })

  it('leaves existing counts visible during a background read or on error', () => {
    expect(getTariffQuota(tariff, 'locations', { reading: true })).toEqual({
      status: 'loading',
      counts: { used: 1, limit: 2 },
      canCreate: false,
    })
    expect(getTariffQuota(tariff, 'locations', { failed: true })).toEqual({
      status: 'unavailable',
      counts: { used: 1, limit: 2 },
      canCreate: false,
    })
  })

  it('distinguishes optional and required missing assignments', () => {
    expect(getTariffQuota({ ...tariff, assignment: null, required: false }, 'locations')).toEqual({
      status: 'unassigned',
      counts: null,
      canCreate: true,
    })
    expect(getTariffQuota({ ...tariff, assignment: null }, 'locations')).toEqual({
      status: 'required',
      counts: null,
      canCreate: false,
    })
  })

  it('requires a valid quota for an assigned plan and a successful read', () => {
    expect(getTariffQuota(undefined, 'locations', { reading: true }).status).toBe('loading')
    expect(getTariffQuota({ ...tariff, seatLimit: null }, 'seats').status).toBe('unavailable')
    expect(getTariffQuota({ ...tariff, locationUsed: 3 }, 'locations').status).toBe('full')
    expect(
      getTariffQuota({ ...tariff, assignment: null, required: false }, 'seats', { failed: true })
        .canCreate,
    ).toBe(false)
  })
})

import { describe, expect, it } from 'vitest';

import {
  normalizeAnalyticsRange,
  normalizeSegmentCreate,
  normalizeSegmentFilters,
  usesPurchaseFilters,
} from './crm-segment-input.js';
import { CrmError } from './crm.errors.js';

const channel = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
const other = '1a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d';

function code(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof CrmError ? error.code : 'UNEXPECTED';
  }
}

describe('CRM segment input', () => {
  it('stores filters in one canonical form', () => {
    expect(
      normalizeSegmentFilters({
        channelIds: [channel.toUpperCase(), other, channel],
        locality: '  Masaya ',
        relationship: 'CUSTOMER',
        waitlistOnly: null,
      }),
    ).toEqual({
      channelIds: [other, channel].sort(),
      locality: 'Masaya',
      relationship: 'CUSTOMER',
    });
    expect(
      Object.keys(
        normalizeSegmentFilters({ minPurchases: 2, createdWithinDays: 5 }),
      ),
    ).toEqual(['createdWithinDays', 'minPurchases']);
    expect(normalizeSegmentFilters({ ownerUserId: 'UNASSIGNED' })).toEqual({
      ownerUserId: 'UNASSIGNED',
    });
  });

  it('refuses anything outside the closed list or its bounds', () => {
    for (const filters of [
      null,
      [],
      {},
      { sql: 'SELECT 1' },
      { relationship: 'VIP' },
      { channelIds: [] },
      { channelIds: Array.from({ length: 21 }, () => channel) },
      { minPurchases: 0 },
      { minPurchases: 1001 },
      { purchasedWithinDays: 731 },
      { noInteractionForDays: '7' },
      { hasOpenOpportunity: 'yes' },
      { stageId: channel },
      { hasOpenOpportunity: false, stageId: channel },
      { waitlistOnly: true },
      { locality: '%_' },
      { ownerUserId: 'alguien' },
    ]) {
      expect(code(() => normalizeSegmentFilters(filters))).toBe(
        'CRM_REQUEST_INVALID',
      );
    }
  });

  it('knows which filters reveal sales', () => {
    expect(
      usesPurchaseFilters(normalizeSegmentFilters({ minPurchases: 1 })),
    ).toBe(true);
    expect(
      usesPurchaseFilters(
        normalizeSegmentFilters({ relationship: 'CUSTOMER' }),
      ),
    ).toBe(false);
  });

  it('requires a name and bounds the description', () => {
    expect(
      normalizeSegmentCreate({
        filters: { relationship: 'PROSPECT' },
        name: '  Prospectos  ',
      }),
    ).toEqual({
      description: null,
      filters: { relationship: 'PROSPECT' },
      name: 'Prospectos',
    });
    expect(
      code(() =>
        normalizeSegmentCreate({
          filters: { relationship: 'PROSPECT' },
          name: ' ',
        }),
      ),
    ).toBe('CRM_REQUEST_INVALID');
  });

  it('accepts inclusive ranges of up to 366 business days', () => {
    expect(normalizeAnalyticsRange('2027-01-01', '2027-12-31')).toEqual({
      from: '2027-01-01',
      to: '2027-12-31',
    });
    expect(normalizeAnalyticsRange('2028-01-01', '2028-12-31').to).toBe(
      '2028-12-31',
    );
    expect(
      code(() => normalizeAnalyticsRange('2027-01-02', '2027-01-01')),
    ).toBe('CRM_RANGE_INVALID');
    expect(
      code(() => normalizeAnalyticsRange('2027-02-30', '2027-03-01')),
    ).toBe('CRM_RANGE_INVALID');
    expect(code(() => normalizeAnalyticsRange(undefined, '2027-03-01'))).toBe(
      'CRM_RANGE_INVALID',
    );
    expect(
      code(() => normalizeAnalyticsRange('2027-01-01', '2028-01-02')),
    ).toBe('CRM_RANGE_TOO_WIDE');
  });
});

import type {
  SalesPeriodPoint,
  SellerPoint,
  TopProductPoint,
} from '@sgi/contracts';
import { describe, expect, it } from 'vitest';

import {
  buildPeriodSeries,
  detectMatchingPreset,
  filterAndSortProducts,
  filterAndSortSellers,
  resolveActiveMetricTab,
  resolvePresetDates,
} from './presentation';

const samplePeriods: readonly SalesPeriodPoint[] = [
  { period: '2026-11-20', revenue: '4500.00', saleCount: 3, unitsSold: '12' },
  { period: '2026-11-21', revenue: '0.00', saleCount: 0, unitsSold: '0' },
  { period: '2026-11-22', revenue: '7800.00', saleCount: 6, unitsSold: '21' },
];

const sampleSellers: readonly SellerPoint[] = [
  {
    averageTicket: '1300.00',
    revenue: '13000.00',
    saleCount: 10,
    sellerName: 'Valeria Gómez',
    sellerUserId: 'u-1',
  },
  {
    averageTicket: '1600.00',
    revenue: '9600.00',
    saleCount: 6,
    sellerName: 'Dylan Rizo',
    sellerUserId: 'u-2',
  },
];

const sampleProducts: readonly TopProductPoint[] = [
  {
    productCode: 'CMP-NEG-M',
    productId: 'p-1',
    productName: 'Camisa de compresión negra',
    revenue: '9000.00',
    unitsShare: '0.6000',
    unitsSold: '30',
  },
  {
    productCode: 'BSH-BLA-L',
    productId: 'p-2',
    productName: 'Camisa Bersek blanca',
    revenue: '11250.00',
    unitsShare: '0.4000',
    unitsSold: '20',
  },
];

describe('analytics presentation helpers', () => {
  it('resolves preset dates and detects matching ranges', () => {
    const fixed = new Date('2026-11-24T12:00:00Z');
    const range30 = resolvePresetDates('30d', fixed);
    expect(range30).toEqual({ from: '2026-10-25', to: '2026-11-24' });
    expect(detectMatchingPreset(range30.from, range30.to, fixed)).toBe('30d');
    expect(detectMatchingPreset('2026-10-01', '2026-11-24', fixed)).toBe(
      'custom',
    );
  });

  it('falls back to non-monetary tabs when finances.read is absent', () => {
    expect(resolveActiveMetricTab('revenue', false)).toBe('saleCount');
    expect(resolveActiveMetricTab('grossProfit', false)).toBe('saleCount');
    expect(resolveActiveMetricTab('units', false)).toBe('units');
    expect(resolveActiveMetricTab('margin', true)).toBe('margin');
    expect(resolveActiveMetricTab('units', true)).toBe('revenue');
  });

  it('builds period series for revenue, sales, average ticket and operational units', () => {
    const revSeries = buildPeriodSeries(samplePeriods, 'revenue', true);
    expect(revSeries.bars).toEqual([4500, 0, 7800]);
    expect(revSeries.line).toEqual([12, 0, 21]);
    expect(revSeries.totalUnits).toBe(33);

    const ticketSeries = buildPeriodSeries(
      samplePeriods,
      'averageTicket',
      true,
    );
    expect(ticketSeries.bars).toEqual([1500, 0, 1300]);
    expect(ticketSeries.line).toBeUndefined();

    const unitSeries = buildPeriodSeries(samplePeriods, 'units', false);
    expect(unitSeries.barKind).toBe('units');
    expect(unitSeries.bars).toEqual([12, 0, 21]);
  });

  it('filters sellers accent-insensitively and sorts by selected field', () => {
    const filtered = filterAndSortSellers(
      sampleSellers,
      'gomez',
      'revenue',
      true,
    );
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.sellerName).toBe('Valeria Gómez');

    const byTicket = filterAndSortSellers(
      sampleSellers,
      '',
      'averageTicket',
      true,
    );
    expect(byTicket.map((s) => s.sellerName)).toEqual([
      'Dylan Rizo',
      'Valeria Gómez',
    ]);
  });

  it('filters products by SKU or name and switches between units and revenue ordering', () => {
    expect(
      filterAndSortProducts(sampleProducts, 'cmp-neg', 'units', true),
    ).toHaveLength(1);

    const byUnits = filterAndSortProducts(sampleProducts, '', 'units', true);
    expect(byUnits.map((p) => p.productCode)).toEqual([
      'CMP-NEG-M',
      'BSH-BLA-L',
    ]);

    const byRevenue = filterAndSortProducts(
      sampleProducts,
      '',
      'revenue',
      true,
    );
    expect(byRevenue.map((p) => p.productCode)).toEqual([
      'BSH-BLA-L',
      'CMP-NEG-M',
    ]);
  });
});

import type {
  SalesPeriodPoint,
  SellerPoint,
  TopProductPoint,
} from '@sgi/contracts';

export type AnalyticsRangePreset = '7d' | '30d' | '90d' | 'custom';

export type AnalyticsMetricTab =
  | 'revenue'
  | 'grossProfit'
  | 'saleCount'
  | 'averageTicket'
  | 'margin'
  | 'units';

export type AnalyticsBreakdownTab = 'sellers' | 'products' | 'channels';

export type SellerSortField = 'revenue' | 'saleCount' | 'averageTicket';

export type ProductMetricField = 'units' | 'revenue';

const MONETARY_TABS: ReadonlySet<AnalyticsMetricTab> = new Set([
  'revenue',
  'grossProfit',
  'averageTicket',
  'margin',
]);

export function isoDaysAgo(days: number, now: Date = new Date()): string {
  const value = new Date(now.getTime());
  value.setUTCDate(value.getUTCDate() - days);
  return value.toISOString().slice(0, 10);
}

export function resolvePresetDates(
  preset: Exclude<AnalyticsRangePreset, 'custom'>,
  now: Date = new Date(),
): { from: string; to: string } {
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  return {
    from: isoDaysAgo(days, now),
    to: isoDaysAgo(0, now),
  };
}

export function detectMatchingPreset(
  from: string,
  to: string,
  now: Date = new Date(),
): AnalyticsRangePreset {
  const today = isoDaysAgo(0, now);
  if (to !== today) return 'custom';
  if (from === isoDaysAgo(7, now)) return '7d';
  if (from === isoDaysAgo(30, now)) return '30d';
  if (from === isoDaysAgo(90, now)) return '90d';
  return 'custom';
}

/**
 * Ensures actors without `finances.read` never stay on a monetary metric tab
 * when permissions or data change.
 */
export function resolveActiveMetricTab(
  requested: AnalyticsMetricTab,
  showsMoney: boolean,
): AnalyticsMetricTab {
  if (!showsMoney) {
    return MONETARY_TABS.has(requested) ? 'saleCount' : requested;
  }
  return requested === 'units' ? 'revenue' : requested;
}

export function normalizeAnalyticsSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();
}

export interface PeriodSeriesData {
  bars: readonly number[];
  barKind: 'money' | 'count' | 'units';
  barLabel: string;
  labels: readonly string[];
  periods: readonly string[];
  line?: readonly number[];
  lineKind?: 'units';
  lineLabel?: string;
  totalUnits: number;
}

export function sumPeriodUnits(periods: readonly SalesPeriodPoint[]): number {
  return periods.reduce((sum, point) => sum + Number(point.unitsSold), 0);
}

export function periodAverageTicket(point: SalesPeriodPoint): number {
  if (point.revenue === null || point.saleCount <= 0) return 0;
  return Number(point.revenue) / point.saleCount;
}

export function buildPeriodSeries(
  periods: readonly SalesPeriodPoint[],
  tab: AnalyticsMetricTab,
  showsMoney: boolean,
): PeriodSeriesData {
  const active = resolveActiveMetricTab(tab, showsMoney);
  const labels = periods.map((point) =>
    point.period.length > 7 ? point.period.slice(5) : point.period,
  );
  const fullPeriods = periods.map((point) => point.period);
  const units = periods.map((point) => Number(point.unitsSold));
  const totalUnits = sumPeriodUnits(periods);

  if (!showsMoney || active === 'units') {
    if (active === 'saleCount') {
      return {
        barKind: 'count',
        barLabel: 'Ventas',
        bars: periods.map((point) => point.saleCount),
        labels,
        line: units,
        lineKind: 'units',
        lineLabel: 'Unidades',
        periods: fullPeriods,
        totalUnits,
      };
    }
    return {
      barKind: 'units',
      barLabel: 'Unidades',
      bars: units,
      labels,
      periods: fullPeriods,
      totalUnits,
    };
  }

  if (active === 'saleCount') {
    return {
      barKind: 'count',
      barLabel: 'Ventas',
      bars: periods.map((point) => point.saleCount),
      labels,
      line: units,
      lineKind: 'units',
      lineLabel: 'Unidades',
      periods: fullPeriods,
      totalUnits,
    };
  }

  if (active === 'averageTicket') {
    return {
      barKind: 'money',
      barLabel: 'Ticket promedio',
      bars: periods.map(periodAverageTicket),
      labels,
      periods: fullPeriods,
      totalUnits,
    };
  }

  return {
    barKind: 'money',
    barLabel: 'Ingresos',
    bars: periods.map((point) => Number(point.revenue ?? 0)),
    labels,
    line: units,
    lineKind: 'units',
    lineLabel: 'Unidades',
    periods: fullPeriods,
    totalUnits,
  };
}

export function filterAndSortSellers(
  sellers: readonly SellerPoint[],
  query: string,
  sortBy: SellerSortField,
  showsMoney: boolean,
): SellerPoint[] {
  const needle = normalizeAnalyticsSearch(query);
  const filtered = needle
    ? sellers.filter((seller) =>
        normalizeAnalyticsSearch(seller.sellerName).includes(needle),
      )
    : [...sellers];

  return filtered.sort((left, right) => {
    if (!showsMoney || sortBy === 'saleCount') {
      return (
        right.saleCount - left.saleCount ||
        left.sellerName.localeCompare(right.sellerName, 'es-NI')
      );
    }
    if (sortBy === 'averageTicket') {
      return (
        Number(right.averageTicket ?? 0) - Number(left.averageTicket ?? 0) ||
        right.saleCount - left.saleCount
      );
    }
    return (
      Number(right.revenue ?? 0) - Number(left.revenue ?? 0) ||
      right.saleCount - left.saleCount
    );
  });
}

export function filterAndSortProducts(
  products: readonly TopProductPoint[],
  query: string,
  metric: ProductMetricField,
  showsMoney: boolean,
): TopProductPoint[] {
  const needle = normalizeAnalyticsSearch(query);
  const filtered = needle
    ? products.filter((product) =>
        normalizeAnalyticsSearch(
          `${product.productCode} ${product.productName}`,
        ).includes(needle),
      )
    : [...products];

  const useRevenue = showsMoney && metric === 'revenue';
  return filtered.sort((left, right) => {
    if (useRevenue) {
      return (
        Number(right.revenue ?? 0) - Number(left.revenue ?? 0) ||
        Number(right.unitsSold) - Number(left.unitsSold)
      );
    }
    return (
      Number(right.unitsSold) - Number(left.unitsSold) ||
      left.productCode.localeCompare(right.productCode, 'es-NI')
    );
  });
}

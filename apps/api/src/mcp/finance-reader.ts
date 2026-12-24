import type { AnalyticsReadService } from '../analytics/analytics-read.service.js';
import { DailyClosingQueryDto } from '../finances/dto/finance-query.dto.js';
import type { FinanceReadService } from '../finances/finance-read.service.js';
import type { TreasuryService } from '../treasury/treasury.service.js';

export interface FinanceRange {
  from: string;
  to: string;
}

/** What the key owner may read right now, besides `finances.read`. */
export interface FinanceAccess {
  sales: boolean;
  treasury: boolean;
  closings: boolean;
}

/**
 * ADR-031. Projects the existing finance, analytics and treasury reads, so an
 * assistant sees the same figures as the SGI screens. People, account names,
 * notes and identifiers stay out: they are private or free text.
 */
export class McpFinanceReader {
  constructor(
    private readonly finances: Pick<
      FinanceReadService,
      'closings' | 'expensesByCategory' | 'receivables' | 'totals'
    >,
    private readonly analytics: Pick<AnalyticsReadService, 'sales'>,
    private readonly treasury: Pick<TreasuryService, 'overview'>,
  ) {}

  forOwner(access: FinanceAccess) {
    return {
      summary: (range: FinanceRange) => this.summary(range, access.sales),
      ...(access.treasury
        ? { cashPosition: () => this.cashPosition(access.sales) }
        : {}),
      ...(access.closings
        ? {
            closings: (
              input: Partial<FinanceRange> & { page: number; pageSize: number },
            ) => this.closings(input),
          }
        : {}),
    };
  }

  private async summary(range: FinanceRange, includeSales: boolean) {
    const [totals, expensesByCategory, sales] = await Promise.all([
      this.finances.totals({ ...range, page: 1, pageSize: 1 }),
      this.finances.expensesByCategory(range),
      includeSales
        ? this.analytics.sales({ ...range, granularity: 'month' }, true)
        : null,
    ]);
    return {
      ...range,
      currency: 'NIO' as const,
      income: totals.income,
      expense: totals.expense,
      net: totals.net,
      expensesByCategory,
      sales: sales && {
        saleCount: sales.saleCount,
        totalRevenue: sales.totalRevenue,
        averageTicket: sales.averageTicket,
        grossProfit: sales.grossProfit,
        marginRatio: sales.marginRatio,
        marginCoverage: {
          coveredLines: sales.marginCoverage.coveredLines,
          totalLines: sales.marginCoverage.totalLines,
        },
        byChannel: sales.byChannel.map(({ channel, saleCount, revenue }) => ({
          channel,
          saleCount,
          revenue,
        })),
        topProducts: sales.topProducts.map((product) => ({
          code: product.productCode,
          name: product.productName,
          unitsSold: product.unitsSold,
          revenue: product.revenue,
        })),
      },
    };
  }

  private async cashPosition(includeSales: boolean) {
    const [overview, receivables] = await Promise.all([
      this.treasury.overview(),
      includeSales ? this.finances.receivables() : null,
    ]);
    return {
      openedAt: overview.openedAt,
      availableNio: overview.availableNio,
      freeNio: overview.freeNio,
      byCurrency: overview.byCurrency,
      exchangeRate: overview.rate,
      unallocated: overview.unallocated,
      pendingAdjustments: overview.pendingAdjustments.length,
      receivables,
    };
  }

  private async closings(
    input: Partial<FinanceRange> & { page: number; pageSize: number },
  ) {
    const { items, pagination } = await this.finances.closings(
      Object.assign(new DailyClosingQueryDto(), input),
    );
    return {
      currency: 'NIO' as const,
      items: items.map((closing) => ({
        businessDate: closing.businessDate,
        status: closing.status,
        systemSales: closing.systemSales,
        realCash: closing.realCash,
        realDigital: closing.realDigital,
        difference: closing.difference,
        balanced: closing.balanced,
        inTransitSaleCount: closing.inTransitSaleCount,
      })),
      pagination,
    };
  }
}

export type FinanceReads = ReturnType<McpFinanceReader['forOwner']>;

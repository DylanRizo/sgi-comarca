import type { DatabaseClient } from '@sgi/database';

import {
  pageOffset,
  pageResult,
  type PageInput,
} from '../common/pagination.js';
import {
  inventoryDecimalString,
  inventoryScaledInteger,
} from '../inventory/inventory-quantity.js';

export const restockStatuses = ['OUT', 'LOW', 'NEVER_STOCKED'] as const;
export type RestockStatus = (typeof restockStatuses)[number];

export const restockSalesDays = 30;

export interface RestockItem {
  code: string;
  name: string;
  status: RestockStatus;
  totalQuantity: string;
  minimumStock: string;
  /** Null when the reader may not see sales. */
  unitsSoldLast30Days: string | null;
}

const managuaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Managua',
});

/** `OUT` had stock and ran out. A product without a balance never had any. */
function statusOf(
  hasBalance: boolean,
  quantity: bigint,
  minimum: bigint,
): RestockStatus | null {
  if (!hasBalance) return 'NEVER_STOCKED';
  if (quantity <= 0n) return 'OUT';
  // A minimum of zero means nobody set one.
  return minimum > 0n && quantity <= minimum ? 'LOW' : null;
}

/**
 * Active products worth restocking, best sellers first. Unlike the dashboard
 * alert, which looks at each warehouse, this compares the total across
 * warehouses with the minimum. Units come from completed sales only, as in
 * the sales analytics.
 */
export class RestockReadService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(
    input: PageInput & { status?: RestockStatus },
    includeSales: boolean,
  ) {
    const today = new Date(`${managuaDate.format(this.now())}T00:00:00.000Z`);
    const from = new Date(today);
    from.setUTCDate(from.getUTCDate() - (restockSalesDays - 1));

    const [products, sales] = await Promise.all([
      this.database.product.findMany({
        select: {
          code: true,
          id: true,
          inventoryBalances: { select: { quantity: true } },
          minimumStock: true,
          name: true,
        },
        where: { active: true },
      }),
      includeSales
        ? this.database.saleItem.groupBy({
            by: ['productId'],
            _sum: { quantity: true },
            where: {
              sale: {
                businessDate: { gte: from, lte: today },
                status: 'COMPLETED',
              },
            },
          })
        : [],
    ]);
    const scaled = (value: { toFixed(digits: number): string }) =>
      inventoryScaledInteger(value.toFixed(4)) ?? 0n;
    const sold = new Map(
      sales.map(({ productId, _sum }) => [
        productId,
        _sum.quantity ? scaled(_sum.quantity) : 0n,
      ]),
    );

    const candidates = products.flatMap((product) => {
      const quantity = product.inventoryBalances.reduce(
        (sum, balance) => sum + scaled(balance.quantity),
        0n,
      );
      const minimum = scaled(product.minimumStock);
      const status = statusOf(
        product.inventoryBalances.length > 0,
        quantity,
        minimum,
      );
      // Never stocked is a catalog matter, so it is listed only on request.
      const wanted = input.status
        ? status === input.status
        : status === 'OUT' || status === 'LOW';
      return status && wanted
        ? [
            {
              code: product.code,
              minimum,
              name: product.name,
              quantity,
              status,
              units: sold.get(product.id) ?? 0n,
            },
          ]
        : [];
    });
    candidates.sort(
      (left, right) =>
        Number(right.units - left.units) ||
        Number(left.quantity - right.quantity) ||
        (left.code < right.code ? -1 : 1),
    );

    const start = pageOffset(input);
    return pageResult<RestockItem>(
      candidates.slice(start, start + input.pageSize).map((item) => ({
        code: item.code,
        name: item.name,
        status: item.status,
        totalQuantity: inventoryDecimalString(item.quantity),
        minimumStock: inventoryDecimalString(item.minimum),
        unitsSoldLast30Days: includeSales
          ? inventoryDecimalString(item.units)
          : null,
      })),
      candidates.length,
      input,
    );
  }
}

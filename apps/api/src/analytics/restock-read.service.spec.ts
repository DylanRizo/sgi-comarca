import { Prisma, type DatabaseClient } from '@sgi/database';
import { describe, expect, it, vi } from 'vitest';

import { RestockReadService } from './restock-read.service.js';

const decimal = (value: string) => new Prisma.Decimal(value);
const product = (code: string, minimum: string, ...balances: string[]) => ({
  id: code,
  code,
  name: 'Producto ' + code,
  minimumStock: decimal(minimum),
  inventoryBalances: balances.map((quantity) => ({
    quantity: decimal(quantity),
  })),
});

function setup(now = '2026-12-24T05:30:00.000Z') {
  const groupBy = vi.fn(async () => [
    { productId: 'LOW-SOLD', _sum: { quantity: decimal('5') } },
    { productId: 'OUT-SOLD', _sum: { quantity: decimal('1.5') } },
    { productId: 'PLENTY', _sum: { quantity: decimal('9') } },
  ]);
  const findMany = vi.fn(async () => [
    product('PLENTY', '2', '2', '1'),
    product('LOW-2', '2', '1', '1'),
    product('LOW-1', '2', '0', '1'),
    product('LOW-SOLD', '2', '2'),
    product('NO-MINIMUM', '0', '1'),
    product('OUT-SOLD', '2', '0'),
    product('OUT', '0', '0', '0'),
    product('NEVER', '2'),
  ]);
  const database = {
    product: { findMany },
    saleItem: { groupBy },
  } as unknown as DatabaseClient;
  const service = new RestockReadService(database, () => new Date(now));
  return { groupBy, service };
}

describe('RestockReadService', () => {
  it('ranks by units sold, then by what is left, adding up warehouses', async () => {
    const { service } = setup();
    const { items } = await service.list({ page: 1, pageSize: 25 }, true);
    expect(
      items.map((i) => [
        i.code,
        i.status,
        i.totalQuantity,
        i.unitsSoldLast30Days,
      ]),
    ).toEqual([
      ['LOW-SOLD', 'LOW', '2', '5'],
      ['OUT-SOLD', 'OUT', '0', '1.5'],
      ['OUT', 'OUT', '0', '0'],
      ['LOW-1', 'LOW', '1', '0'],
      ['LOW-2', 'LOW', '2', '0'],
    ]);
  });

  it('keeps never stocked products apart and pages the ranked list', async () => {
    const { service } = setup();
    const never = await service.list(
      { page: 1, pageSize: 25, status: 'NEVER_STOCKED' },
      true,
    );
    expect(never.items.map((item) => item.code)).toEqual(['NEVER']);
    const second = await service.list({ page: 2, pageSize: 2 }, true);
    expect(second.items.map((item) => item.code)).toEqual(['OUT', 'LOW-1']);
    expect(second.pagination).toMatchObject({ totalItems: 5, totalPages: 3 });
  });

  it('counts thirty Managua days including today', async () => {
    const { groupBy, service } = setup();
    await service.list({ page: 1, pageSize: 25 }, true);
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sale: {
            // 23:30 of the 23rd in Managua, already the 24th in UTC.
            businessDate: {
              gte: new Date('2026-11-24T00:00:00.000Z'),
              lte: new Date('2026-12-23T00:00:00.000Z'),
            },
            status: 'COMPLETED',
          },
        },
      }),
    );
  });

  it('neither queries nor ranks by sales without permission', async () => {
    const { groupBy, service } = setup();
    const { items } = await service.list({ page: 1, pageSize: 25 }, false);
    expect(groupBy).not.toHaveBeenCalled();
    expect(items.map((item) => item.code)).toEqual([
      'OUT',
      'OUT-SOLD',
      'LOW-1',
      'LOW-2',
      'LOW-SOLD',
    ]);
    expect(items.every((item) => item.unitsSoldLast30Days === null)).toBe(true);
  });
});

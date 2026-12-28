import type { DatabaseClient, Prisma } from '@sgi/database';

import {
  pageOffset,
  pageResult,
  type PageInput,
} from '../common/pagination.js';
import {
  inventoryDecimalString,
  inventoryScaledInteger,
} from '../inventory/inventory-quantity.js';

export const movementTypes = [
  'INITIAL_BALANCE',
  'LEGACY',
  'RECEIPT',
  'ADJUSTMENT',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'SALE',
  'SALE_CANCELLATION',
] as const;
export type MovementType = (typeof movementTypes)[number];

export interface MovementFilter extends PageInput {
  from?: string | undefined;
  to?: string | undefined;
  person?: string | undefined;
  warehouse?: string | undefined;
  type?: MovementType | undefined;
}

/** Prisma "contains" uses ILIKE on PostgreSQL. Treat user wildcards literally. */
export function literalSearch(value: string): string {
  return value.replace(/[\\%_]/gu, '\\$&');
}

const contains = (value: string) => ({
  contains: literalSearch(value),
  mode: 'insensitive' as const,
});
const warehouseNamed = (value: string) => ({
  OR: [{ name: contains(value) }, { code: contains(value) }],
});
const quantity = (value: { toFixed(digits: number): string }) =>
  inventoryScaledInteger(value.toFixed(4)) ?? 0n;

const managuaTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Managua',
});
/** Managua keeps UTC-6 all year. */
const managuaDay = (date: string, addDays = 0) =>
  new Date(Date.parse(`${date}T06:00:00.000Z`) + addDays * 86_400_000);

/**
 * ADR-031. Who holds what and who moved it, for the owner's assistant. Movement
 * notes stay out because they are free text.
 */
export class McpOperationsReadService {
  constructor(private readonly database: DatabaseClient) {}

  async warehouseStock(
    input: PageInput & {
      warehouse?: string | undefined;
      query?: string | undefined;
    },
  ) {
    const stocked = { product: { active: true }, quantity: { gt: 0 } };
    const where: Prisma.InventoryBalanceWhereInput = {
      quantity: { gt: 0 },
      product: {
        active: true,
        ...(input.query
          ? {
              OR: [
                { code: contains(input.query) },
                { name: contains(input.query) },
              ],
            }
          : {}),
      },
      warehouse: {
        active: true,
        ...(input.warehouse ? warehouseNamed(input.warehouse) : {}),
      },
    };
    const [warehouses, totalItems, balances] = await Promise.all([
      // Every active warehouse, so a mistyped name can be corrected.
      this.database.warehouse.findMany({
        orderBy: { name: 'asc' },
        select: {
          name: true,
          inventoryBalances: { select: { quantity: true }, where: stocked },
        },
        where: { active: true },
      }),
      this.database.inventoryBalance.count({ where }),
      this.database.inventoryBalance.findMany({
        orderBy: [{ warehouse: { name: 'asc' } }, { product: { code: 'asc' } }],
        select: {
          product: { select: { code: true, name: true } },
          quantity: true,
          warehouse: { select: { name: true } },
        },
        skip: pageOffset(input),
        take: input.pageSize,
        where,
      }),
    ]);
    return {
      warehouses: warehouses.map(({ name, inventoryBalances }) => ({
        warehouse: name,
        products: inventoryBalances.length,
        units: inventoryDecimalString(
          inventoryBalances.reduce(
            (sum, balance) => sum + quantity(balance.quantity),
            0n,
          ),
        ),
      })),
      ...pageResult(
        balances.map((balance) => ({
          warehouse: balance.warehouse.name,
          code: balance.product.code,
          name: balance.product.name,
          quantity: inventoryDecimalString(quantity(balance.quantity)),
        })),
        totalItems,
        input,
      ),
    };
  }

  async movements(input: MovementFilter, includeSales: boolean) {
    const person = input.person
      ? { displayName: contains(input.person) }
      : undefined;
    const where: Prisma.InventoryMovementWhereInput = {
      ...(input.type ? { type: input.type } : {}),
      ...(input.warehouse
        ? { warehouse: warehouseNamed(input.warehouse) }
        : {}),
      ...(input.from || input.to
        ? {
            occurredAt: {
              ...(input.from ? { gte: managuaDay(input.from) } : {}),
              ...(input.to ? { lt: managuaDay(input.to, 1) } : {}),
            },
          }
        : {}),
      ...(person
        ? {
            OR: [
              { actor: person },
              // The same seller rule as the sales analytics: an operational
              // sale without one belongs to whoever created it.
              ...(includeSales
                ? [
                    { saleItem: { sale: { seller: person } } },
                    {
                      saleItem: {
                        sale: {
                          createdBy: person,
                          origin: 'OPERATIONAL' as const,
                          sellerUserId: null,
                        },
                      },
                    },
                  ]
                : []),
            ],
          }
        : {}),
    };
    const [totals, movements] = await Promise.all([
      this.database.inventoryMovement.groupBy({
        by: ['type'],
        _count: true,
        _sum: { quantityDelta: true },
        orderBy: { type: 'asc' },
        where,
      }),
      this.database.inventoryMovement.findMany({
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        select: {
          actor: { select: { displayName: true } },
          balanceAfter: true,
          occurredAt: true,
          product: { select: { code: true, name: true } },
          quantityDelta: true,
          saleItem: {
            select: {
              lineSubtotal: true,
              sale: {
                select: {
                  createdBy: { select: { displayName: true } },
                  origin: true,
                  saleNumber: true,
                  seller: { select: { displayName: true } },
                },
              },
            },
          },
          type: true,
          warehouse: { select: { name: true } },
        },
        skip: pageOffset(input),
        take: input.pageSize,
        where,
      }),
    ]);
    const totalItems = totals.reduce((sum, row) => sum + row._count, 0);
    return {
      byType: totals.map((row) => ({
        type: row.type as MovementType,
        movements: row._count,
        units: inventoryDecimalString(
          row._sum.quantityDelta ? quantity(row._sum.quantityDelta) : 0n,
        ),
      })),
      // Only when the name matched nothing, so it can be corrected.
      people:
        person && totalItems === 0
          ? (
              await this.database.user.findMany({
                orderBy: { displayName: 'asc' },
                select: { displayName: true },
                where: { status: 'ACTIVE' },
              })
            ).map(({ displayName }) => displayName)
          : [],
      ...pageResult(
        movements.map((movement) => {
          const line = includeSales ? movement.saleItem : null;
          return {
            occurredAt: managuaTime.format(movement.occurredAt),
            type: movement.type as MovementType,
            code: movement.product.code,
            name: movement.product.name,
            warehouse: movement.warehouse.name,
            quantity: inventoryDecimalString(quantity(movement.quantityDelta)),
            balanceAfter: inventoryDecimalString(
              quantity(movement.balanceAfter),
            ),
            registeredBy: movement.actor?.displayName ?? null,
            sale: line && {
              number: line.sale.saleNumber,
              seller:
                line.sale.seller?.displayName ??
                (line.sale.origin === 'OPERATIONAL'
                  ? (line.sale.createdBy?.displayName ?? null)
                  : null),
              amount: line.lineSubtotal.toFixed(2),
            },
          };
        }),
        totalItems,
        input,
      ),
    };
  }
}

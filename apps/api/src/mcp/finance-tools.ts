import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { maximumAnalyticsDays } from '../analytics/analytics-read.service.js';
import type { McpFinanceTool } from '../integrations/integration-key.service.js';
import type { FinanceRange, FinanceReads } from './finance-reader.js';

export const financeInstructions =
  ' Finanzas: los importes están en córdobas (NIO) salvo que se indique otra moneda. Citá siempre el período consultado. Un dato nulo significa que falta permiso o información, nunca cero. Son datos privados del negocio.';

const count = z.number().int();
const amount = z.string();
const date = z.iso.date();
const page = z.number().int().min(1).max(10_000).optional();
const pageSize = z.number().int().min(1).max(31).optional();

const summarySchema = z.strictObject({
  from: date,
  to: date,
  currency: z.literal('NIO'),
  income: amount,
  expense: amount,
  net: amount,
  expensesByCategory: z.array(z.strictObject({ category: z.string(), amount })),
  sales: z
    .strictObject({
      saleCount: count,
      totalRevenue: amount.nullable(),
      averageTicket: amount.nullable(),
      grossProfit: amount.nullable(),
      marginRatio: z.string().nullable(),
      marginCoverage: z.strictObject({
        coveredLines: count,
        totalLines: count,
      }),
      byChannel: z.array(
        z.strictObject({
          channel: z.string(),
          saleCount: count,
          revenue: amount.nullable(),
        }),
      ),
      topProducts: z.array(
        z.strictObject({
          code: z.string(),
          name: z.string(),
          unitsSold: z.string(),
          revenue: amount.nullable(),
        }),
      ),
    })
    .nullable(),
});

const cashSchema = z.strictObject({
  openedAt: z.string().nullable(),
  availableNio: amount.nullable(),
  freeNio: amount.nullable(),
  byCurrency: z.array(
    z.strictObject({
      currency: z.enum(['NIO', 'USD']),
      available: amount,
      debt: amount,
    }),
  ),
  exchangeRate: z
    .strictObject({
      value: z.string(),
      occurredAt: z.string(),
      source: z.enum(['MANUAL', 'PAYMENT']),
    })
    .nullable(),
  unallocated: z.strictObject({ financeEntries: count, saleReceipts: count }),
  pendingAdjustments: count,
  receivables: z
    .strictObject({
      saleCount: count,
      total: amount,
      oldestDate: date.nullable(),
    })
    .nullable(),
});

const closingsSchema = z.strictObject({
  currency: z.literal('NIO'),
  items: z.array(
    z.strictObject({
      businessDate: date,
      status: z.enum(['CLOSED', 'REOPENED']),
      systemSales: amount,
      realCash: amount,
      realDigital: amount,
      difference: amount,
      balanced: z.boolean(),
      inTransitSaleCount: count,
    }),
  ),
  pagination: z.strictObject({
    page: count,
    pageSize: count,
    totalItems: count,
    totalPages: count,
  }),
});

function invalidRange({ from, to }: FinanceRange): boolean {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  return !(days >= 1 && days <= maximumAnalyticsDays);
}

type Respond = <T extends Record<string, unknown>>(
  tool: McpFinanceTool,
  page: number,
  load: () => Promise<T>,
  itemCount: (data: T) => number,
) => Promise<{
  isError?: true;
  structuredContent?: T;
  content: { type: 'text'; text: string }[];
}>;

/** Only the tools the key owner may use are offered. */
export function registerFinanceTools(
  server: McpServer,
  reads: FinanceReads,
  respond: Respond,
  annotations: Record<string, boolean>,
): void {
  server.registerTool(
    'get_financial_summary',
    {
      description:
        'Resumí ingresos, gastos y resultado entre dos fechas inclusivas de Managua, de hasta 366 días. income incluye las ventas completadas, así que no lo sumes a sales.totalRevenue. net es ingresos menos gastos registrados y no descuenta el costo de la mercadería. grossProfit es venta menos costo solo en las líneas con costo confiable: citá marginCoverage. Para comparar períodos, consultá cada uno.',
      annotations,
      inputSchema: z.strictObject({ from: date, to: date }),
      outputSchema: summarySchema,
    },
    async (range) =>
      invalidRange(range)
        ? {
            isError: true as const,
            content: [
              {
                type: 'text' as const,
                text: 'El rango debe ir de la fecha menor a la mayor y cubrir hasta 366 días.',
              },
            ],
          }
        : respond(
            'get_financial_summary',
            1,
            async () => summarySchema.parse(await reads.summary(range)),
            (data) => data.sales?.saleCount ?? 0,
          ),
  );

  const { cashPosition, closings } = reads;
  if (cashPosition)
    server.registerTool(
      'get_cash_position',
      {
        description:
          'Consultá el dinero de hoy. availableNio suma efectivo y bancos; freeNio descuenta la deuda de tarjetas. unallocated cuenta gastos y cobros aún sin cuenta de Tesorería: si no es cero, avisá que el saldo puede estar incompleto. receivables son ventas completadas con pago pendiente y no forman parte del dinero disponible.',
        annotations,
        inputSchema: z.strictObject({}),
        outputSchema: cashSchema,
      },
      () =>
        respond(
          'get_cash_position',
          1,
          async () => cashSchema.parse(await cashPosition()),
          () => 1,
        ),
    );
  if (closings)
    server.registerTool(
      'get_daily_closings',
      {
        description:
          'Listá los cierres diarios, del más reciente al más antiguo. difference negativa significa que el dinero contado fue menor que las ventas del sistema. REOPENED es un cierre reabierto y sus cifras no son definitivas.',
        annotations,
        inputSchema: z.strictObject({
          from: date.optional(),
          to: date.optional(),
          page,
          pageSize,
        }),
        outputSchema: closingsSchema,
      },
      ({ from, to, page: number = 1, pageSize: size = 10 }) =>
        respond(
          'get_daily_closings',
          number,
          async () =>
            closingsSchema.parse(
              await closings({
                ...(from ? { from } : {}),
                ...(to ? { to } : {}),
                page: number,
                pageSize: size,
              }),
            ),
          (data) => data.items.length,
        ),
    );
}

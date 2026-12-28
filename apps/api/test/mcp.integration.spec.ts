import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { runBootstrap } from '../../../packages/database/src/bootstrap/run-bootstrap.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';
import { EffectivePermissionsService } from '../src/auth/application/effective-permissions.service.js';
import { createApplication } from '../src/bootstrap.js';
import { appConfig } from '../src/config/app.config.js';
import { IntegrationKeyService } from '../src/integrations/integration-key.service.js';
import { TreasuryService } from '../src/treasury/treasury.service.js';
import { chatGptPilotTests } from './chatgpt-pilot.js';

const endpoint = '/api/v1/mcp';
const list = { jsonrpc: '2.0', method: 'tools/list', id: 1 };

describe.sequential(
  'MCP catalog with assistant keys over Streamable HTTP',
  () => {
    let isolated: Awaited<ReturnType<typeof createIntegrationDatabase>>;
    let db: DatabaseClient;
    let app: Awaited<ReturnType<typeof createApplication>>;
    let keys: IntegrationKeyService;
    let owner: string;
    let keyId: string;
    let token: string;
    let url: URL;
    const client = new Client({ name: 'sgi-test', version: '1.0.0' });

    const post = (bearer = token) =>
      request(app.getHttpServer())
        .post(endpoint)
        .set('Host', url.host)
        .set('Accept', 'application/json, text/event-stream')
        .set('Authorization', 'Bearer ' + bearer);

    beforeAll(async () => {
      const source = process.env.DATABASE_URL;
      if (
        !source ||
        !/^\/sgi_integration_\d+_[a-f0-9]+$/u.test(new URL(source).pathname)
      )
        throw new Error('Expected an isolated integration database.');
      isolated = await createIntegrationDatabase(new URL(source));
      vi.stubEnv('DATABASE_URL', isolated.databaseUrl);
      vi.stubEnv('INTEGRATION_KEYS_ENABLED', 'true');
      vi.stubEnv('MCP_CHATGPT_ENABLED', 'false');
      vi.stubEnv('API_PUBLIC_URL', 'http://127.0.0.1:3001');
      vi.stubEnv('TRUST_PROXY_HOPS', '0');
      vi.stubEnv('LOG_LEVEL', 'silent');
      db = createDatabaseClient(isolated.databaseUrl);
      await runBootstrap(db);
      const user = await db.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      });
      owner = user.id;
      const activatedAt = new Date(Date.now() - 86_400_000);
      await db.user.update({
        where: { id: owner },
        data: {
          activatedAt,
          status: 'ACTIVE',
          passwordCredential: {
            create: {
              passwordHash: 'synthetic',
              createdAt: activatedAt,
              passwordChangedAt: activatedAt,
            },
          },
        },
      });
      const warehouses = await db.warehouse.findMany({
        take: 2,
        orderBy: { code: 'asc' },
      });
      const product = async (code: string, quantity: string, active = true) =>
        db.product.create({
          data: {
            code,
            name: 'Camiseta ' + code,
            active,
            description: 'Texto privado que nunca debe enviarse.',
            inventoryBalances: {
              create: {
                warehouseId: warehouses[0]!.id,
                quantity,
                currentUnitCost: '171.35',
                currentUnitPrice: '300.00',
              },
            },
          },
        });
      const mixed = await product('MCP-1', '2.25');
      await db.inventoryBalance.create({
        data: {
          productId: mixed.id,
          warehouseId: warehouses[1]!.id,
          quantity: '1.5',
          currentUnitPrice: '301.00',
        },
      });
      await product('MCP-10', '5');
      await product('EMPTY', '0');
      await product('HIDDEN', '2', false);
      const initial = await db.inventoryBalance.findMany({
        where: { quantity: { gt: 0 } },
      });
      await db.inventoryMovement.createMany({
        data: initial.map(({ warehouseId, productId, quantity }) => ({
          warehouseId,
          productId,
          type: 'INITIAL_BALANCE' as const,
          sourceType: 'MCP_TEST',
          balanceBefore: '0',
          balanceAfter: quantity,
          quantityDelta: quantity,
          occurredAt: new Date(),
        })),
      });
      keys = new IntegrationKeyService(
        db,
        appConfig(),
        new EffectivePermissionsService(db),
      );
      const issued = await keys.create(owner, {
        name: 'Synthetic MCP',
        expiresInDays: 1,
        scope: 'mcp.catalog.read',
      });
      token = issued.secret;
      keyId = issued.key.id;
      vi.stubEnv('MCP_KEYS_ENABLED', 'true');
      app = await createApplication();
      await app.listen(0, '127.0.0.1');
      url = new URL(endpoint, await app.getUrl());
      // The OS selects the port. Keep the exact Host check on the test listener.
      app.get<ReturnType<typeof appConfig>>(appConfig.KEY).expectedHost =
        url.host;
      await client.connect(
        new StreamableHTTPClientTransport(url, {
          requestInit: { headers: { Authorization: 'Bearer ' + token } },
        }),
      );
    }, 120_000);

    afterAll(async () => {
      await client.close();
      if (app) await app.close();
      if (db) await db.$disconnect();
      if (isolated) await isolated.dispose();
      vi.unstubAllEnvs();
    }, 60_000);

    it('discovers only the four read-only tools with a real SDK client', async () => {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual([
        'get_available_products',
        'get_restock_candidates',
        'get_stock',
        'search_products',
      ]);
      expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
    });

    it('projects safe consolidated quantities, prices and audit metadata even on page two', async () => {
      const stock = await client.callTool({
        name: 'get_stock',
        arguments: { code: 'MCP-1' },
      });
      expect(stock.structuredContent).toEqual({
        items: [
          {
            code: 'MCP-1',
            name: 'Camiseta MCP-1',
            totalQuantity: '3.75',
            unitPrice: null,
            priceIssue: 'MIXED',
          },
        ],
        pagination: { page: 1, pageSize: 1, totalItems: 1, totalPages: 1 },
      });
      const result = await client.callTool({
        name: 'search_products',
        arguments: {
          query: 'camiseta',
          page: 2,
          pageSize: 1,
        },
      });
      expect(result.structuredContent).toMatchObject({
        items: [{ code: 'MCP-10', unitPrice: '300.00', priceIssue: null }],
        pagination: { page: 2, totalItems: 2 },
      });
      const available = await client.callTool({
        name: 'get_available_products',
        arguments: {},
      });
      expect(available.structuredContent).toMatchObject({
        pagination: { totalItems: 2 },
      });
      expect(JSON.stringify([stock, result, available])).not.toMatch(
        /171\.35|warehouse|cost|privado|HIDDEN|EMPTY/iu,
      );
      const events = await db.auditLog.findMany({
        where: { entityId: keyId, action: 'INTEGRATION_MCP_CATALOG_READ' },
      });
      expect(events).toHaveLength(3);
      expect(events).toContainEqual(
        expect.objectContaining({
          actorUserId: owner,
          metadata: { tool: 'search_products', page: 2, itemCount: 1 },
        }),
      );
      expect(JSON.stringify(events)).not.toContain(token);
      expect(JSON.stringify(events)).not.toMatch(/camiseta|MCP-10/iu);
    });

    it('does not substitute a partial match, a hidden product or a wildcard', async () => {
      for (const code of ['MCP', 'HIDDEN', 'EMPTY']) {
        const result = await client.callTool({
          name: 'get_stock',
          arguments: { code },
        });
        expect(result.structuredContent).toMatchObject({ items: [] });
      }
      const result = await client.callTool({
        name: 'search_products',
        arguments: { query: '%' },
      });
      expect(result.structuredContent).toMatchObject({ items: [] });
    });

    it('rejects invalid requests without executing a read', async () => {
      const count = () => db.auditLog.count({ where: { entityId: keyId } });
      const before = await count();
      for (const args of [
        { query: ' ' },
        { query: 'MCP', pageSize: 26 },
        { query: 'MCP', includeCost: true },
      ]) {
        const result = await client.callTool({
          name: 'search_products',
          arguments: args,
        });
        expect(result.isError).toBe(true);
      }
      await post().send([list, list]).expect(400);
      expect(await count()).toBe(before);
    });

    it('blocks unauthenticated and browser requests and keys issued for another use', async () => {
      await post().unset('Authorization').send(list).expect(401);
      await post().set('Origin', 'https://example.org').send(list).expect(403);
      await post().set('Cookie', 'sgi_session=invalid').send(list).expect(403);
      await post().set('Host', 'example.org').send(list).expect(403);
      const other = await keys.create(owner, {
        name: 'Other',
        expiresInDays: 1,
      });
      await post(other.secret).send(list).expect(403);
      const bot = await keys.create(owner, {
        name: 'Bot',
        expiresInDays: 1,
        marketplaceBotInstanceKey: randomUUID(),
      });
      await post(bot.secret).send(list).expect(403);
      // The assistant key is equally useless outside MCP.
      await request(app.getHttpServer())
        .get('/api/v1/integrations/catalog')
        .set('Host', url.host)
        .set('Authorization', 'Bearer ' + token)
        .expect(403);
    });

    it('tells authenticated clients that no event stream or session is offered', async () => {
      for (const method of ['get', 'delete'] as const) {
        const send = (bearer: string) =>
          request(app.getHttpServer())
            [method](endpoint)
            .set('Host', url.host)
            .set('Authorization', 'Bearer ' + bearer);
        await send(token).expect(405).expect('Allow', 'POST');
        await send('A'.repeat(43)).expect(401);
      }
    });

    it('gives each assistant its own identity, limit and revocation', async () => {
      const assistant = async (name: string) =>
        keys.create(owner, {
          name,
          expiresInDays: 1,
          scope: 'mcp.catalog.read',
        });
      const [codex, gemini] = [
        await assistant('Codex'),
        await assistant('Gemini'),
      ];
      const read = {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_stock', arguments: { code: 'MCP-10' } },
      };
      await post(codex.secret).send(read).expect(200);
      await post(gemini.secret).send(read).expect(200);
      for (const { key } of [codex, gemini])
        expect(
          await db.auditLog.count({
            where: { entityId: key.id, action: 'INTEGRATION_MCP_CATALOG_READ' },
          }),
        ).toBe(1);
      await db.integrationRateLimitWindow.update({
        where: { keyId: codex.key.id },
        data: { requestCount: 60 },
      });
      await post(codex.secret).send(read).expect(429);
      await keys.revoke(owner, codex.key.id);
      await post(codex.secret).send(read).expect(401);
      await post(gemini.secret).send(read).expect(200);
      await db.integrationKey.update({
        where: { id: gemini.key.id },
        data: {
          createdAt: new Date(Date.now() - 2_000),
          expiresAt: new Date(Date.now() - 1_000),
        },
      });
      await post(gemini.secret).send(read).expect(401);
    });

    it('never issues or stores a key with more than one use', async () => {
      await expect(
        keys.create(owner, {
          name: 'Both',
          expiresInDays: 1,
          scope: 'mcp.catalog.read',
          marketplaceBotInstanceKey: randomUUID(),
        }),
      ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
      for (const scopes of [
        ['inventory.read', 'mcp.catalog.read'],
        ['mcp.catalog.read', 'mcp.finance.read'],
        ['marketplace-bot.sync'],
        ['mcp.catalog.write'],
        [],
      ])
        await expect(
          db.integrationKey.update({ where: { id: keyId }, data: { scopes } }),
        ).rejects.toThrow(/integration_keys_purpose_check/u);
    });

    chatGptPilotTests(() => ({
      db,
      owner,
      localApp: app,
      localUrl: url,
      localKey: token,
    }));

    it('lists what to restock with units sold only while the owner may read sales', async () => {
      const { id: warehouseId } = await db.warehouse.findFirstOrThrow({
        orderBy: { code: 'asc' },
      });
      const product = (code: string, quantity?: string) =>
        db.product.create({
          data: {
            code,
            name: 'Reposición ' + code,
            minimumStock: '2',
            ...(quantity === undefined
              ? {}
              : {
                  inventoryBalances: {
                    create: {
                      warehouseId,
                      quantity,
                      currentUnitCost: '171.35',
                    },
                  },
                }),
          },
        });
      const sold = await product('RESTOCK-SOLD', '0');
      await product('RESTOCK-LOW', '2');
      await product('RESTOCK-NEVER');
      const managua = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Managua',
      }).format(new Date());
      const sell = (
        daysAgo: number,
        quantity: string,
        status: 'COMPLETED' | 'IN_TRANSIT' = 'COMPLETED',
      ) =>
        db.$transaction(async (transaction) => {
          const occurredAt = new Date();
          const businessDate = new Date(managua + 'T00:00:00.000Z');
          businessDate.setUTCDate(businessDate.getUTCDate() - daysAgo);
          const hash = () => randomUUID().replaceAll('-', '').repeat(2);
          const sale = await transaction.sale.create({
            data: {
              businessDate,
              completedAt: status === 'COMPLETED' ? occurredAt : null,
              createdByUserId: owner,
              currencyCode: 'NIO',
              idempotencyKeyHash: hash(),
              requestHash: hash(),
              items: {
                create: {
                  lineSubtotal: '10.00',
                  productId: sold.id,
                  quantity,
                  unitCostSnapshot: '171.35',
                  unitPriceSnapshot: '10.00',
                  warehouseId,
                },
              },
              origin: 'OPERATIONAL',
              paymentStatus: 'PENDING',
              shippingAmount: '0.00',
              status,
              subtotal: '10.00',
              total: '10.00',
            },
            select: { items: { select: { id: true } } },
          });
          await transaction.inventoryMovement.create({
            data: {
              actorUserId: owner,
              balanceAfter: '0',
              balanceBefore: quantity,
              occurredAt,
              productId: sold.id,
              quantityDelta: '-' + quantity,
              saleItemId: sale.items[0]!.id,
              sourceType: 'SALE',
              type: 'SALE',
              warehouseId,
            },
          });
        });
      await sell(0, '1');
      await sell(29, '2');
      await sell(30, '4');
      await sell(0, '8', 'IN_TRANSIT');

      const read = async (args = {}) =>
        client.callTool({ name: 'get_restock_candidates', arguments: args });
      const result = await read();
      const empty = {
        code: 'EMPTY',
        name: 'Camiseta EMPTY',
        status: 'OUT',
        totalQuantity: '0',
        minimumStock: '0',
        unitsSoldLast30Days: '0',
      };
      expect(result.structuredContent).toEqual({
        items: [
          {
            code: 'RESTOCK-SOLD',
            name: 'Reposición RESTOCK-SOLD',
            status: 'OUT',
            totalQuantity: '0',
            minimumStock: '2',
            unitsSoldLast30Days: '3',
          },
          empty,
          {
            code: 'RESTOCK-LOW',
            name: 'Reposición RESTOCK-LOW',
            status: 'LOW',
            totalQuantity: '2',
            minimumStock: '2',
            unitsSoldLast30Days: '0',
          },
        ],
        pagination: { page: 1, pageSize: 25, totalItems: 3, totalPages: 1 },
      });
      expect(JSON.stringify(result)).not.toMatch(/171\.35|10\.00|HIDDEN/u);
      expect(
        (await read({ status: 'NEVER_STOCKED' })).structuredContent,
      ).toMatchObject({ items: [{ code: 'RESTOCK-NEVER' }] });
      expect((await read({ status: 'ALL' })).isError).toBe(true);
      expect(
        await db.auditLog.findFirst({
          orderBy: { occurredAt: 'desc' },
          where: { entityId: keyId, action: 'INTEGRATION_MCP_CATALOG_READ' },
        }),
      ).toMatchObject({
        metadata: { tool: 'get_restock_candidates', page: 1, itemCount: 1 },
      });

      const permission = await db.permission.findUniqueOrThrow({
        where: { code: 'sales.read' },
      });
      const denied = await db.userPermission.create({
        data: { userId: owner, permissionId: permission.id, effect: 'DENY' },
      });
      expect((await read()).structuredContent).toMatchObject({
        items: [
          { ...empty, unitsSoldLast30Days: null },
          { code: 'RESTOCK-SOLD', unitsSoldLast30Days: null },
          { code: 'RESTOCK-LOW', unitsSoldLast30Days: null },
        ],
      });
      await db.userPermission.update({
        where: { id: denied.id },
        data: { revokedAt: new Date() },
      });
    });

    it('offers finances only to a finance key, without people, accounts or notes', async () => {
      const permission = async (code: string) =>
        (await db.permission.findUniqueOrThrow({ where: { code } })).id;
      for (const code of ['treasury.read', 'treasury.manage', 'closings.read'])
        await db.userPermission.create({
          data: {
            userId: owner,
            permissionId: await permission(code),
            effect: 'GRANT',
          },
        });
      const managua = (daysAgo = 0) =>
        new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Managua',
        }).format(new Date(Date.now() - daysAgo * 86_400_000));
      const hash = () => randomUUID().replaceAll('-', '').repeat(2);
      const today = new Date(managua() + 'T00:00:00.000Z');
      for (const [name, amount] of [
        ['Publicidad', '30.00'],
        ['Transporte', '45.50'],
      ] as const) {
        const category = await db.financialCategory.create({
          data: {
            code: 'MCP_' + name.toUpperCase(),
            name,
            entryType: 'EXPENSE',
          },
        });
        await db.financialEntry.create({
          data: {
            amount,
            businessDate: today,
            categoryId: category.id,
            createdByUserId: owner,
            description: 'Nota privada',
            entryType: 'EXPENSE',
            idempotencyKeyHash: hash(),
            origin: 'OPERATIONAL',
            requestHash: hash(),
            responsibleUserId: owner,
          },
        });
      }
      const closing = await db.dailyClosing.create({
        data: {
          origin: 'OPERATIONAL',
          status: 'CLOSED',
          businessDate: today,
          realCash: '9.00',
          realDigital: '0',
          systemSales: '10.00',
          difference: '-1.00',
          toleranceApplied: '0.50',
          balanced: false,
          closedByUserId: owner,
          closedAt: new Date(),
          observations: 'Nota privada',
          idempotencyKeyHash: hash(),
          requestHash: hash(),
        },
      });
      const treasury = app.get(TreasuryService);
      await treasury.createAccount(owner, randomUUID(), {
        name: 'Banco Reservado',
        kind: 'BANK',
        currencies: ['NIO'],
        holderUserId: owner,
      });
      await treasury.createAccount(owner, randomUUID(), {
        name: 'Tarjeta Reservada',
        kind: 'CARD',
        currencies: ['NIO'],
      });
      const { accounts } = await treasury.overview();
      await treasury.open(owner, randomUUID(), {
        closingId: closing.id,
        balances: accounts.flatMap(({ kind, pockets }) =>
          pockets.map(({ id }) => ({
            pocketId: id,
            amount: kind === 'BANK' ? '1000' : '400',
          })),
        ),
      });

      const issued = await keys.create(owner, {
        name: 'Finanzas',
        expiresInDays: 1,
        scope: 'mcp.finance.read',
      });
      const finance = new Client({ name: 'sgi-finance', version: '1.0.0' });
      const connect = () =>
        finance.connect(
          new StreamableHTTPClientTransport(url, {
            requestInit: {
              headers: { Authorization: 'Bearer ' + issued.secret },
            },
          }),
        );
      const names = async (from: Client) =>
        (await from.listTools()).tools.map((tool) => tool.name).sort();
      const catalogTools = [
        'get_available_products',
        'get_restock_candidates',
        'get_stock',
        'search_products',
      ];
      await connect();
      try {
        expect(await names(client)).toEqual(catalogTools);
        await expect(
          client.callTool({ name: 'get_cash_position', arguments: {} }),
        ).rejects.toThrow(/not found/u);
        expect(await names(finance)).toEqual(
          [
            ...catalogTools,
            'get_cash_position',
            'get_daily_closings',
            'get_financial_summary',
            'get_inventory_movements',
            'get_seller_sales',
            'get_warehouse_stock',
          ].sort(),
        );
        const range = { from: managua(29), to: managua() };
        const summary = await finance.callTool({
          name: 'get_financial_summary',
          arguments: range,
        });
        expect(summary.structuredContent).toEqual({
          ...range,
          currency: 'NIO',
          income: '20.00',
          expense: '75.50',
          net: '-55.50',
          expensesByCategory: [
            { category: 'Transporte', amount: '45.50' },
            { category: 'Publicidad', amount: '30.00' },
          ],
          sales: {
            saleCount: 2,
            totalRevenue: '20.00',
            averageTicket: '10.00',
            grossProfit: '-494.05',
            marginRatio: '-24.7025',
            marginCoverage: { coveredLines: 2, totalLines: 2 },
            byChannel: [
              { channel: 'No especificado', saleCount: 2, revenue: '20.00' },
            ],
            topProducts: [
              {
                code: 'RESTOCK-SOLD',
                name: 'Reposición RESTOCK-SOLD',
                unitsSold: '3',
                revenue: '20.00',
              },
            ],
          },
        });
        const cash = await finance.callTool({
          name: 'get_cash_position',
          arguments: {},
        });
        expect(cash.structuredContent).toMatchObject({
          availableNio: '1000.00',
          freeNio: '600.00',
          pendingAdjustments: 0,
          receivables: { saleCount: 3, total: '30.00' },
        });
        const closings = await finance.callTool({
          name: 'get_daily_closings',
          arguments: {},
        });
        expect(closings.structuredContent).toMatchObject({
          items: [
            {
              businessDate: managua(),
              difference: '-1.00',
              balanced: false,
              realCash: '9.00',
            },
          ],
          pagination: { totalItems: 1 },
        });
        expect(JSON.stringify([summary, cash, closings])).not.toMatch(
          /privada|Reservad|Dylan|holder|userId|171\.35/iu,
        );
        expect(
          await db.auditLog.count({
            where: {
              entityId: issued.key.id,
              action: 'INTEGRATION_MCP_FINANCE_READ',
            },
          }),
        ).toBe(3);
        for (const args of [
          { from: managua(), to: managua(1) },
          { from: '2020-01-01', to: managua() },
          { from: '2026-02-30', to: managua() },
        ])
          expect(
            (
              await finance.callTool({
                name: 'get_financial_summary',
                arguments: args,
              })
            ).isError,
          ).toBe(true);

        const deny = async (code: string) => {
          const permissionId = await permission(code);
          await db.userPermission.updateMany({
            where: { userId: owner, permissionId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return db.userPermission.create({
            data: { userId: owner, permissionId, effect: 'DENY' },
          });
        };
        const denied = [
          await deny('sales.read'),
          await deny('treasury.read'),
          await deny('closings.read'),
        ];
        expect(await names(finance)).toEqual(
          [
            ...catalogTools,
            'get_financial_summary',
            'get_inventory_movements',
            'get_warehouse_stock',
          ].sort(),
        );
        expect(
          (
            await finance.callTool({
              name: 'get_financial_summary',
              arguments: range,
            })
          ).structuredContent,
        ).toMatchObject({ income: '20.00', sales: null });
        denied.push(await deny('finances.read'));
        await post(issued.secret).send(list).expect(403);
        await post().send(list).expect(200);
        await expect(
          keys.create(owner, {
            name: 'Denied',
            expiresInDays: 1,
            scope: 'mcp.finance.read',
          }),
        ).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
        await db.userPermission.updateMany({
          where: { id: { in: denied.map(({ id }) => id) } },
          data: { revokedAt: new Date() },
        });
        // Useless outside MCP, like every assistant key.
        await request(app.getHttpServer())
          .get('/api/v1/integrations/catalog')
          .set('Host', url.host)
          .set('Authorization', 'Bearer ' + issued.secret)
          .expect(403);
      } finally {
        await finance.close();
      }
    });

    it('shows the owner what each warehouse holds and what each person sold and moved', async () => {
      const [north, south] = await Promise.all(
        ['Bodega Norte', 'Bodega 100%'].map((name, index) =>
          db.warehouse.create({ data: { code: 'TEAM-' + index, name } }),
        ),
      );
      const seller = await db.user.create({
        data: {
          activatedAt: new Date(),
          displayName: 'Marta Vendedora',
          loginIdentifier: 'marta-' + randomUUID(),
          status: 'ACTIVE',
        },
      });
      const item = await db.product.create({
        data: {
          code: 'TEAM-1',
          name: 'Producto de equipo',
          inventoryBalances: {
            create: [
              { warehouseId: north!.id, quantity: '7' },
              { warehouseId: south!.id, quantity: '2.5' },
            ],
          },
        },
      });
      await db.product.create({
        data: {
          active: false,
          code: 'TEAM-HIDDEN',
          name: 'Inactivo',
          inventoryBalances: {
            create: { warehouseId: north!.id, quantity: '4' },
          },
        },
      });
      const hash = () => randomUUID().replaceAll('-', '').repeat(2);
      // 23:30 in Managua on the 9th, already the 10th in UTC.
      const occurredAt = new Date('2025-03-10T05:30:00.000Z');
      await db.$transaction(async (transaction) => {
        const sale = await transaction.sale.create({
          data: {
            businessDate: new Date('2025-03-09T00:00:00.000Z'),
            completedAt: occurredAt,
            createdByUserId: owner,
            currencyCode: 'NIO',
            idempotencyKeyHash: hash(),
            requestHash: hash(),
            items: {
              create: {
                lineSubtotal: '600.00',
                productId: item.id,
                quantity: '2',
                unitCostSnapshot: '171.35',
                unitPriceSnapshot: '300.00',
                warehouseId: north!.id,
              },
            },
            origin: 'OPERATIONAL',
            paymentStatus: 'PENDING',
            sellerUserId: seller.id,
            shippingAmount: '0.00',
            status: 'COMPLETED',
            subtotal: '600.00',
            total: '600.00',
          },
          select: { items: { select: { id: true } }, saleNumber: true },
        });
        await transaction.inventoryMovement.create({
          data: {
            actorUserId: owner,
            balanceAfter: '7',
            balanceBefore: '9',
            observation: 'Nota privada',
            occurredAt,
            productId: item.id,
            quantityDelta: '-2',
            saleItemId: sale.items[0]!.id,
            sourceType: 'SALE',
            type: 'SALE',
            warehouseId: north!.id,
          },
        });
        await transaction.inventoryMovement.create({
          data: {
            actorUserId: seller.id,
            balanceAfter: '2.5',
            balanceBefore: '0',
            occurredAt: new Date('2025-03-08T18:00:00.000Z'),
            productId: item.id,
            quantityDelta: '2.5',
            sourceType: 'MCP_TEST',
            type: 'INITIAL_BALANCE',
            warehouseId: south!.id,
          },
        });
      });

      const issued = await keys.create(owner, {
        name: 'Equipo',
        expiresInDays: 1,
        scope: 'mcp.finance.read',
      });
      const team = new Client({ name: 'sgi-team', version: '1.0.0' });
      await team.connect(
        new StreamableHTTPClientTransport(url, {
          requestInit: {
            headers: { Authorization: 'Bearer ' + issued.secret },
          },
        }),
      );
      const call = (name: string, args: Record<string, unknown> = {}) =>
        team.callTool({ name, arguments: args });
      try {
        const stock = await call('get_warehouse_stock', {
          warehouse: 'bodega norte',
        });
        expect(stock.structuredContent).toMatchObject({
          items: [
            {
              warehouse: 'Bodega Norte',
              code: 'TEAM-1',
              name: 'Producto de equipo',
              quantity: '7',
            },
          ],
          pagination: { totalItems: 1 },
        });
        expect(
          (stock.structuredContent as { warehouses: unknown[] }).warehouses,
        ).toEqual(
          expect.arrayContaining([
            { warehouse: 'Bodega Norte', products: 1, units: '7' },
            { warehouse: 'Bodega 100%', products: 1, units: '2.5' },
          ]),
        );
        expect(
          (await call('get_warehouse_stock', { warehouse: '%' }))
            .structuredContent,
        ).toMatchObject({ items: [{ warehouse: 'Bodega 100%' }] });
        expect(
          (await call('get_warehouse_stock', { query: 'TEAM-1' }))
            .structuredContent,
        ).toMatchObject({ pagination: { totalItems: 2 } });

        const march = { from: '2025-03-01', to: '2025-03-09' };
        expect(
          (await call('get_seller_sales', march)).structuredContent,
        ).toEqual({
          ...march,
          currency: 'NIO',
          saleCount: 1,
          totalRevenue: '600.00',
          sellers: [
            {
              seller: 'Marta Vendedora',
              saleCount: 1,
              unitsSold: '2',
              revenue: '600.00',
              averageTicket: '600.00',
            },
          ],
        });

        const moved = await call('get_inventory_movements', {
          ...march,
          person: 'marta',
        });
        expect(moved.structuredContent).toEqual({
          byType: expect.arrayContaining([
            { type: 'SALE', movements: 1, units: '-2' },
            { type: 'INITIAL_BALANCE', movements: 1, units: '2.5' },
          ]),
          people: [],
          items: [
            {
              occurredAt: '2025-03-09 23:30',
              type: 'SALE',
              code: 'TEAM-1',
              name: 'Producto de equipo',
              warehouse: 'Bodega Norte',
              quantity: '-2',
              balanceAfter: '7',
              registeredBy: 'Dylan',
              sale: {
                number: expect.stringMatching(/^VTA-/u),
                seller: 'Marta Vendedora',
                amount: '600.00',
              },
            },
            expect.objectContaining({
              occurredAt: '2025-03-08 12:00',
              registeredBy: 'Marta Vendedora',
              sale: null,
            }),
          ],
          pagination: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
        });
        expect(JSON.stringify([stock, moved])).not.toMatch(
          /privada|171\.35|HIDDEN|loginIdentifier|marta-/u,
        );
        const paged = await call('get_inventory_movements', {
          ...march,
          pageSize: 1,
          page: 2,
        });
        expect(paged.structuredContent).toMatchObject({
          items: [{ type: 'INITIAL_BALANCE' }],
          pagination: { totalItems: 2, totalPages: 2 },
        });
        expect(
          (await call('get_inventory_movements', { person: 'nadie' }))
            .structuredContent,
        ).toMatchObject({
          items: [],
          people: expect.arrayContaining(['Marta Vendedora']),
        });

        const denied = await db.userPermission.create({
          data: {
            userId: owner,
            permissionId: (
              await db.permission.findUniqueOrThrow({
                where: { code: 'sales.read' },
              })
            ).id,
            effect: 'DENY',
          },
        });
        const { structuredContent } = await call('get_inventory_movements', {
          ...march,
          person: 'marta',
        });
        expect(structuredContent).toMatchObject({
          items: [{ registeredBy: 'Marta Vendedora' }],
          pagination: { totalItems: 1 },
        });
        await expect(call('get_seller_sales', march)).rejects.toThrow(
          /not found/u,
        );
        await db.userPermission.update({
          where: { id: denied.id },
          data: { revokedAt: new Date() },
        });
      } finally {
        await team.close();
      }
    });

    it('rechecks DENY and revocation on every request of an already connected client', async () => {
      const permission = await db.permission.findUniqueOrThrow({
        where: { code: 'inventory.read' },
      });
      const denied = await db.userPermission.create({
        data: { userId: owner, permissionId: permission.id, effect: 'DENY' },
      });
      await post().send(list).expect(403);
      await db.userPermission.update({
        where: { id: denied.id },
        data: { revokedAt: new Date() },
      });
      await post()
        .send(list)
        .expect(200)
        .expect('Cache-Control', /no-store/u);
      await keys.revoke(owner, keyId);
      await post().send(list).expect(401);
    });
  },
);

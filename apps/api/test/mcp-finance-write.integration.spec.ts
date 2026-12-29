import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { runBootstrap } from '../../../packages/database/src/bootstrap/run-bootstrap.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';
import { createApplication } from '../src/bootstrap.js';
import { appConfig } from '../src/config/app.config.js';
import { FinanceReadService } from '../src/finances/finance-read.service.js';
import { prepareFinancialCatalogs } from '../src/finances/prepare-financial-catalogs.js';
import { IntegrationKeyService } from '../src/integrations/integration-key.service.js';
import { CreateSaleService } from '../src/sales/create-sale.service.js';
import { SaleLifecycleService } from '../src/sales/sale-lifecycle.service.js';
import { TreasuryService } from '../src/treasury/treasury.service.js';

interface Written {
  status: string;
  eventId: string | null;
  financialEntryId: string | null;
  kind: string;
  accounts: {
    pocketId: string | null;
    change: string;
    balanceBefore: string | null;
    balanceAfter: string;
    balanceIfApproved: string | null;
  }[];
  result: {
    netNio: string;
    exchangeDifferenceNio: string | null;
    category: string | null;
  };
  warnings: string[];
}

const lists = [
  'list_finance_categories',
  'list_treasury_accounts',
  'list_treasury_activity',
];
const writes = [
  'assign_expense_account',
  'assign_sale_receipt',
  'create_treasury_account',
  'record_card_movement',
  'record_expense',
  'request_adjustment',
];

describe.sequential('ADR-032 finance writes over MCP', () => {
  let isolated: Awaited<ReturnType<typeof createIntegrationDatabase>>;
  let db: DatabaseClient;
  let app: Awaited<ReturnType<typeof createApplication>>;
  let keys: IntegrationKeyService;
  let treasury: TreasuryService;
  let url: URL;
  let owner: string;
  let partner: string;
  let keyId: string;
  let assistant: Client;
  let bank: string;
  let cardNio: string;
  let cardUsd: string;
  let software: string;
  const clients: Client[] = [];

  const connect = async (secret: string) => {
    const client = new Client({ name: 'sgi-write', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: 'Bearer ' + secret } },
      }),
    );
    clients.push(client);
    return client;
  };
  const issue = (
    scope: 'mcp.catalog.read' | 'mcp.finance.read' | 'mcp.finance.write',
  ) => keys.create(owner, { name: scope, expiresInDays: 1, scope });
  const names = async (client: Client) =>
    (await client.listTools()).tools.map((tool) => tool.name).sort();
  const call = async (
    name: string,
    args: Record<string, unknown>,
    client = assistant,
  ) => {
    const result = await client.callTool({ name, arguments: args });
    return {
      error: result.isError ? JSON.stringify(result.content) : null,
      data: result.structuredContent as unknown as Written,
    };
  };
  const save = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await call(name, { ...args, confirm: true });
    expect(error).toBeNull();
    return data;
  };
  /** Everything a write could touch, outside the MCP's own usage trail. */
  const ledger = async () => ({
    accounts: await db.treasuryAccount.count(),
    pockets: await db.treasuryPocket.count(),
    events: await db.treasuryEvent.count(),
    postings: await db.treasuryPosting.count(),
    entries: await db.financialEntry.count(),
    audits: await db.auditLog.count({
      where: { NOT: { action: { startsWith: 'INTEGRATION_' } } },
    }),
  });
  const balance = async (pocketId: string) =>
    (await treasury.overview()).accounts
      .flatMap((account) => account.pockets)
      .find((pocket) => pocket.id === pocketId)!.balance;
  const expenses = async (date: string) =>
    (
      await new FinanceReadService(db).totals({
        from: date,
        to: date,
        page: 1,
        pageSize: 1,
      })
    ).expense;
  const permission = async (code: string) =>
    (await db.permission.findUniqueOrThrow({ where: { code } })).id;
  const category = async (code: string) =>
    (await db.financialCategory.findUniqueOrThrow({ where: { code } })).id;

  beforeAll(async () => {
    isolated = await createIntegrationDatabase(
      new URL(process.env.DATABASE_URL!),
    );
    vi.stubEnv('DATABASE_URL', isolated.databaseUrl);
    vi.stubEnv('INTEGRATION_KEYS_ENABLED', 'true');
    vi.stubEnv('MCP_KEYS_ENABLED', 'true');
    vi.stubEnv('MCP_FINANCE_WRITE_ENABLED', 'true');
    vi.stubEnv('MCP_CHATGPT_ENABLED', 'false');
    vi.stubEnv('API_PUBLIC_URL', 'http://127.0.0.1:3001');
    vi.stubEnv('TRUST_PROXY_HOPS', '0');
    vi.stubEnv('LOG_LEVEL', 'silent');
    db = createDatabaseClient(isolated.databaseUrl);
    await runBootstrap(db);
    const activatedAt = new Date(Date.now() - 86_400_000);
    await db.user.updateMany({ data: { status: 'ACTIVE', activatedAt } });
    const user = async (loginIdentifier: string) =>
      (await db.user.findUniqueOrThrow({ where: { loginIdentifier } })).id;
    owner = await user('dylan');
    partner = await user('samantha');
    await db.passwordCredential.create({
      data: {
        userId: owner,
        passwordHash: 'synthetic',
        createdAt: activatedAt,
        passwordChangedAt: activatedAt,
      },
    });
    for (const userId of [owner, partner])
      await db.userPermission.create({
        data: {
          userId,
          permissionId: await permission('treasury.adjustments.approve'),
          effect: 'GRANT',
        },
      });
    await prepareFinancialCatalogs(db, 'dylan', true);
    software = await category('EXPENSE_SOFTWARE_SUBSCRIPTIONS');
    app = await createApplication();
    await app.listen(0, '127.0.0.1');
    url = new URL('/api/v1/mcp', await app.getUrl());
    app.get<ReturnType<typeof appConfig>>(appConfig.KEY).expectedHost =
      url.host;
    keys = app.get(IntegrationKeyService);
    treasury = app.get(TreasuryService);

    // Opened on 2026-08-03 at 15:00 in Managua.
    const hash = () => randomUUID().replaceAll('-', '').repeat(2);
    const closing = await db.dailyClosing.create({
      data: {
        origin: 'OPERATIONAL',
        status: 'CLOSED',
        businessDate: new Date('2026-08-03T00:00:00Z'),
        realCash: 0,
        realDigital: 0,
        systemSales: 0,
        difference: 0,
        toleranceApplied: '0.50',
        balanced: true,
        closedByUserId: owner,
        closedAt: new Date('2026-08-03T21:00:00Z'),
        idempotencyKeyHash: hash(),
        requestHash: hash(),
      },
    });
    await treasury.createAccount(owner, randomUUID(), {
      name: 'Banco Ficticio',
      kind: 'BANK',
      currencies: ['NIO'],
    });
    bank = (await treasury.overview()).accounts[0]!.pockets[0]!.id;
    await treasury.open(owner, randomUUID(), {
      closingId: closing.id,
      balances: [{ pocketId: bank, amount: '10000' }],
    });
    const issued = await issue('mcp.finance.write');
    keyId = issued.key.id;
    assistant = await connect(issued.secret);
  }, 120_000);

  beforeEach(async () => {
    // The suite calls faster than a person; the limit has its own tests.
    await db.integrationRateLimitWindow.deleteMany();
  });

  afterAll(async () => {
    for (const client of clients) await client.close();
    if (app) await app.close();
    if (db) await db.$disconnect();
    if (isolated) await isolated.dispose();
    vi.unstubAllEnvs();
  }, 60_000);

  it('offers writes only to a write key, and only while the switch is on', async () => {
    for (const scope of ['mcp.catalog.read', 'mcp.finance.read'] as const) {
      const reader = await connect((await issue(scope)).secret);
      expect(
        (await names(reader)).filter((name) =>
          [...lists, ...writes].includes(name),
        ),
      ).toEqual([]);
      const before = await ledger();
      for (const name of [...lists, ...writes])
        await expect(
          reader.callTool({ name, arguments: { confirm: true } }),
        ).rejects.toThrow(/not found/u);
      expect(await ledger()).toEqual(before);
    }
    const { tools } = await assistant.listTools();
    const offered = tools.map((tool) => tool.name);
    expect(offered).toEqual(
      expect.arrayContaining([
        ...lists,
        ...writes,
        'get_stock',
        'get_financial_summary',
        'get_cash_position',
      ]),
    );
    for (const tool of tools)
      expect(tool.annotations?.readOnlyHint).toBe(!writes.includes(tool.name));
    expect(offered.join()).not.toMatch(
      /approve|reject|withdraw|delete|closing_|opening/u,
    );

    const config = app.get<ReturnType<typeof appConfig>>(appConfig.KEY);
    config.mcpFinanceWriteEnabled = false;
    try {
      const paused = await names(assistant);
      expect(paused).toEqual(expect.arrayContaining(lists));
      expect(paused.filter((name) => writes.includes(name))).toEqual([]);
      await expect(call('record_expense', {})).rejects.toThrow(/not found/u);
    } finally {
      config.mcpFinanceWriteEnabled = true;
    }
    await expect(
      keys.create(owner, {
        name: 'Too long',
        expiresInDays: 31,
        scope: 'mcp.finance.write',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('previews an account without saving it, then creates it once', async () => {
    const args = {
      reference: 'cuenta-tarjeta-ficticia',
      name: 'Tarjeta Ficticia',
      kind: 'CARD',
      currencies: ['USD', 'NIO'],
    };
    const before = await ledger();
    const preview = await call('create_treasury_account', args);
    expect(preview.error).toBeNull();
    expect(preview.data).toMatchObject({ status: 'PREVIEW', eventId: null });
    expect(preview.data.accounts).toHaveLength(2);
    expect(preview.data.accounts.every((row) => row.pocketId === null)).toBe(
      true,
    );
    expect(await ledger()).toEqual(before);

    // The same request twice at once, then again with the list reordered.
    const [one, two] = await Promise.all([
      save('create_treasury_account', args),
      save('create_treasury_account', args),
    ]);
    const again = await save('create_treasury_account', {
      ...args,
      currencies: ['NIO', 'USD'],
    });
    expect(new Set([one.eventId, two.eventId, again.eventId]).size).toBe(1);
    expect([one.status, two.status].sort()).toEqual([
      'ALREADY_REGISTERED',
      'REGISTERED',
    ]);
    expect(await db.treasuryAccount.count()).toBe(2);
    [cardNio, cardUsd] = again.accounts.map((row) => row.pocketId!) as [
      string,
      string,
    ];
    expect(
      (await call('create_treasury_account', { ...args, name: 'Otra tarjeta' }))
        .error,
    ).toMatch(/datos distintos/u);
    const similar = await call('create_treasury_account', {
      ...args,
      reference: 'cuenta-tarjeta-parecida',
      name: 'tarjeta  ficticia',
    });
    expect(similar.data.warnings.join()).toMatch(/Tarjeta Ficticia/u);
    for (const kind of ['CASH', 'PARTNER_RECEIVABLE'])
      expect(
        (
          await call('create_treasury_account', {
            ...args,
            reference: 'cuenta-de-persona',
            kind,
          })
        ).error,
      ).toMatch(/se crean en la web/u);
    expect(
      (
        await call('create_treasury_account', {
          ...args,
          reference: 'cuenta-con-numero',
          name: 'Tarjeta 4000 0000 0000 0002',
        })
      ).error,
    ).toMatch(/número de tarjeta/u);
  });

  it('records a USD card expense as one debt and one expense', async () => {
    const args = {
      reference: 'suscripcion-agosto',
      type: 'CARD_EXPENSE',
      date: '2026-08-05',
      note: 'Suscripción ficticia',
      amount: '100',
      cardPocketId: cardUsd,
      categoryId: software,
      exchangeRate: '36.5',
    };
    const before = await ledger();
    const preview = await call('record_card_movement', args);
    expect(preview.data).toMatchObject({
      status: 'PREVIEW',
      accounts: [
        { change: '100.00', balanceBefore: '0.00', balanceAfter: '100.00' },
      ],
      result: { netNio: '-3650.00', category: 'Software y suscripciones' },
    });
    expect(await ledger()).toEqual(before);
    expect(await expenses('2026-08-05')).toBe('0.00');

    const saved = await save('record_card_movement', args);
    expect(saved.status).toBe('REGISTERED');
    // The same amount and rate, written differently.
    const again = await save('record_card_movement', {
      ...args,
      amount: '100.00',
      exchangeRate: '36.50',
    });
    expect(again).toMatchObject({
      status: 'ALREADY_REGISTERED',
      eventId: saved.eventId,
      accounts: [{ balanceBefore: null, balanceAfter: '100.00' }],
    });
    expect(await balance(cardUsd)).toBe('100.00');
    expect(await expenses('2026-08-05')).toBe('3650.00');
    expect(
      await db.treasuryEvent.count({ where: { kind: 'CARD_EXPENSE' } }),
    ).toBe(1);
    expect(
      (
        await call('record_card_movement', {
          ...args,
          amount: '101',
          confirm: true,
        })
      ).error,
    ).toMatch(/datos distintos/u);
    const twin = await call('record_card_movement', {
      ...args,
      reference: 'suscripcion-agosto-otra',
    });
    expect(twin.data.warnings.join()).toMatch(
      /mismo importe y la misma fecha/u,
    );
  });

  it('keeps purchases and payments out of expenses, except fees and exchange loss', async () => {
    await save('record_card_movement', {
      reference: 'compra-mercaderia',
      type: 'CARD_PURCHASE',
      date: '2026-08-06',
      note: 'Mercadería ficticia',
      amount: '500',
      cardPocketId: cardNio,
    });
    await save('record_card_movement', {
      reference: 'pago-tarjeta-nio',
      type: 'CARD_PAYMENT',
      date: '2026-08-06',
      note: 'Pago ficticio',
      amount: '200',
      settledAmount: '200',
      bankPocketId: bank,
      cardPocketId: cardNio,
    });
    expect(await expenses('2026-08-06')).toBe('0.00');
    expect(await balance(cardNio)).toBe('300.00');
    expect(await balance(bank)).toBe('9800.00');

    // 100 USD carried at 3650, settled for 3680 plus a fee of 10.
    const paid = await save('record_card_movement', {
      reference: 'pago-tarjeta-usd',
      type: 'CARD_PAYMENT',
      date: '2026-08-07',
      note: 'Pago ficticio en dólares',
      amount: '3680',
      settledAmount: '100',
      fee: '10',
      bankPocketId: bank,
      cardPocketId: cardUsd,
    });
    expect(paid.result).toMatchObject({
      netNio: '-40.00',
      exchangeDifferenceNio: '-30.00',
    });
    expect(await expenses('2026-08-07')).toBe('40.00');
    expect(await balance(cardUsd)).toBe('0.00');

    const fee = await save('record_card_movement', {
      reference: 'membresia-tarjeta',
      type: 'CARD_FEE',
      date: '2026-08-08',
      note: 'Membresía ficticia',
      amount: '50',
      cardPocketId: cardNio,
    });
    expect(fee.result.category).toBe('Costos financieros de tarjeta');
    const credit = await save('record_card_movement', {
      reference: 'reversion-membresia',
      type: 'CARD_CREDIT',
      date: '2026-08-09',
      note: 'Reversión ficticia',
      amount: '50',
      chargeId: fee.eventId,
    });
    expect(credit.result.netNio).toBe('50.00');
    expect(await balance(cardNio)).toBe('300.00');
  });

  it('explains in Spanish what to correct in a card movement', async () => {
    const base = {
      reference: 'movimiento-incompleto',
      type: 'CARD_EXPENSE',
      date: '2026-08-10',
      note: 'Prueba',
      amount: '10',
      cardPocketId: cardUsd,
      categoryId: software,
    };
    const before = await ledger();
    for (const [change, expected] of [
      [{ categoryId: undefined }, /falta indicar categoryId/u],
      [{ bankPocketId: bank }, /no usa bankPocketId/u],
      [{}, /tipo de cambio/u],
      [{ exchangeRate: '36.5', amount: '-10' }, /sin signo/u],
      [{ exchangeRate: '36.5', amount: '0' }, /mayor que cero/u],
      [{ exchangeRate: '36.5', date: '2026-08-03' }, /Indicá también la hora/u],
      [
        { exchangeRate: '36.5', date: '2026-08-03', time: '14:59' },
        /Indicá una fecha y hora posteriores/u,
      ],
      [{ exchangeRate: '36.5', date: '2999-01-01' }, /no pueden ser futuras/u],
      [
        { exchangeRate: '36.5', note: 'Tarjeta 4000-0000-0000-0002' },
        /número de tarjeta/u,
      ],
      [{ exchangeRate: '36.5', cardPocketId: bank }, /Seleccioná la tarjeta/u],
      [{ reference: 'corta' }, /al menos 8 caracteres/u],
    ] as const)
      expect(
        (
          await call('record_card_movement', {
            ...base,
            ...change,
            confirm: true,
          })
        ).error,
      ).toMatch(expected);
    expect(
      (
        await call('record_card_movement', {
          ...base,
          type: 'CARD_PAYMENT',
          categoryId: undefined,
          bankPocketId: bank,
          settledAmount: '1',
          confirm: true,
        })
      ).error,
    ).toMatch(/supera la deuda/u);
    expect(await ledger()).toEqual(before);
  });

  it('saves an expense and its account together, or neither', async () => {
    const hosting = await category('EXPENSE_HOSTING_DOMAIN');
    const args = {
      reference: 'dominio-agosto',
      date: '2026-08-11',
      amount: '120.5',
      categoryId: hosting,
      description: 'Dominio ficticio',
      pocketId: bank,
    };
    const before = await ledger();
    const start = await balance(bank);
    expect((await call('record_expense', args)).data).toMatchObject({
      status: 'PREVIEW',
      eventId: null,
      financialEntryId: null,
      accounts: [{ change: '-120.50', balanceBefore: start }],
      result: { netNio: '-120.50', category: 'Hosting y dominio' },
    });
    // The entry is valid and its link is not: a USD card pocket, then no account.
    for (const pocketId of [cardUsd, randomUUID()])
      expect(
        (await call('record_expense', { ...args, pocketId, confirm: true }))
          .error,
      ).not.toBeNull();
    expect(await ledger()).toEqual(before);

    const saved = await save('record_expense', args);
    expect(saved).toMatchObject({
      status: 'REGISTERED',
      kind: 'FINANCE_ENTRY',
    });
    expect(await save('record_expense', args)).toMatchObject({
      status: 'ALREADY_REGISTERED',
      eventId: saved.eventId,
      financialEntryId: saved.financialEntryId,
    });
    expect(await expenses('2026-08-11')).toBe('120.50');
    expect(Number(await balance(bank))).toBeCloseTo(Number(start) - 120.5, 2);
    expect(
      (
        await call('record_expense', {
          ...args,
          pocketId: undefined,
          confirm: true,
        })
      ).error,
    ).toMatch(/con una cuenta/u);
    // A reference belongs to one record, whichever tool asks.
    for (const [name, other] of [
      [
        'request_adjustment',
        { pocketId: bank, amount: '5', date: '2026-08-12', note: 'Otro' },
      ],
      [
        'create_treasury_account',
        { name: 'Cuenta ajena', kind: 'BANK', currencies: ['NIO'] },
      ],
    ] as const)
      expect(
        (
          await call(name, {
            ...other,
            reference: args.reference,
            confirm: true,
          })
        ).error,
      ).toMatch(/ya se usó en otro registro/u);
    expect(
      (
        await call('record_expense', {
          ...args,
          reference: 'compra-mercaderia',
        })
      ).error,
    ).toMatch(/ya se usó en otro registro/u);
  });

  it('records an expense from before the opening without asking for an account', async () => {
    const args = {
      reference: 'gasto-anterior',
      date: '2026-07-20',
      amount: '80',
      categoryId: software,
      description: 'Gasto anterior ficticio',
    };
    const before = (await treasury.overview()).unallocated.financeEntries;
    expect(
      (await call('record_expense', { ...args, pocketId: bank, confirm: true }))
        .error,
    ).toMatch(/Registralo sin cuenta/u);
    const saved = await save('record_expense', args);
    expect(saved).toMatchObject({ eventId: null, accounts: [] });
    expect(saved.warnings.join()).toMatch(/anterior a la apertura/u);
    expect(await expenses('2026-07-20')).toBe('80.00');
    expect((await treasury.overview()).unallocated.financeEntries).toBe(before);

    // A later one stays pending until its account is assigned.
    const later = await save('record_expense', {
      ...args,
      reference: 'gasto-posterior',
      date: '2026-08-13',
    });
    expect((await treasury.overview()).unallocated.financeEntries).toBe(
      before + 1,
    );
    const link = {
      reference: 'cuenta-gasto-posterior',
      financialEntryId: later.financialEntryId,
      pocketId: bank,
    };
    expect((await call('assign_expense_account', link)).data.status).toBe(
      'PREVIEW',
    );
    const linked = await save('assign_expense_account', link);
    expect(await save('assign_expense_account', link)).toMatchObject({
      status: 'ALREADY_REGISTERED',
      eventId: linked.eventId,
    });
    expect((await treasury.overview()).unallocated.financeEntries).toBe(before);
    expect(await expenses('2026-08-13')).toBe('80.00');
    expect(
      (
        await call('assign_expense_account', {
          ...link,
          reference: 'cuenta-gasto-repetido',
          confirm: true,
        })
      ).error,
    ).toMatch(/Ya existe un registro/u);
  });

  it('assigns a sale receipt without changing the sale', async () => {
    const product = await db.product.create({
      data: { code: 'WRITE-1', name: 'Producto ficticio' },
    });
    const warehouse = await db.warehouse.create({
      data: { code: 'WRITE', name: 'Bodega ficticia' },
    });
    await db.inventoryBalance.create({
      data: {
        productId: product.id,
        warehouseId: warehouse.id,
        quantity: '5',
        currentUnitCost: '50',
        currentUnitPrice: '300',
      },
    });
    const sale = await app.get(CreateSaleService).create(owner, randomUUID(), {
      businessDate: '2026-08-14',
      status: 'COMPLETED',
      items: [
        {
          productId: product.id,
          warehouseId: warehouse.id,
          quantity: '1',
          unitPrice: '300',
        },
      ],
    });
    await app
      .get(SaleLifecycleService)
      .recordPayment(
        owner,
        sale.id,
        { splitPayments: [{ methodText: 'Transferencia', amount: '300' }] },
        randomUUID(),
      );
    const activity = await assistant.callTool({
      name: 'list_treasury_activity',
      arguments: {},
    });
    const [receipt] = (
      activity.structuredContent as {
        receiptsWithoutAccount: { id: string; parts: { position: number }[] }[];
      }
    ).receiptsWithoutAccount;
    const args = {
      reference: 'cobro-ficticio',
      receiptId: receipt!.id,
      allocations: receipt!.parts.map(({ position }) => ({
        position,
        pocketId: bank,
      })),
    };
    const saleBefore = await db.sale.findUniqueOrThrow({
      where: { id: sale.id },
    });
    const income = await balance(bank);
    expect(
      (
        await call('assign_sale_receipt', {
          ...args,
          allocations: [{ position: 9, pocketId: bank }],
          confirm: true,
        })
      ).error,
    ).toMatch(/cada partida/u);
    expect(
      (await call('assign_sale_receipt', args)).data.accounts,
    ).toMatchObject([{ change: '300.00', balanceBefore: income }]);
    const saved = await save('assign_sale_receipt', args);
    expect(await save('assign_sale_receipt', args)).toMatchObject({
      eventId: saved.eventId,
      status: 'ALREADY_REGISTERED',
    });
    expect(Number(await balance(bank))).toBeCloseTo(Number(income) + 300, 2);
    expect((await treasury.overview()).unallocated.saleReceipts).toBe(0);
    expect(await db.sale.findUniqueOrThrow({ where: { id: sale.id } })).toEqual(
      saleBefore,
    );
  });

  it('leaves every adjustment pending for another partner', async () => {
    const args = {
      reference: 'ajuste-pequeno',
      pocketId: bank,
      amount: '-1.5',
      date: '2026-08-15',
      note: 'Diferencia ficticia',
    };
    const start = await balance(bank);
    const saved = await save('request_adjustment', args);
    expect(saved).toMatchObject({
      kind: 'ADJUSTMENT_REQUEST',
      accounts: [{ change: '0.00', balanceBefore: start, balanceAfter: start }],
    });
    expect(Number(saved.accounts[0]!.balanceIfApproved)).toBeCloseTo(
      Number(start) - 1.5,
      2,
    );
    expect(await balance(bank)).toBe(start);
    expect(
      (
        await call('request_adjustment', { ...args, reference: 'ajuste-igual' })
      ).data.warnings.join(),
    ).toMatch(/solicitud pendiente igual/u);

    // The owner holds the approval permission, and still cannot use it here.
    await expect(
      treasury.approve(owner, randomUUID(), saved.eventId!),
    ).rejects.toThrow(/otro socio/u);
    await treasury.approve(partner, randomUUID(), saved.eventId!);
    expect(Number(await balance(bank))).toBeCloseTo(Number(start) - 1.5, 2);

    // A person closes a wrong request in the web; the assistant stops listing it.
    const wrong = await save('request_adjustment', {
      ...args,
      reference: 'ajuste-equivocado',
      amount: '-77',
    });
    const pendingIds = async () =>
      (
        (
          await assistant.callTool({
            name: 'list_treasury_activity',
            arguments: {},
          })
        ).structuredContent as { pendingAdjustments: { id: string }[] }
      ).pendingAdjustments.map(({ id }) => id);
    expect(await pendingIds()).toContain(wrong.eventId);
    await treasury.withdraw(owner, randomUUID(), wrong.eventId!, 'Equivocado');
    expect(await pendingIds()).not.toContain(wrong.eventId);

    // The web keeps its threshold.
    const web = await treasury.record(owner, randomUUID(), {
      kind: 'ADJUSTMENT',
      note: 'Ajuste web ficticio',
      occurredAt: '2026-08-15T18:00:00Z',
      pocketId: bank,
      amount: '1.50',
    });
    expect(
      (await db.treasuryEvent.findUniqueOrThrow({ where: { id: web.id } }))
        .kind,
    ).toBe('ADJUSTMENT');
  });

  it('opens an earlier USD debt through an approved adjustment', async () => {
    const args = {
      reference: 'deuda-anterior',
      pocketId: cardUsd,
      amount: '40',
      date: '2026-08-04',
      note: 'Deuda ficticia al corte',
    };
    // The first payment, on 2026-08-07, was the first known exchange rate.
    expect((await call('request_adjustment', args)).error).toMatch(
      /tipo de cambio/u,
    );
    const spent = await expenses('2026-08-16');
    const saved = await save('request_adjustment', {
      ...args,
      date: '2026-08-16',
    });
    await treasury.approve(partner, randomUUID(), saved.eventId!);
    expect(await balance(cardUsd)).toBe('40.00');
    expect(await expenses('2026-08-16')).toBe(spent);
  });

  it('tells apart in the audit trail what the assistant recorded', async () => {
    const metadata = async (action: string) =>
      (await db.auditLog.findMany({ where: { action } })).map(
        (row) => row.metadata as Record<string, unknown>,
      );
    const events = await metadata('treasury.event_recorded');
    expect(
      events.filter((row) => row.channel === 'MCP').length,
    ).toBeGreaterThan(8);
    expect(events).toContainEqual(
      expect.objectContaining({
        channel: 'MCP',
        integrationKeyId: keyId,
        kind: 'CARD_PURCHASE',
        tool: 'record_card_movement',
      }),
    );
    // Opening, approvals and the web adjustment came from a person.
    for (const row of events.filter((item) => item.channel === undefined))
      expect(Object.keys(row)).not.toContain('integrationKeyId');
    expect(await metadata('finances.entry_created')).toContainEqual(
      expect.objectContaining({
        integrationKeyId: keyId,
        tool: 'record_expense',
      }),
    );
    expect(await metadata('INTEGRATION_MCP_FINANCE_PREVIEW')).toContainEqual({
      itemCount: 1,
      page: 1,
      tool: 'record_expense',
    });
    expect(await metadata('INTEGRATION_MCP_FINANCE_WRITE')).not.toHaveLength(0);
    expect(
      await db.auditLog.count({
        where: {
          action: { startsWith: 'INTEGRATION_MCP' },
          actorUserId: owner,
        },
      }),
    ).toBeGreaterThan(0);
  });

  it('does not let a replacement key duplicate a reference', async () => {
    const second = await connect((await issue('mcp.finance.write')).secret);
    const before = await ledger();
    const { data } = await call(
      'record_card_movement',
      {
        reference: 'compra-mercaderia',
        type: 'CARD_PURCHASE',
        date: '2026-08-06',
        note: 'Mercadería ficticia',
        amount: '500',
        cardPocketId: cardNio,
        confirm: true,
      },
      second,
    );
    expect(data.status).toBe('ALREADY_REGISTERED');
    expect(await ledger()).toEqual(before);
  });

  it('stops at once when the owner loses either permission', async () => {
    const before = await ledger();
    for (const code of ['treasury.manage', 'finances.manual.create']) {
      const denied = await db.userPermission.create({
        data: {
          userId: owner,
          permissionId: await permission(code),
          effect: 'DENY',
        },
      });
      await expect(
        call('record_expense', {
          reference: 'gasto-sin-permiso',
          date: '2026-08-17',
          amount: '10',
          categoryId: software,
          description: 'No debe guardarse',
          confirm: true,
        }),
      ).rejects.toThrow();
      await expect(issue('mcp.finance.write')).rejects.toMatchObject({
        code: 'ACCESS_DENIED',
      });
      await db.userPermission.update({
        where: { id: denied.id },
        data: { revokedAt: new Date() },
      });
    }
    expect(await ledger()).toEqual(before);
  });
});

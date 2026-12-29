import { randomUUID } from 'node:crypto';
import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FinanceReadService } from '../src/finances/finance-read.service.js';
import { TreasuryService } from '../src/treasury/treasury.service.js';
import { bootstrapPermissions } from '../../../packages/database/src/bootstrap/manifest.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';

describe('ADR-025 T1 treasury ledger', () => {
  let client: DatabaseClient;
  let service: TreasuryService;
  let recorder: string;
  let approver: string;
  let database: Awaited<ReturnType<typeof createIntegrationDatabase>> | undefined;

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !/^\/sgi_integration_\d+_[a-f0-9]+$/u.test(new URL(url).pathname)) {
      throw new Error('Treasury tests require the temporary integration database.');
    }
    // Ledger rows are immutable and would affect other suites in the shared database.
    database = await createIntegrationDatabase(new URL(url));
    client = createDatabaseClient(database.databaseUrl);
    service = new TreasuryService(client);
    const users = await Promise.all(['Recorder', 'Approver'].map((displayName) =>
      client.user.create({
        data: { loginIdentifier: 'treasury-' + randomUUID(), displayName, status: 'ACTIVE', activatedAt: new Date() },
        select: { id: true },
      }),
    ));
    recorder = users[0]!.id;
    approver = users[1]!.id;
    for (const code of ['treasury.manage', 'treasury.read', 'treasury.adjustments.approve']) {
      const definition = bootstrapPermissions.find((entry) => entry.code === code);
      if (!definition) throw new Error('Missing treasury permission definition');
      const permission = await client.permission.upsert({
        where: { code }, update: {}, create: definition,
      });
      await client.userPermission.createMany({
        data: users.map(({ id }) => ({ userId: id, permissionId: permission.id, effect: 'GRANT' })),
      });
    }
  });

  afterAll(async () => {
    try {
      await client?.$disconnect();
    } finally {
      await database?.dispose();
    }
  });

  it('settles the card once, classifies FX, and requires an independent approval', async () => {
    const createdAt = new Date('2026-08-03T21:00:00Z');
    const when = '2026-08-04T21:00:00Z';
    const now = new Date('2026-08-05T21:00:00Z');
    const tag = randomUUID().slice(0, 8);
    const closing = await client.dailyClosing.create({
      data: {
        origin: 'OPERATIONAL', status: 'CLOSED', businessDate: new Date('2026-08-03T00:00:00Z'),
        realCash: 0, realDigital: 0, systemSales: 0, difference: 0, toleranceApplied: '0.50',
        balanced: true, closedByUserId: recorder, closedAt: createdAt,
        idempotencyKeyHash: 'a'.repeat(64), requestHash: 'b'.repeat(64),
      },
    });
    await service.createAccount(recorder, randomUUID(), {
      name: 'Bank ' + tag, kind: 'BANK', currencies: ['NIO'], holderUserId: recorder,
    });
    await service.createAccount(recorder, randomUUID(), {
      name: 'Card ' + tag, kind: 'CARD', currencies: ['NIO', 'USD'],
    });
    const accounts = (await service.overview()).accounts;
    const bank = accounts.find((account) => account.kind === 'BANK')!.pockets[0]!.id;
    const card = accounts.find((account) => account.kind === 'CARD')!.pockets;
    const nio = card.find((pocket) => pocket.currency === 'NIO')!.id;
    const usd = card.find((pocket) => pocket.currency === 'USD')!.id;
    await service.open(recorder, randomUUID(), {
      closingId: closing.id,
      balances: [{ pocketId: bank, amount: '10000' }, { pocketId: nio, amount: '4000' }, { pocketId: usd, amount: '0' }],
    });
    expect(await service.overview()).toMatchObject({ availableNio: '10000.00', freeNio: '6000.00' });
    const payment = {
      kind: 'CARD_PAYMENT' as const, note: 'Pago en NIO', occurredAt: when,
      pocketId: bank, targetPocketId: nio, amount: '2000', targetAmount: '2000',
    };
    const key = randomUUID();
    const results = await Promise.all([
      service.record(recorder, key, payment), service.record(recorder, key, payment),
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(await service.overview()).toMatchObject({ availableNio: '8000.00', freeNio: '6000.00' });
    await expect(service.record(recorder, key, { ...payment, amount: '2001' })).rejects.toThrow();
    const postings = await client.treasuryPosting.findMany({ where: { eventId: results[0]!.id } });
    expect(postings).toHaveLength(2);
    await expect(client.treasuryPosting.update({
      where: { id: postings[0]!.id }, data: { amount: '1.00' },
    })).rejects.toThrow();

    await service.record(recorder, randomUUID(), {
      kind: 'REFERENCE_RATE', note: 'Tipo manual documentado', occurredAt: when, rate: '36.62',
    });
    await service.record(recorder, randomUUID(), {
      kind: 'CARD_FEE', note: 'Cargo en USD', occurredAt: when, pocketId: usd, amount: '100', rate: '36.62',
    });
    expect(await service.overview()).toMatchObject({ availableNio: '8000.00', freeNio: '2338.00' });
    await service.record(recorder, randomUUID(), {
      kind: 'CARD_PAYMENT', note: 'Pago USD desde NIO', occurredAt: now.toISOString(),
      pocketId: bank, targetPocketId: usd, amount: '3680', targetAmount: '100',
    });
    expect(await service.overview()).toMatchObject({
      availableNio: '4320.00', freeNio: '2320.00', rate: { source: 'PAYMENT', value: '36.8' },
    });
    expect(await new FinanceReadService(client).totals({ source: 'TREASURY', from: '2026-08-05', to: '2026-08-05', page: 1, pageSize: 25 }))
      .toMatchObject({ expense: '18.00', income: '0.00', net: '-18.00' });

    const pending = await service.record(recorder, randomUUID(), {
      kind: 'ADJUSTMENT', note: 'Diferencia observada', occurredAt: now.toISOString(), pocketId: bank, amount: '250',
    });
    expect((await service.overview()).availableNio).toBe('4320.00');
    await expect(service.approve(recorder, randomUUID(), pending.id)).rejects.toThrow();
    await service.approve(approver, randomUUID(), pending.id);
    expect((await service.overview()).availableNio).toBe('4570.00');
    await expect(service.approve(approver, randomUUID(), pending.id)).rejects.toThrow();
  });

  it('asks for an account only for entries dated on or after the opening day', async () => {
    const category = await client.financialCategory.create({
      data: { code: 'TREASURY_NOTICE', name: 'Gasto de prueba', entryType: 'EXPENSE' },
    });
    const enter = (date: string) => client.financialEntry.create({
      data: {
        origin: 'OPERATIONAL', entryType: 'EXPENSE', amount: '10', description: date,
        businessDate: new Date(date + 'T00:00:00Z'), categoryId: category.id,
        createdByUserId: recorder, responsibleUserId: recorder,
        idempotencyKeyHash: randomUUID().replaceAll('-', '').repeat(2),
        requestHash: randomUUID().replaceAll('-', '').repeat(2),
      },
    });
    const range = { from: '2026-08-02', to: '2026-08-02', page: 1, pageSize: 25 };
    await enter('2026-08-02');
    expect((await service.overview()).unallocated.financeEntries).toBe(0);
    // It still counts as an expense of its own date.
    expect(await new FinanceReadService(client).totals(range)).toMatchObject({ expense: '10.00' });
    await enter('2026-08-03');
    await enter('2026-08-04');
    expect((await service.overview()).unallocated.financeEntries).toBe(2);
    expect((await service.choices(recorder)).financeEntries.map((entry) => entry.occurredAt).sort())
      .toEqual(['2026-08-03', '2026-08-04']);
  });

  it('closes a pending adjustment once, without moving money', async () => {
    const { accounts } = await service.overview();
    const bank = accounts.find((account) => account.kind === 'BANK')!;
    const pocketId = bank.pockets[0]!.id;
    // The recorder holds the bank account; the third person is a plain approver.
    const third = await client.user.create({
      data: { loginIdentifier: 'treasury-' + randomUUID(), displayName: 'Third', status: 'ACTIVE', activatedAt: new Date() },
      select: { id: true },
    });
    const permission = async (code: string) =>
      (await client.permission.findUniqueOrThrow({ where: { code } })).id;
    for (const code of ['treasury.manage', 'treasury.adjustments.approve'])
      await client.userPermission.create({
        data: { userId: third.id, permissionId: await permission(code), effect: 'GRANT' },
      });
    const request = async (actor: string, amount: string) =>
      (await service.record(actor, randomUUID(), {
        kind: 'ADJUSTMENT', note: 'Solicitud ficticia', occurredAt: '2026-08-06T21:00:00Z', pocketId, amount,
      }, { requireApproval: true })).id;
    const state = async () => {
      const { availableNio, freeNio, byCurrency } = await service.overview();
      const totals = await new FinanceReadService(client).totals({ page: 1, pageSize: 1 });
      return { availableNio, freeNio, byCurrency, totals, postings: await client.treasuryPosting.count() };
    };
    const pending = async (viewer?: string) => (await service.overview(viewer)).pendingAdjustments;
    const before = await state();

    // Asked by the approver, against the account the recorder holds.
    const rejected = await request(approver, '-300');
    const repeated = await request(approver, '-300');
    expect((await pending()).map((item) => item.repeated)).toEqual(['PENDING', 'PENDING']);
    expect(await pending(approver)).toMatchObject([
      { requestedByViewer: true, heldByViewer: false }, { requestedByViewer: true, heldByViewer: false },
    ]);
    expect((await pending(recorder))[0]).toMatchObject({ requestedByViewer: false, heldByViewer: true });
    await expect(service.reject(approver, randomUUID(), rejected, 'Propia')).rejects.toThrow(/retiralo/u);
    await expect(service.reject(recorder, randomUUID(), rejected, 'Titular')).rejects.toThrow(/titular/u);
    await expect(service.withdraw(third.id, randomUUID(), rejected, 'Ajena')).rejects.toThrow(/Solo quien pidió/u);
    await expect(service.reject(third.id, randomUUID(), rejected, '   ')).rejects.toThrow(/motivo/u);
    await expect(service.reject(third.id, randomUUID(), randomUUID(), 'No existe')).rejects.toThrow(/solicitud de ajuste/u);

    const key = randomUUID();
    const first = await service.reject(third.id, key, rejected, 'Monto equivocado');
    expect(await service.reject(third.id, key, rejected, 'Monto equivocado')).toEqual(first);
    await expect(service.reject(third.id, key, rejected, 'Otro motivo')).rejects.toThrow(/datos distintos/u);
    await expect(service.approve(third.id, randomUUID(), rejected)).rejects.toThrow(/rechazada o retirada/u);
    await expect(service.withdraw(approver, randomUUID(), rejected, 'Tarde')).rejects.toThrow(/rechazada o retirada/u);
    await service.withdraw(approver, randomUUID(), repeated, 'Repetida');
    expect(await pending()).toEqual([]);
    const { recent } = await service.overview();
    expect(recent.filter((event) => event.kind === 'ADJUSTMENT_REJECTION')).toMatchObject([
      { note: 'Repetida', withdrawn: true, postings: [], adjustment: { amount: '-300.00' } },
      { note: 'Monto equivocado', withdrawn: false, postings: [], resultNio: null },
    ]);
    expect(recent.find((event) => event.id === rejected)).toMatchObject({ kind: 'ADJUSTMENT_REQUEST' });

    // The holder may take back their own request.
    await service.withdraw(recorder, randomUUID(), await request(recorder, '-301'), 'Me equivoqué');
    expect(await state()).toEqual(before);

    // Whoever comes first decides, and only once.
    const contested = await request(approver, '7');
    const results = await Promise.allSettled([
      service.approve(third.id, randomUUID(), contested),
      service.withdraw(approver, randomUUID(), contested, 'A la vez'),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(await client.treasuryEvent.count({ where: { sourceEventId: contested } })).toBe(1);

    await service.approve(third.id, randomUUID(), await request(approver, '9'));
    await expect(service.reject(third.id, randomUUID(), (await client.treasuryEvent.findFirstOrThrow({
      where: { kind: 'ADJUSTMENT_REQUEST', adjustmentAmount: '9' },
    })).id, 'Ya aprobado')).rejects.toThrow(/ya fue aprobado/u);
    const twin = await request(approver, '9');
    expect((await pending())[0]).toMatchObject({ id: twin, repeated: 'APPROVED' });

    // Losing the permission stops a rejection at once.
    await client.userPermission.updateMany({
      where: { userId: third.id, permissionId: await permission('treasury.adjustments.approve') },
      data: { revokedAt: new Date() },
    });
    await expect(service.reject(third.id, randomUUID(), twin, 'Sin permiso')).rejects.toThrow(/permiso/u);

    // The database holds the same rules by itself.
    const raw = (data: { sourceEventId?: string; note?: string }) => client.treasuryEvent.create({
      data: {
        kind: 'ADJUSTMENT_REJECTION', occurredAt: new Date(), actorUserId: approver, note: 'Directo',
        keyHash: randomUUID().replaceAll('-', '').repeat(2), requestHash: randomUUID().replaceAll('-', '').repeat(2), ...data,
      },
    });
    await expect(raw({})).rejects.toThrow(/treasury_event_rejection/u);
    await expect(raw({ sourceEventId: twin, note: ' ' })).rejects.toThrow(/treasury_event_rejection/u);
    await expect(raw({ sourceEventId: rejected })).rejects.toThrow();
    await expect(raw({ sourceEventId: first.id })).rejects.toThrow(/Only an adjustment request/u);
    await service.withdraw(approver, randomUUID(), twin, 'Fin de la prueba');
  });
});

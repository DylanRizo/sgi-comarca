import { randomUUID } from 'node:crypto';

import type { CrmActor, CrmSegmentFilters } from '@sgi/contracts';
import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { activateCrmSaleLinks } from '../src/crm/application/activate-crm-sale-links.js';
import { CrmAnalyticsService } from '../src/crm/application/crm-analytics.service.js';
import { CrmCustomerCommandService } from '../src/crm/application/crm-customer-command.service.js';
import { CrmCustomerReadService } from '../src/crm/application/crm-customer-read.service.js';
import { CrmFollowUpService } from '../src/crm/application/crm-follow-up.service.js';
import { CrmInteractionService } from '../src/crm/application/crm-interaction.service.js';
import { CrmInterestService } from '../src/crm/application/crm-interest.service.js';
import { CrmOpportunityCommandService } from '../src/crm/application/crm-opportunity-command.service.js';
import { segmentWhere } from '../src/crm/application/crm-segment-scope.js';
import { CrmSegmentService } from '../src/crm/application/crm-segment.service.js';
import { prepareCrmStages } from '../src/crm/application/prepare-crm-stages.js';
import { normalizeSegmentFilters } from '../src/crm/domain/crm-segment-input.js';
import { CrmError } from '../src/crm/domain/crm.errors.js';
import { CreateSaleService } from '../src/sales/create-sale.service.js';
import { bootstrapPermissions } from '../../../packages/database/src/bootstrap/manifest.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';

function managuaDay(offsetDays = 0): string {
  const instant = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Managua',
    year: 'numeric',
  }).format(instant);
}

/**
 * ADR-027 CRM-4. Segments are never deleted and the suite owns its temporary
 * database. All data is synthetic.
 */
describe.sequential('ADR-027 CRM segments, export and analytics', () => {
  let client: DatabaseClient;
  let customers: CrmCustomerCommandService;
  let directory: CrmCustomerReadService;
  let segments: CrmSegmentService;
  let analytics: CrmAnalyticsService;
  let opportunities: CrmOpportunityCommandService;
  let interactions: CrmInteractionService;
  let followUps: CrmFollowUpService;
  let interests: CrmInterestService;
  let sales: CreateSaleService;
  let database:
    Awaited<ReturnType<typeof createIntegrationDatabase>> | undefined;
  const users: Record<string, string> = {};
  const logins: Record<string, string> = {};
  const channel: Record<string, string> = {};
  let warehouseId = '';
  let productId = '';

  const user = (name: string): string => {
    const id = users[name];
    if (!id) throw new Error(`Missing fixture user ${name}.`);
    return id;
  };
  const web = (name: string): CrmActor => ({ userId: user(name), via: 'WEB' });
  const key = () => randomUUID();

  async function expectCrmError(promise: Promise<unknown>, code: string) {
    const error = await promise.then(
      () => {
        throw new Error('Expected a CRM error.');
      },
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(CrmError);
    expect((error as CrmError).code).toBe(code);
  }

  async function newCustomer(
    name: string,
    extra: {
      locality?: string;
      sourceChannelId?: string;
      ownerUserId?: string;
      notes?: string;
      phone?: string;
    } = {},
  ): Promise<string> {
    const created = await customers.create(web('manager'), key(), {
      displayName: name,
      kind: 'PERSON',
      ...(extra.locality ? { locality: extra.locality } : {}),
      ...(extra.sourceChannelId
        ? { sourceChannelId: extra.sourceChannelId }
        : {}),
      ...(extra.ownerUserId ? { ownerUserId: extra.ownerUserId } : {}),
      ...(extra.notes ? { notes: extra.notes } : {}),
      ...(extra.phone
        ? {
            contactPoints: [
              { isPrimary: true, kind: 'PHONE' as const, value: extra.phone },
            ],
          }
        : {}),
    });
    return created.id;
  }

  /** Members among the given records only, so other tests never interfere. */
  async function members(
    filters: CrmSegmentFilters,
    among: readonly string[],
  ): Promise<string[]> {
    const where = await segmentWhere(
      client,
      normalizeSegmentFilters(filters),
      new Date(),
    );
    const rows = await client.crmCustomer.findMany({
      select: { id: true },
      where: { AND: [where, { id: { in: [...among] } }] },
    });
    return rows.map((row) => row.id).sort();
  }

  async function sell(customerId: string | null, businessDate = managuaDay()) {
    return sales.create(user('manager'), key(), {
      businessDate,
      items: [{ productId, quantity: '1', warehouseId }],
      status: 'COMPLETED',
      ...(customerId ? { crmCustomerId: customerId } : {}),
    });
  }

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (
      !url ||
      !/^\/sgi_integration_\d+_[a-f0-9]+$/u.test(new URL(url).pathname)
    ) {
      throw new Error('CRM tests require the temporary integration database.');
    }
    database = await createIntegrationDatabase(new URL(url));
    client = createDatabaseClient(database.databaseUrl);
    customers = new CrmCustomerCommandService(client);
    directory = new CrmCustomerReadService(client);
    segments = new CrmSegmentService(client);
    analytics = new CrmAnalyticsService(client);
    opportunities = new CrmOpportunityCommandService(client);
    interactions = new CrmInteractionService(client);
    followUps = new CrmFollowUpService(client);
    interests = new CrmInterestService(client);
    sales = new CreateSaleService(client);
    const codes = [
      'crm.read',
      'crm.manage',
      'crm.export',
      'crm.sales.link',
      'sales.create',
      'sales.read',
      'finances.read',
      'inventory.read',
    ];
    for (const code of codes) {
      const definition = bootstrapPermissions.find(
        (entry) => entry.code === code,
      );
      if (!definition) throw new Error('Missing permission definition.');
      await client.permission.upsert({
        create: definition,
        update: {},
        where: { code },
      });
    }
    const grants: Record<string, string[]> = {
      manager: [
        'crm.read',
        'crm.manage',
        'crm.sales.link',
        'sales.create',
        'sales.read',
        'finances.read',
        'inventory.read',
      ],
      // Maintains segments but cannot see sales.
      seller: ['crm.read', 'crm.manage'],
      exporter: ['crm.read', 'crm.export'],
      salesReader: ['crm.read', 'sales.read'],
      reader: ['crm.read'],
    };
    for (const [name, granted] of Object.entries(grants)) {
      const login = `crm4-${name.toLowerCase()}-${randomUUID().slice(0, 8)}`;
      const created = await client.user.create({
        data: {
          activatedAt: new Date(),
          displayName: `Persona ${name}`,
          loginIdentifier: login,
          status: 'ACTIVE',
        },
        select: { id: true },
      });
      users[name] = created.id;
      logins[name] = login;
      for (const code of granted) {
        const permission = await client.permission.findUniqueOrThrow({
          where: { code },
        });
        await client.userPermission.create({
          data: {
            effect: 'GRANT',
            permissionId: permission.id,
            userId: created.id,
          },
        });
      }
    }
    for (const [code, name, position] of [
      ['CRM4_WA', 'WhatsApp CRM-4', 10],
      ['CRM4_MK', 'Marketplace CRM-4', 20],
    ] as const) {
      const created = await client.crmChannel.create({
        data: { code, name, position },
        select: { id: true },
      });
      channel[code] = created.id;
    }
    await prepareCrmStages(client, logins.manager ?? '', true);
    const warehouse = await client.warehouse.create({
      data: { code: 'CRM4_BODEGA', name: 'Bodega CRM-4' },
      select: { id: true },
    });
    warehouseId = warehouse.id;
    const product = await client.product.create({
      data: { code: 'CRM4_SOFA', name: 'Sofá de prueba CRM-4' },
      select: { id: true },
    });
    productId = product.id;
    await client.inventoryBalance.create({
      data: {
        currentUnitCost: '40.00',
        currentUnitPrice: '100.00',
        productId,
        quantity: '100',
        warehouseId,
      },
    });
  }, 120_000);

  afterAll(async () => {
    try {
      await client?.$disconnect();
    } finally {
      await database?.dispose();
    }
  });

  it('saves shared segments over the closed filter list only', async () => {
    const whatsapp = channel.CRM4_WA ?? '';
    const first = await newCustomer('Segmento Uno', {
      sourceChannelId: whatsapp,
    });
    const second = await newCustomer('Segmento Dos', {
      sourceChannelId: whatsapp,
    });
    await newCustomer('Segmento Tres', {
      sourceChannelId: channel.CRM4_MK ?? '',
    });
    const filters = { channelIds: [whatsapp.toUpperCase()] };
    await expectCrmError(
      segments.create(web('reader'), key(), { filters, name: 'Solo lectura' }),
      'CRM_PERMISSION_DENIED',
    );
    for (const invalid of [
      {},
      { unknownFilter: true },
      { stageId: randomUUID() },
      { waitlistOnly: true },
      { createdWithinDays: 0 },
      { minPurchases: 1.5 },
      { channelIds: [] },
    ]) {
      await expectCrmError(
        segments.create(web('manager'), key(), {
          filters: invalid as CrmSegmentFilters,
          name: 'Inválido',
        }),
        'CRM_REQUEST_INVALID',
      );
    }
    await expectCrmError(
      segments.create(web('manager'), key(), {
        filters: { channelIds: [randomUUID()] },
        name: 'Canal inexistente',
      }),
      'CRM_REFERENCE_INVALID',
    );

    const idempotencyKey = key();
    const request = {
      description: 'Fichas que llegaron por WhatsApp',
      filters,
      name: 'Llegaron por WhatsApp',
    };
    const created = await segments.create(
      web('manager'),
      idempotencyKey,
      request,
    );
    const replay = await segments.create(
      web('manager'),
      idempotencyKey,
      request,
    );
    expect(replay.id).toBe(created.id);
    expect(created).toMatchObject({
      archived: false,
      filters: { channelIds: [whatsapp] },
      memberCount: 2,
      version: 1,
    });
    await expectCrmError(
      segments.create(web('seller'), key(), {
        filters: { relationship: 'PROSPECT' },
        name: 'LLEGARON POR WHATSAPP',
      }),
      'CRM_SEGMENT_NAME_TAKEN',
    );
    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.segment.created', entityId: created.id },
    });
    expect(audit.metadata).toEqual({
      filterKeys: ['channelIds'],
      filterVersion: 1,
      via: 'WEB',
    });

    const listed = await directory.list(web('reader'), {
      segmentId: created.id,
    });
    expect(listed.items.map((item) => item.id).sort()).toEqual(
      [first, second].sort(),
    );
    expect(
      (await segments.list(web('reader'), {})).map((entry) => entry.name),
    ).toContain('Llegaron por WhatsApp');

    const updated = await segments.update(web('seller'), key(), created.id, {
      expectedVersion: 1,
      filters: { channelIds: [whatsapp], relationship: 'PROSPECT' },
    });
    expect(updated.version).toBe(2);
    await expectCrmError(
      segments.update(web('seller'), key(), created.id, {
        expectedVersion: 1,
        name: 'Vieja',
      }),
      'CRM_STALE_UPDATE',
    );
    const archived = await segments.archive(web('seller'), key(), created.id, {
      expectedVersion: 2,
    });
    expect(archived).toMatchObject({ archived: true, memberCount: 0 });
    await expectCrmError(
      segments.update(web('seller'), key(), created.id, {
        expectedVersion: 3,
        name: 'Otra',
      }),
      'CRM_SEGMENT_ARCHIVED',
    );
    await expectCrmError(
      directory.list(web('reader'), { segmentId: created.id }),
      'CRM_SEGMENT_ARCHIVED',
    );
    // An archived name is free again; the archived row stays and never moves.
    await segments.create(web('manager'), key(), request);
    await expect(
      client.$executeRaw`UPDATE crm_segments SET name = 'Cambio', version = version + 1 WHERE id = ${created.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_segments WHERE id = ${created.id}::uuid`,
    ).rejects.toThrow();

    // Before activation the sales section says so instead of showing zeros.
    const inactive = await analytics.summary(web('manager'), {
      from: managuaDay(),
      to: managuaDay(),
    });
    expect(inactive).toMatchObject({ sales: null, salesState: 'NOT_ACTIVE' });
  });

  it('evaluates each filter of the closed list', async () => {
    const tag = randomUUID().slice(0, 6);
    const owned = await newCustomer(`Filtro Dueño ${tag}`, {
      locality: `Granada ${tag}`,
      ownerUserId: user('manager'),
    });
    const loose = await newCustomer(`Filtro Libre ${tag}`, {
      locality: `León ${tag}`,
    });
    const negotiating = await newCustomer(`Filtro Oportunidad ${tag}`);
    const all = [owned, loose, negotiating];
    const stages = await client.crmPipelineStage.findMany({
      orderBy: { position: 'asc' },
      where: { outcome: 'OPEN' },
    });
    const second = stages[1];
    if (!second) throw new Error('Missing stage.');
    await opportunities.create(web('manager'), key(), {
      customerId: negotiating,
      stageId: second.id,
      title: 'Juego de comedor',
    });
    await interests.create(web('manager'), key(), {
      customerId: loose,
      kind: 'WAITLIST',
      productId,
    });
    await interactions.record(web('manager'), key(), owned, {
      direction: 'OUTBOUND',
      kind: 'CALL',
      summary: 'Llamada de prueba',
    });

    expect(await members({ ownerUserId: user('manager') }, all)).toEqual([
      owned,
    ]);
    expect(await members({ ownerUserId: 'UNASSIGNED' }, all)).toEqual(
      [loose, negotiating].sort(),
    );
    expect(await members({ locality: `granada ${tag}` }, all)).toEqual([owned]);
    expect(() => normalizeSegmentFilters({ locality: '%_' })).toThrow(CrmError);
    expect(await members({ hasOpenOpportunity: true }, all)).toEqual([
      negotiating,
    ]);
    expect(
      await members({ hasOpenOpportunity: true, stageId: second.id }, all),
    ).toEqual([negotiating]);
    expect(
      await members(
        { hasOpenOpportunity: true, stageId: stages[0]?.id ?? '' },
        all,
      ),
    ).toEqual([]);
    expect(await members({ hasOpenOpportunity: false }, all)).toEqual(
      [owned, loose].sort(),
    );
    expect(await members({ interestProductId: productId }, all)).toEqual([
      loose,
    ]);
    expect(
      await members({ interestProductId: productId, waitlistOnly: true }, all),
    ).toEqual([loose]);
    expect(await members({ noInteractionForDays: 7 }, all)).toEqual(
      [loose, negotiating].sort(),
    );
    expect(await members({ createdWithinDays: 1 }, all)).toEqual(all.sort());
    expect(
      await members({ relationship: 'PROSPECT', createdWithinDays: 1 }, all),
    ).toEqual(all.sort());
  });

  it('keeps purchase filters behind sales access and evaluates them', async () => {
    const tag = randomUUID().slice(0, 6);
    await activateCrmSaleLinks(client, logins.manager ?? '', true);
    const frequent = await newCustomer(`Compra Frecuente ${tag}`);
    const lapsed = await newCustomer(`Compra Antigua ${tag}`);
    const never = await newCustomer(`Sin Compra ${tag}`);
    const all = [frequent, lapsed, never];
    await sell(frequent);
    await sell(frequent);
    await sell(lapsed, managuaDay(-60));

    expect(await members({ minPurchases: 2 }, all)).toEqual([frequent]);
    expect(await members({ minPurchases: 1 }, all)).toEqual(
      [frequent, lapsed].sort(),
    );
    expect(await members({ purchasedWithinDays: 30 }, all)).toEqual([frequent]);
    expect(await members({ noPurchaseForDays: 30 }, all)).toEqual([lapsed]);
    expect(await members({ relationship: 'PROSPECT' }, all)).toEqual([never]);

    await expectCrmError(
      segments.create(web('seller'), key(), {
        filters: { minPurchases: 2 },
        name: `Frecuentes ${tag}`,
      }),
      'CRM_SEGMENT_FILTER_FORBIDDEN',
    );
    const saved = await segments.create(web('manager'), key(), {
      filters: { noPurchaseForDays: 30 },
      name: `Recuperar ${tag}`,
    });
    // Seeing members needs no sales access: nothing about the sales shows.
    const listed = await directory.list(web('reader'), {
      pageSize: 100,
      segmentId: saved.id,
    });
    expect(listed.items.map((item) => item.id)).toContain(lapsed);
    expect(listed.items.map((item) => item.id)).not.toContain(frequent);
  });

  it('exports a segment as an audited, formula-safe CSV', async () => {
    const tag = randomUUID().slice(0, 6);
    const locality = `Exporta ${tag}`;
    await newCustomer('=HYPERLINK("http://example.invalid")', {
      locality,
      notes: 'Nota privada que no sale',
      phone: '8888-0001',
      sourceChannelId: channel.CRM4_WA ?? '',
    });
    await newCustomer(`Exportable ${tag}`, { locality });
    const segment = await segments.create(web('manager'), key(), {
      filters: { locality },
      name: `Exportar ${tag}`,
    });
    await expectCrmError(
      segments.exportCsv(web('manager'), segment.id),
      'CRM_PERMISSION_DENIED',
    );
    const exported = await segments.exportCsv(web('exporter'), segment.id);
    expect(exported.rowCount).toBe(2);
    expect(exported.filename).toMatch(/^sgi-crm-segmento-\d{8}T\d{6}\.csv$/u);
    const lines = exported.document.trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'Número,Nombre,Tipo,Relación,Canal de origen,Responsable,Localidad,Teléfono,WhatsApp,Correo',
    );
    expect(exported.document).toContain(
      `"'=HYPERLINK(""http://example.invalid"")"`,
    );
    expect(exported.document).toContain('8888-0001');
    expect(exported.document).toContain('WhatsApp CRM-4');
    expect(exported.document).not.toContain('Nota privada');
    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.segment.exported', entityId: segment.id },
    });
    expect(audit.actorUserId).toBe(user('exporter'));
    expect(audit.metadata).toEqual({
      columns: [
        'customerNumber',
        'displayName',
        'kind',
        'relationship',
        'channel',
        'owner',
        'locality',
        'phone',
        'whatsapp',
        'email',
      ],
      rowCount: 2,
      segmentVersion: 1,
      via: 'WEB',
    });
    expect(JSON.stringify(audit.metadata)).not.toContain('HYPERLINK');

    // Above the cap the export is refused, never truncated.
    const bulk = `Lote ${tag}`;
    await client.$executeRaw`
      INSERT INTO crm_customers (id, kind, display_name, search_text, locality, created_by_user_id, updated_at)
      SELECT gen_random_uuid(), 'PERSON', 'Lote ' || n, 'lote ' || n, ${bulk}, ${user('manager')}::uuid, now()
      FROM generate_series(1, 5001) AS n
    `;
    const large = await segments.create(web('manager'), key(), {
      filters: { locality: bulk },
      name: `Lote grande ${tag}`,
    });
    expect(large.memberCount).toBe(5001);
    const before = await client.auditLog.count({
      where: { action: 'crm.segment.exported', entityId: large.id },
    });
    await expectCrmError(
      segments.exportCsv(web('exporter'), large.id),
      'CRM_EXPORT_TOO_LARGE',
    );
    expect(
      await client.auditLog.count({
        where: { action: 'crm.segment.exported', entityId: large.id },
      }),
    ).toBe(before);
  });

  it('measures the portfolio, funnel, activity, sales and demand of a segment', async () => {
    const tag = randomUUID().slice(0, 6);
    const zone = `Zona Analitica ${tag}`;
    const buyer = await newCustomer(`Comprador ${tag}`, {
      locality: zone,
      sourceChannelId: channel.CRM4_WA ?? '',
    });
    const waiting = await newCustomer(`En espera ${tag}`, {
      locality: zone,
      sourceChannelId: channel.CRM4_MK ?? '',
    });
    const open = await newCustomer(`Abierta ${tag}`, { locality: zone });
    await sell(buyer);
    await sell(buyer);
    await sell(null);

    const won = await opportunities.create(web('manager'), key(), {
      customerId: buyer,
      title: 'Ganada',
    });
    await opportunities.win(web('manager'), key(), won.id, {
      expectedVersion: won.version,
    });
    const lost = await opportunities.create(web('manager'), key(), {
      customerId: waiting,
      title: 'Perdida',
    });
    await opportunities.lose(web('manager'), key(), lost.id, {
      expectedVersion: lost.version,
      reason: 'Precio',
    });
    await opportunities.create(web('manager'), key(), {
      customerId: open,
      estimatedAmount: '500',
      title: 'Abierta',
    });
    await interactions.record(web('manager'), key(), waiting, {
      direction: 'INBOUND',
      kind: 'WHATSAPP',
      summary: 'Pregunta por el sofá',
    });
    await interests.create(web('manager'), key(), {
      customerId: waiting,
      kind: 'WAITLIST',
      productId,
    });
    const now = Date.now();
    const onTime = await followUps.create(web('manager'), key(), {
      customerId: waiting,
      dueAt: new Date(now + 3_600_000).toISOString(),
      title: 'A tiempo',
    });
    await followUps.complete(web('manager'), key(), onTime.id, {
      expectedVersion: 1,
    });
    const late = await followUps.create(web('manager'), key(), {
      customerId: open,
      dueAt: new Date(now - 3_600_000).toISOString(),
      title: 'Tarde',
    });
    await followUps.complete(web('manager'), key(), late.id, {
      expectedVersion: 1,
    });
    await followUps.create(web('manager'), key(), {
      customerId: buyer,
      dueAt: new Date(now - 7_200_000).toISOString(),
      title: 'Vencido',
    });
    const segment = await segments.create(web('manager'), key(), {
      filters: { locality: zone },
      name: `Analitica ${tag}`,
    });
    const range = {
      from: managuaDay(-1),
      segmentId: segment.id,
      to: managuaDay(),
    };

    const full = await analytics.summary(web('manager'), range);
    expect(full.segment).toEqual({ id: segment.id, name: `Analitica ${tag}` });
    expect(full.portfolio).toMatchObject({
      activeRecords: 3,
      customers: 1,
      newRecords: 3,
      prospects: 2,
    });
    expect(full.portfolio.byChannel).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          channel: expect.objectContaining({ code: 'CRM4_WA' }),
          conversion: '1.0000',
          customers: 1,
          records: 1,
        }),
        expect.objectContaining({
          channel: null,
          conversion: '0.0000',
          records: 1,
        }),
      ]),
    );
    expect(full.pipeline).toMatchObject({
      amountsVisible: true,
      created: 3,
      lost: 1,
      winRate: '0.5000',
      won: 1,
    });
    expect(full.pipeline.averageDaysToWin).toMatch(/^0\.\d$/u);
    expect(full.pipeline.openByStage[0]).toMatchObject({
      estimatedTotal: '500.00',
      open: 1,
      stage: { code: 'NUEVO' },
    });
    expect(full.activity).toMatchObject({
      byKind: [{ count: 1, kind: 'WHATSAPP' }],
      followUpsCompleted: 2,
      followUpsOnTime: 1,
      followUpsOverdueNow: 1,
      interactions: 1,
      onTimeRatio: '0.5000',
    });
    expect(full.salesState).toBe('VISIBLE');
    expect(full.sales).toMatchObject({
      amountsVisible: true,
      averageRevenuePerCustomer: '200.00',
      linkedRevenue: '200.00',
      linkedSales: 2,
      newCustomers: 1,
      purchasingCustomers: 1,
      repeatCustomers: 1,
    });
    expect(full.sales?.byChannel).toEqual([
      expect.objectContaining({ customers: 1, revenue: '200.00' }),
    ]);
    const coverage = full.sales?.coverage;
    expect(coverage?.unlinkedSales).toBeGreaterThanOrEqual(1);
    expect((coverage?.linkedSales ?? 0) + (coverage?.unlinkedSales ?? 0)).toBe(
      coverage?.totalSales,
    );
    expect(full.demand).toMatchObject({ openInterests: 0, openWaitlist: 1 });
    expect(full.demand.topProducts[0]).toMatchObject({
      product: { code: 'CRM4_SOFA' },
      waitlist: 1,
    });

    // Sales access without finance access: counts, never amounts.
    const counts = await analytics.summary(web('salesReader'), range);
    expect(counts.salesState).toBe('VISIBLE');
    expect(counts.sales).toMatchObject({
      amountsVisible: false,
      averageRevenuePerCustomer: null,
      linkedRevenue: null,
      linkedSales: 2,
    });
    expect(counts.sales?.byChannel[0]?.revenue).toBeNull();
    expect(counts.pipeline.openByStage[0]?.estimatedTotal).toBeNull();
    // CRM access alone: the sales section is hidden, not zero.
    const plain = await analytics.summary(web('reader'), range);
    expect(plain).toMatchObject({ sales: null, salesState: 'HIDDEN' });
    expect(plain.portfolio.activeRecords).toBe(3);

    await expectCrmError(
      analytics.summary(web('reader'), {
        from: managuaDay(),
        to: managuaDay(-1),
      }),
      'CRM_RANGE_INVALID',
    );
    await expectCrmError(
      analytics.summary(web('reader'), {
        from: '2025-01-01',
        to: '2026-12-31',
      }),
      'CRM_RANGE_TOO_WIDE',
    );
    await expectCrmError(
      analytics.summary(web('reader'), {
        from: managuaDay(),
        segmentId: randomUUID(),
        to: managuaDay(),
      }),
      'CRM_SEGMENT_NOT_FOUND',
    );
  });
});

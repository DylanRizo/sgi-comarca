import { randomUUID } from 'node:crypto';

import type { CrmActor } from '@sgi/contracts';
import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CrmCustomerCommandService } from '../src/crm/application/crm-customer-command.service.js';
import { CrmFollowUpService } from '../src/crm/application/crm-follow-up.service.js';
import { CrmInteractionService } from '../src/crm/application/crm-interaction.service.js';
import { CrmOpportunityCommandService } from '../src/crm/application/crm-opportunity-command.service.js';
import { CrmPipelineReadService } from '../src/crm/application/crm-pipeline-read.service.js';
import {
  prepareCrmStages,
  proposedCrmStages,
} from '../src/crm/application/prepare-crm-stages.js';
import { CrmError } from '../src/crm/domain/crm.errors.js';
import { bootstrapPermissions } from '../../../packages/database/src/bootstrap/manifest.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';

/**
 * ADR-027 CRM-2. Pipeline rows, history, interactions and follow-ups cannot
 * be deleted, so the suite owns its temporary database. Data is synthetic.
 */
describe.sequential('ADR-027 CRM pipeline, interactions and follow-ups', () => {
  let client: DatabaseClient;
  let customers: CrmCustomerCommandService;
  let opportunities: CrmOpportunityCommandService;
  let pipeline: CrmPipelineReadService;
  let interactions: CrmInteractionService;
  let followUps: CrmFollowUpService;
  let database:
    Awaited<ReturnType<typeof createIntegrationDatabase>> | undefined;
  const users: Record<string, string> = {};
  const logins: Record<string, string> = {};
  const stage: Record<string, string> = {};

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

  async function newCustomer(name: string): Promise<string> {
    const customer = await customers.create(web('manager'), key(), {
      displayName: name,
      kind: 'PERSON',
    });
    return customer.id;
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
    opportunities = new CrmOpportunityCommandService(client);
    pipeline = new CrmPipelineReadService(client);
    interactions = new CrmInteractionService(client);
    followUps = new CrmFollowUpService(client);
    for (const code of ['crm.read', 'crm.manage', 'finances.read']) {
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
      inactive: ['crm.read', 'crm.manage'],
      manager: ['crm.read', 'crm.manage', 'finances.read'],
      planner: ['crm.read', 'crm.manage'],
      reader: ['crm.read'],
      seller: ['crm.read', 'crm.manage'],
    };
    for (const [name, codes] of Object.entries(grants)) {
      const login = `crm2-${name}-${randomUUID().slice(0, 8)}`;
      const created = await client.user.create({
        data: {
          activatedAt: name === 'inactive' ? null : new Date(),
          displayName: `Persona ${name}`,
          loginIdentifier: login,
          status: name === 'inactive' ? 'DISABLED' : 'ACTIVE',
        },
        select: { id: true },
      });
      users[name] = created.id;
      logins[name] = login;
      for (const code of codes) {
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
  }, 120_000);

  afterAll(async () => {
    try {
      await client?.$disconnect();
    } finally {
      await database?.dispose();
    }
  });

  it('needs the stage catalog, prepared only by an explicit commit', async () => {
    const customerId = await newCustomer('Cliente Embudo Cero');
    await expectCrmError(
      opportunities.create(web('manager'), key(), {
        customerId,
        title: 'Sin etapas',
      }),
      'CRM_STAGE_INVALID',
    );
    const dryRun = await prepareCrmStages(client, logins.manager ?? '');
    expect(dryRun.planned).toHaveLength(proposedCrmStages.length);
    expect(await client.crmPipelineStage.count()).toBe(0);
    await prepareCrmStages(client, logins.manager ?? '', true);
    const stages = await pipeline.stages(web('reader'));
    expect(stages.map(({ code, outcome }) => [code, outcome])).toEqual(
      proposedCrmStages.map(({ code, outcome }) => [code, outcome]),
    );
    for (const entry of stages) stage[entry.code] = entry.id;
  });

  it('creates an opportunity once in the first open stage with its history', async () => {
    const customerId = await newCustomer('Cliente Embudo Uno');
    const request = {
      customerId,
      estimatedAmount: '1500.5',
      expectedCloseDate: '2027-01-15',
      ownerUserId: user('seller'),
      title: 'Juego de sala',
    };
    const idempotencyKey = key();
    const [created, replay] = await Promise.all([
      opportunities.create(web('manager'), idempotencyKey, request),
      opportunities.create(web('manager'), idempotencyKey, request),
    ]);
    expect(replay.id).toBe(created.id);
    expect(created).toMatchObject({
      amountsVisible: true,
      estimatedAmount: '1500.50',
      expectedCloseDate: '2027-01-15',
      owner: { id: user('seller') },
      stage: { code: 'NUEVO' },
      status: 'OPEN',
      version: 1,
    });
    expect(created.opportunityNumber).toMatch(/^OPO-\d{9}$/u);
    expect(created.history).toEqual([
      expect.objectContaining({
        fromStage: null,
        toStage: { id: stage.NUEVO, name: 'Nuevo' },
      }),
    ]);
    // Amounts stay hidden from a reader without finances.read.
    expect(
      (await pipeline.get(web('seller'), created.id)).estimatedAmount,
    ).toBeNull();
    await expectCrmError(
      opportunities.create(web('seller'), key(), { ...request, title: 'Otra' }),
      'CRM_MONEY_PERMISSION_DENIED',
    );
    await expectCrmError(
      opportunities.create(web('reader'), key(), {
        customerId,
        title: 'Solo lectura',
      }),
      'CRM_PERMISSION_DENIED',
    );
    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.opportunity.created', entityId: created.id },
    });
    expect(audit.metadata).toMatchObject({
      hasEstimatedAmount: true,
      stageCode: 'NUEVO',
      via: 'WEB',
    });
    expect(JSON.stringify(audit.metadata)).not.toContain('1500');
  });

  it('moves through open stages, then wins or loses exactly once', async () => {
    const customerId = await newCustomer('Cliente Embudo Dos');
    const opportunity = await opportunities.create(web('seller'), key(), {
      customerId,
      title: 'Comedor',
    });
    await expectCrmError(
      opportunities.move(web('seller'), key(), opportunity.id, {
        expectedVersion: 2,
        stageId: stage.CONTACTADO ?? '',
      }),
      'CRM_STALE_UPDATE',
    );
    await expectCrmError(
      opportunities.move(web('seller'), key(), opportunity.id, {
        expectedVersion: 1,
        stageId: stage.NUEVO ?? '',
      }),
      'CRM_STAGE_INVALID',
    );
    await expectCrmError(
      opportunities.move(web('seller'), key(), opportunity.id, {
        expectedVersion: 1,
        stageId: stage.GANADO ?? '',
      }),
      'CRM_STAGE_INVALID',
    );
    const moved = await opportunities.move(
      web('seller'),
      key(),
      opportunity.id,
      {
        expectedVersion: 1,
        stageId: stage.CONTACTADO ?? '',
      },
    );
    expect(moved).toMatchObject({ stage: { code: 'CONTACTADO' }, version: 2 });
    expect(moved.history.map((change) => change.toStage.name)).toEqual([
      'Nuevo',
      'Contactado',
    ]);

    await expectCrmError(
      opportunities.lose(web('seller'), key(), opportunity.id, {
        expectedVersion: 2,
        reason: '  ',
      }),
      'CRM_REQUEST_INVALID',
    );
    const won = await opportunities.win(web('seller'), key(), opportunity.id, {
      expectedVersion: 2,
    });
    expect(won).toMatchObject({
      closedBy: { id: user('seller') },
      stage: { code: 'GANADO' },
      status: 'WON',
      version: 3,
    });
    await expectCrmError(
      opportunities.move(web('seller'), key(), opportunity.id, {
        expectedVersion: 3,
        stageId: stage.NUEVO ?? '',
      }),
      'CRM_OPPORTUNITY_CLOSED',
    );

    const other = await opportunities.create(web('seller'), key(), {
      customerId,
      title: 'Lámpara',
    });
    const lost = await opportunities.lose(web('seller'), key(), other.id, {
      expectedVersion: 1,
      reason: 'Compró en otra tienda',
    });
    expect(lost).toMatchObject({
      lostReason: 'Compró en otra tienda',
      stage: { code: 'PERDIDO' },
      status: 'LOST',
    });
  });

  it('builds the board with totals only for finance readers', async () => {
    const managerBoard = await pipeline.board(web('manager'), {});
    expect(managerBoard.amountsVisible).toBe(true);
    const columns = new Map(
      managerBoard.columns.map((column) => [column.stage.code, column]),
    );
    expect([...columns.keys()]).toEqual(
      proposedCrmStages.map(({ code }) => code),
    );
    expect(columns.get('NUEVO')?.cards.map((card) => card.title)).toContain(
      'Juego de sala',
    );
    expect(columns.get('NUEVO')?.estimatedTotal).toBe('1500.50');
    expect(columns.get('GANADO')?.cards.map((card) => card.title)).toEqual([
      'Comedor',
    ]);
    expect(columns.get('PERDIDO')?.totalItems).toBe(1);

    const sellerBoard = await pipeline.board(web('seller'), {});
    expect(sellerBoard.amountsVisible).toBe(false);
    for (const column of sellerBoard.columns) {
      expect(column.estimatedTotal).toBeNull();
      for (const card of column.cards) expect(card.estimatedAmount).toBeNull();
    }
    const filtered = await pipeline.board(web('reader'), { q: 'embudo uno' });
    expect(
      filtered.columns.flatMap((column) =>
        column.cards.map((card) => card.title),
      ),
    ).toEqual(['Juego de sala']);
    const owned = await pipeline.board(web('reader'), {
      ownerUserId: user('seller'),
    });
    expect(
      owned.columns.flatMap((column) => column.cards.map((card) => card.title)),
    ).toEqual(['Juego de sala']);
  });

  it('edits open opportunities and gates amounts', async () => {
    const customerId = await newCustomer('Cliente Embudo Tres');
    const opportunity = await opportunities.create(web('seller'), key(), {
      customerId,
      title: 'Ropero',
    });
    const renamed = await opportunities.update(
      web('seller'),
      key(),
      opportunity.id,
      {
        expectedCloseDate: '2027-02-01',
        expectedVersion: 1,
        title: 'Ropero grande',
      },
    );
    expect(renamed).toMatchObject({
      expectedCloseDate: '2027-02-01',
      title: 'Ropero grande',
      version: 2,
    });
    await expectCrmError(
      opportunities.update(web('seller'), key(), opportunity.id, {
        estimatedAmount: '900',
        expectedVersion: 2,
      }),
      'CRM_MONEY_PERMISSION_DENIED',
    );
    const priced = await opportunities.update(
      web('manager'),
      key(),
      opportunity.id,
      { estimatedAmount: '900', expectedVersion: 2 },
    );
    expect(priced).toMatchObject({ estimatedAmount: '900.00', version: 3 });
    const unchanged = await opportunities.update(
      web('manager'),
      key(),
      opportunity.id,
      { estimatedAmount: '900.00', expectedVersion: 3 },
    );
    expect(unchanged.version).toBe(3);
    await expectCrmError(
      opportunities.update(web('seller'), key(), opportunity.id, {
        expectedVersion: 3,
        ownerUserId: user('inactive'),
      }),
      'CRM_REFERENCE_INVALID',
    );
  });

  it('records an append-only timeline without copying it into the audit', async () => {
    const customerId = await newCustomer('Cliente Actividad');
    const otherCustomer = await newCustomer('Cliente Ajeno');
    const opportunity = await opportunities.create(web('seller'), key(), {
      customerId,
      title: 'Cortinas',
    });
    const foreign = await opportunities.create(web('seller'), key(), {
      customerId: otherCustomer,
      title: 'Ajena',
    });
    const first = await interactions.record(web('seller'), key(), customerId, {
      direction: 'INBOUND',
      kind: 'WHATSAPP',
      occurredAt: '2026-12-15T15:00:00Z',
      opportunityId: opportunity.id,
      summary: 'Pregunta por medidas y colores disponibles.',
    });
    expect(first).toMatchObject({
      actor: { id: user('seller') },
      opportunity: { id: opportunity.id },
      recordedVia: 'WEB',
    });
    const note = await interactions.record(
      { userId: user('seller'), via: 'MCP' },
      key(),
      customerId,
      {
        correctsInteractionId: first.id,
        direction: 'INTERNAL',
        kind: 'NOTE',
        summary: 'Corrección: preguntó también por envío.',
      },
    );
    expect(note).toMatchObject({
      correctsInteractionId: first.id,
      recordedVia: 'MCP',
    });
    const timeline = await interactions.list(web('reader'), customerId, {});
    expect(timeline.items.map((item) => item.id)).toEqual([note.id, first.id]);

    for (const [input, code] of [
      [
        { direction: 'OUTBOUND', kind: 'NOTE', summary: 'x' },
        'CRM_REQUEST_INVALID',
      ],
      [
        { direction: 'INTERNAL', kind: 'CALL', summary: 'x' },
        'CRM_REQUEST_INVALID',
      ],
      [
        {
          direction: 'OUTBOUND',
          kind: 'CALL',
          occurredAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          summary: 'Futuro',
        },
        'CRM_REQUEST_INVALID',
      ],
      [
        {
          direction: 'OUTBOUND',
          kind: 'CALL',
          opportunityId: foreign.id,
          summary: 'Ajena',
        },
        'CRM_REFERENCE_INVALID',
      ],
    ] as const) {
      await expectCrmError(
        interactions.record(web('seller'), key(), customerId, input),
        code,
      );
    }
    await expectCrmError(
      interactions.record(web('seller'), key(), otherCustomer, {
        correctsInteractionId: first.id,
        direction: 'INTERNAL',
        kind: 'NOTE',
        summary: 'Cruzada',
      }),
      'CRM_INTERACTION_NOT_FOUND',
    );
    const audits = await client.auditLog.findMany({
      where: { action: 'crm.interaction.recorded' },
    });
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits.map((audit) => audit.metadata))).not.toContain(
      'medidas',
    );
    await expect(
      client.$executeRaw`UPDATE crm_interactions SET summary = 'x' WHERE id = ${first.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_interactions WHERE id = ${first.id}::uuid`,
    ).rejects.toThrow();
  });

  it('runs follow-ups to completion and summarizes them by Managua day', async () => {
    const customerId = await newCustomer('Cliente Seguimiento');
    const opportunity = await opportunities.create(web('planner'), key(), {
      customerId,
      title: 'Sofá',
    });
    // 12:00 in Managua (UTC-6) on 2026-12-17.
    const now = new Date('2026-12-17T18:00:00Z');
    const due = async (dueAt: string, title: string, opportunityId?: string) =>
      followUps.create(web('planner'), key(), {
        customerId,
        dueAt,
        title,
        ...(opportunityId ? { opportunityId } : {}),
      });
    const overdue = await due(
      '2026-12-17T15:00:00Z',
      'Llamar temprano',
      opportunity.id,
    );
    await due('2026-12-17T23:00:00Z', 'Enviar fotos');
    await due('2026-12-19T15:00:00Z', 'Confirmar medidas');
    await due('2027-01-30T15:00:00Z', 'Revisar en enero');
    expect(overdue.assignee.id).toBe(user('planner'));
    expect(await followUps.summary(web('planner'), now)).toEqual({
      dueToday: 1,
      overdue: 1,
      upcoming: 1,
    });
    expect(await followUps.summary(web('reader'), now)).toEqual({
      dueToday: 0,
      overdue: 0,
      upcoming: 0,
    });
    const list = await followUps.list(
      web('reader'),
      { assigneeUserId: user('planner'), status: 'PENDING' },
      now,
    );
    expect(list.items.map((item) => [item.title, item.overdue])).toEqual([
      ['Llamar temprano', true],
      ['Enviar fotos', false],
      ['Confirmar medidas', false],
      ['Revisar en enero', false],
    ]);
    const board = await pipeline.board(web('reader'), { customerId }, now);
    expect(
      board.columns
        .flatMap((column) => column.cards)
        .map((card) => card.overdueFollowUps),
    ).toEqual([1]);

    await expectCrmError(
      followUps.create(web('planner'), key(), {
        assigneeUserId: user('inactive'),
        customerId,
        dueAt: '2026-12-20T15:00:00Z',
        title: 'Inactivo',
      }),
      'CRM_REFERENCE_INVALID',
    );
    const rescheduled = await followUps.update(
      web('planner'),
      key(),
      overdue.id,
      {
        dueAt: '2026-12-18T15:00:00Z',
        expectedVersion: 1,
      },
    );
    expect(rescheduled).toMatchObject({ version: 2 });
    const done = await followUps.complete(web('planner'), key(), overdue.id, {
      expectedVersion: 2,
      outcomeNote: 'Confirmó visita el sábado.',
    });
    expect(done).toMatchObject({
      completedBy: { id: user('planner') },
      outcomeNote: 'Confirmó visita el sábado.',
      status: 'DONE',
      version: 3,
    });
    await expectCrmError(
      followUps.cancel(web('planner'), key(), overdue.id, {
        expectedVersion: 3,
      }),
      'CRM_FOLLOW_UP_CLOSED',
    );
    await expect(
      client.$executeRaw`UPDATE crm_follow_ups SET title = 'x', version = version + 1 WHERE id = ${overdue.id}::uuid`,
    ).rejects.toThrow();
  });

  it('keeps open work from being orphaned by an archive', async () => {
    const customerId = await newCustomer('Cliente Archivable');
    const opportunity = await opportunities.create(web('seller'), key(), {
      customerId,
      title: 'Mesa',
    });
    const followUp = await followUps.create(web('seller'), key(), {
      customerId,
      dueAt: '2026-12-20T15:00:00Z',
      title: 'Llamar',
    });
    await expectCrmError(
      customers.archive(web('manager'), key(), customerId, {
        expectedVersion: 1,
        reason: 'Duplicado',
      }),
      'CRM_CUSTOMER_HAS_OPEN_WORK',
    );
    await opportunities.lose(web('seller'), key(), opportunity.id, {
      expectedVersion: 1,
      reason: 'Sin respuesta',
    });
    await followUps.cancel(web('seller'), key(), followUp.id, {
      expectedVersion: 1,
    });
    await customers.archive(web('manager'), key(), customerId, {
      expectedVersion: 1,
      reason: 'Duplicado',
    });
    await expectCrmError(
      opportunities.create(web('seller'), key(), {
        customerId,
        title: 'Nueva',
      }),
      'CRM_CUSTOMER_ARCHIVED',
    );
    await expectCrmError(
      interactions.record(web('seller'), key(), customerId, {
        direction: 'INTERNAL',
        kind: 'NOTE',
        summary: 'Nota',
      }),
      'CRM_CUSTOMER_ARCHIVED',
    );
    await expectCrmError(
      followUps.create(web('seller'), key(), {
        customerId,
        dueAt: '2026-12-21T15:00:00Z',
        title: 'Otro',
      }),
      'CRM_CUSTOMER_ARCHIVED',
    );
  });

  it('enforces stage coherence, history and finality in PostgreSQL', async () => {
    const customerId = await newCustomer('Cliente Guardas');
    const otherCustomer = await newCustomer('Cliente Guardas Ajeno');
    const opportunity = await opportunities.create(web('seller'), key(), {
      customerId,
      title: 'Guardas',
    });
    await expect(
      client.$executeRaw`UPDATE crm_opportunities SET status = 'WON', closed_at = now(), closed_by_user_id = ${user('seller')}::uuid, version = version + 1 WHERE id = ${opportunity.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`INSERT INTO crm_opportunity_stage_changes (id, opportunity_id, from_stage_id, to_stage_id, actor_user_id, occurred_at) VALUES (${randomUUID()}::uuid, ${opportunity.id}::uuid, ${stage.NUEVO}::uuid, ${stage.NEGOCIACION}::uuid, ${user('seller')}::uuid, now())`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`INSERT INTO crm_follow_ups (id, customer_id, opportunity_id, assignee_user_id, title, due_at, created_by_user_id, updated_at) VALUES (${randomUUID()}::uuid, ${otherCustomer}::uuid, ${opportunity.id}::uuid, ${user('seller')}::uuid, 'Cruzado', now(), ${user('seller')}::uuid, now())`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_opportunities WHERE id = ${opportunity.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`UPDATE crm_pipeline_stages SET outcome = 'WON' WHERE id = ${stage.NUEVO}::uuid`,
    ).rejects.toThrow();
    const won = await opportunities.win(web('seller'), key(), opportunity.id, {
      expectedVersion: 1,
    });
    await expect(
      client.$executeRaw`UPDATE crm_opportunities SET title = 'Cambio', version = version + 1 WHERE id = ${won.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_opportunity_stage_changes WHERE opportunity_id = ${won.id}::uuid`,
    ).rejects.toThrow();
  });
});

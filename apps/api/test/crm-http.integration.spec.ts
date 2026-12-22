import { randomUUID } from 'node:crypto';

import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SessionService } from '../src/auth/application/session.service.js';
import { createApplication } from '../src/bootstrap.js';
import { runBootstrap } from '../../../packages/database/src/bootstrap/run-bootstrap.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';

const host = 'localhost:3001';
const origin = 'http://localhost:3000';

interface Browser {
  cookie: string;
  csrf: string;
}

/**
 * ADR-027 CRM-1 HTTP boundary: private routes, exact permissions, CSRF,
 * idempotency keys and the public error envelope. Synthetic data only.
 */
describe.sequential('ADR-027 CRM HTTP boundary', () => {
  let client: DatabaseClient;
  let app: Awaited<ReturnType<typeof createApplication>>;
  let database:
    Awaited<ReturnType<typeof createIntegrationDatabase>> | undefined;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const browsers: Record<string, Browser> = {};

  async function person(name: string, permissions: string[]): Promise<void> {
    const user = await client.user.create({
      data: {
        activatedAt: new Date(),
        displayName: `Persona ${name}`,
        loginIdentifier: `crm-http-${name}-${randomUUID().slice(0, 8)}`,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    for (const code of permissions) {
      const permission = await client.permission.findUniqueOrThrow({
        select: { id: true },
        where: { code },
      });
      await client.userPermission.create({
        data: { effect: 'GRANT', permissionId: permission.id, userId: user.id },
      });
    }
    const secret = await app.get(SessionService).create(user.id);
    const cookie = `sgi_session=${secret.revealOnce()}`;
    const csrf = await request(app.getHttpServer())
      .get('/api/v1/auth/csrf')
      .set('Host', host)
      .set('Cookie', cookie)
      .expect(200);
    browsers[name] = { cookie, csrf: String(csrf.body.data.csrfToken) };
  }

  const browser = (name: string): Browser => {
    const value = browsers[name];
    if (!value) throw new Error(`Missing browser ${name}.`);
    return value;
  };

  function read(name: string, path: string): request.Test {
    return request(app.getHttpServer())
      .get(path)
      .set('Host', host)
      .set('Cookie', browser(name).cookie);
  }

  function send(
    name: string,
    method: 'patch' | 'post',
    path: string,
    body: object,
    idempotencyKey: string | null = randomUUID(),
  ): request.Test {
    const call = request(app.getHttpServer())
      [method](path)
      .set('Host', host)
      .set('Origin', origin)
      .set('Cookie', browser(name).cookie)
      .set('X-CSRF-Token', browser(name).csrf);
    if (idempotencyKey) call.set('Idempotency-Key', idempotencyKey);
    return call.send(body);
  }

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('Integration database setup is missing.');
    database = await createIntegrationDatabase(new URL(url));
    client = createDatabaseClient(database.databaseUrl);
    await runBootstrap(client);
    process.env.DATABASE_URL = database.databaseUrl;
    app = await createApplication();
    await app.init();
    await person('manager', ['crm.read', 'crm.manage']);
    await person('reader', ['crm.read']);
    await person('outsider', ['sales.read']);
  }, 120_000);

  afterAll(async () => {
    process.env.DATABASE_URL = originalDatabaseUrl;
    try {
      if (app) await app.close();
      await client?.$disconnect();
    } finally {
      await database?.dispose();
    }
  });

  it('keeps every CRM route private and permission-gated', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/crm/customers')
      .set('Host', host)
      .expect(401);
    const denied = await read('outsider', '/api/v1/crm/customers').expect(403);
    expect(denied.body.error.code).toBe('ACCESS_DENIED');
    const listed = await read('reader', '/api/v1/crm/customers').expect(200);
    expect(listed.headers['cache-control']).toBe('no-store');
    expect(listed.body.data).toEqual({
      items: [],
      pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
    });
    await read('reader', '/api/v1/crm/channels').expect(200);
    await read('reader', '/api/v1/crm/assignable-users').expect(403);
    await read('manager', '/api/v1/crm/assignable-users').expect(200);
    await send('reader', 'post', '/api/v1/crm/customers', {
      displayName: 'Cliente HTTP',
      kind: 'PERSON',
    }).expect(403);
  });

  it('requires CSRF, an idempotency key and a whitelisted body', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/crm/customers')
      .set('Host', host)
      .set('Origin', origin)
      .set('Cookie', browser('manager').cookie)
      .set('Idempotency-Key', randomUUID())
      .send({ displayName: 'Cliente HTTP', kind: 'PERSON' })
      .expect(403);
    const missingKey = await send(
      'manager',
      'post',
      '/api/v1/crm/customers',
      { displayName: 'Cliente HTTP', kind: 'PERSON' },
      null,
    ).expect(400);
    expect(missingKey.body.error.code).toBe('CRM_IDEMPOTENCY_KEY_REQUIRED');
    await send('manager', 'post', '/api/v1/crm/customers', {
      displayName: 'Cliente HTTP',
      kind: 'PERSON',
      searchText: 'injected',
    }).expect(400);
    await read('reader', '/api/v1/crm/customers?pageSize=500').expect(400);
    await read('reader', '/api/v1/crm/customers/not-a-uuid').expect(400);
  });

  it('creates, warns about duplicates with safe details, and detects stale edits', async () => {
    const body = {
      contactPoints: [{ kind: 'PHONE', value: '8200-0001' }],
      displayName: 'Cliente HTTP Uno',
      kind: 'PERSON',
    };
    const created = await send(
      'manager',
      'post',
      '/api/v1/crm/customers',
      body,
    ).expect(201);
    const customer = created.body.data as { id: string; version: number };
    expect(created.body.data).toMatchObject({
      relationship: 'PROSPECT',
      version: 1,
    });

    const duplicate = await send('manager', 'post', '/api/v1/crm/customers', {
      ...body,
      displayName: 'Cliente HTTP Dos',
    }).expect(409);
    expect(duplicate.body.error.code).toBe('CRM_POSSIBLE_DUPLICATE');
    expect(duplicate.body.error.details).toEqual([
      {
        archived: false,
        customerNumber: expect.stringMatching(/^CLI-\d{9}$/u),
        displayName: 'Cliente HTTP Uno',
        id: customer.id,
        matchedKinds: ['PHONE'],
      },
    ]);

    const edited = await send(
      'manager',
      'patch',
      `/api/v1/crm/customers/${customer.id}`,
      { expectedVersion: 1, locality: 'Zona Demo' },
    ).expect(200);
    expect(edited.body.data).toMatchObject({
      locality: 'Zona Demo',
      version: 2,
    });
    const stale = await send(
      'manager',
      'patch',
      `/api/v1/crm/customers/${customer.id}`,
      { expectedVersion: 1, locality: 'Otra zona' },
    ).expect(409);
    expect(stale.body.error.code).toBe('CRM_STALE_UPDATE');

    const missing = await read(
      'reader',
      `/api/v1/crm/customers/${randomUUID()}`,
    ).expect(404);
    expect(missing.body.error.code).toBe('CRM_CUSTOMER_NOT_FOUND');

    await send(
      'manager',
      'post',
      `/api/v1/crm/customers/${customer.id}/archive`,
      { expectedVersion: 2, reason: 'Prueba HTTP' },
    ).expect(201);
    await send(
      'manager',
      'post',
      `/api/v1/crm/customers/${customer.id}/restore`,
      { expectedVersion: 3 },
    ).expect(201);
  });

  it('exposes the CRM-2 pipeline and follow-ups behind the same guards', async () => {
    const board = await read('reader', '/api/v1/crm/pipeline/board').expect(
      200,
    );
    expect(board.body.data).toEqual({
      amountsVisible: false,
      closedWindowDays: 30,
      columns: [],
    });
    await read('outsider', '/api/v1/crm/pipeline/board').expect(403);
    const summary = await read(
      'reader',
      '/api/v1/crm/follow-ups/summary',
    ).expect(200);
    expect(summary.body.data).toEqual({ dueToday: 0, overdue: 0, upcoming: 0 });

    const created = await send('manager', 'post', '/api/v1/crm/customers', {
      displayName: 'Cliente HTTP Embudo',
      kind: 'BUSINESS',
    }).expect(201);
    const customerId = String(created.body.data.id);
    await send('reader', 'post', '/api/v1/crm/opportunities', {
      customerId,
      title: 'Sin permiso',
    }).expect(403);
    const money = await send('manager', 'post', '/api/v1/crm/opportunities', {
      customerId,
      estimatedAmount: '100',
      title: 'Con monto',
    }).expect(403);
    expect(money.body.error.code).toBe('CRM_MONEY_PERMISSION_DENIED');
    const noStages = await send(
      'manager',
      'post',
      '/api/v1/crm/opportunities',
      {
        customerId,
        title: 'Sin etapas',
      },
    ).expect(422);
    expect(noStages.body.error.code).toBe('CRM_STAGE_INVALID');
    await send(
      'manager',
      'post',
      `/api/v1/crm/customers/${customerId}/interactions`,
      {
        direction: 'OUTBOUND',
        kind: 'NOTE',
        summary: 'Incoherente',
      },
    ).expect(400);
    const note = await send(
      'manager',
      'post',
      `/api/v1/crm/customers/${customerId}/interactions`,
      { direction: 'INTERNAL', kind: 'NOTE', summary: 'Primera nota' },
    ).expect(201);
    expect(note.body.data).toMatchObject({ kind: 'NOTE', recordedVia: 'WEB' });
    const followUp = await send('manager', 'post', '/api/v1/crm/follow-ups', {
      customerId,
      dueAt: '2027-01-05T15:00:00Z',
      title: 'Llamar',
    }).expect(201);
    const archive = await send(
      'manager',
      'post',
      `/api/v1/crm/customers/${customerId}/archive`,
      { expectedVersion: 1, reason: 'Prueba' },
    ).expect(409);
    expect(archive.body.error.code).toBe('CRM_CUSTOMER_HAS_OPEN_WORK');
    await send(
      'manager',
      'post',
      `/api/v1/crm/follow-ups/${String(followUp.body.data.id)}/complete`,
      { expectedVersion: 1, outcomeNote: 'Hecho' },
    ).expect(201);
  });
});

import { randomUUID } from 'node:crypto';

import type { CrmActor } from '@sgi/contracts';
import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CrmCustomerCommandService } from '../src/crm/application/crm-customer-command.service.js';
import { CrmCustomerReadService } from '../src/crm/application/crm-customer-read.service.js';
import {
  prepareCrmChannels,
  proposedCrmChannels,
} from '../src/crm/application/prepare-crm-channels.js';
import { CrmError } from '../src/crm/domain/crm.errors.js';
import { bootstrapPermissions } from '../../../packages/database/src/bootstrap/manifest.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';

/**
 * ADR-027 CRM-1. Customer rows cannot be deleted, so the suite owns its own
 * temporary database. Every name, phone and address here is synthetic.
 */
describe.sequential('ADR-027 CRM customer directory', () => {
  let client: DatabaseClient;
  let commands: CrmCustomerCommandService;
  let reads: CrmCustomerReadService;
  let database:
    Awaited<ReturnType<typeof createIntegrationDatabase>> | undefined;
  const users: Record<string, string> = {};
  const logins: Record<string, string> = {};

  const user = (name: string): string => {
    const id = users[name];
    if (!id) throw new Error(`Missing fixture user ${name}.`);
    return id;
  };
  const web = (name: string): CrmActor => ({ userId: user(name), via: 'WEB' });
  const key = () => randomUUID();

  async function expectCrmError(
    promise: Promise<unknown>,
    code: string,
  ): Promise<CrmError> {
    const error = await promise.then(
      () => {
        throw new Error('Expected a CRM error.');
      },
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(CrmError);
    expect((error as CrmError).code).toBe(code);
    return error as CrmError;
  }

  async function grant(
    name: string,
    code: string,
    effect: 'DENY' | 'GRANT' = 'GRANT',
  ) {
    const permission = await client.permission.findUniqueOrThrow({
      select: { id: true },
      where: { code },
    });
    await client.userPermission.create({
      data: { effect, permissionId: permission.id, userId: users[name] ?? '' },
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
    commands = new CrmCustomerCommandService(client);
    reads = new CrmCustomerReadService(client);
    for (const code of ['crm.read', 'crm.manage']) {
      const definition = bootstrapPermissions.find(
        (entry) => entry.code === code,
      );
      if (!definition) throw new Error('Missing CRM permission definition.');
      await client.permission.upsert({
        create: definition,
        update: {},
        where: { code },
      });
    }
    for (const name of [
      'manager',
      'reader',
      'denied',
      'inactive',
      'outsider',
      'owner',
    ]) {
      const login = `crm-${name}-${randomUUID().slice(0, 8)}`;
      const user = await client.user.create({
        data: {
          activatedAt: name === 'inactive' ? null : new Date(),
          displayName: `Persona ${name}`,
          loginIdentifier: login,
          status: name === 'inactive' ? 'DISABLED' : 'ACTIVE',
        },
        select: { id: true },
      });
      users[name] = user.id;
      logins[name] = login;
    }
    await grant('manager', 'crm.read');
    await grant('manager', 'crm.manage');
    await grant('reader', 'crm.read');
    // A direct DENY prevails over a role that grants the permission. The role
    // exists only in this temporary database.
    const role = await client.role.create({
      data: {
        code: ('CRM_TEST_' + randomUUID().slice(0, 8)).toUpperCase(),
        name: 'CRM test',
      },
    });
    const manage = await client.permission.findUniqueOrThrow({
      where: { code: 'crm.manage' },
    });
    await client.rolePermission.create({
      data: { permissionId: manage.id, roleId: role.id },
    });
    await client.userRole.create({
      data: { roleId: role.id, userId: user('denied') },
    });
    await grant('denied', 'crm.read');
    await grant('denied', 'crm.manage', 'DENY');
    await grant('inactive', 'crm.manage');
  }, 120_000);

  afterAll(async () => {
    try {
      await client?.$disconnect();
    } finally {
      await database?.dispose();
    }
  });

  it('prepares the proposed channel catalog only on an explicit commit', async () => {
    await expect(
      prepareCrmChannels(client, logins.reader ?? '', true),
    ).rejects.toMatchObject({ code: 'CRM_CHANNELS_PERMISSION_DENIED' });
    const dryRun = await prepareCrmChannels(client, logins.manager ?? '');
    expect(dryRun).toMatchObject({ created: 0, mode: 'dry-run' });
    expect(dryRun.planned).toHaveLength(proposedCrmChannels.length);
    expect(await client.crmChannel.count()).toBe(0);

    const committed = await prepareCrmChannels(
      client,
      logins.manager ?? '',
      true,
    );
    expect(committed.created).toBe(proposedCrmChannels.length);
    expect(
      await client.auditLog.count({
        where: { action: 'crm.channel_prepared' },
      }),
    ).toBe(proposedCrmChannels.length);
    expect(
      await prepareCrmChannels(client, logins.manager ?? ''),
    ).toMatchObject({ planned: [], unchanged: proposedCrmChannels.length });
    expect(await reads.channels(web('reader'))).toHaveLength(
      proposedCrmChannels.length,
    );
  });

  it('creates a prospect once, numbered by sequence, audited without personal data', async () => {
    const whatsapp = await client.crmChannel.findUniqueOrThrow({
      where: { code: 'WHATSAPP' },
    });
    const request = {
      contactPoints: [
        { kind: 'PHONE' as const, value: '+505 8100-0001' },
        { kind: 'WHATSAPP' as const, value: '8100 0001', label: 'Personal' },
      ],
      displayName: '  Cliente   Sintético Uno ',
      kind: 'PERSON' as const,
      locality: 'Ciudad Ficticia',
      notes: 'Prefiere entregas por la tarde.',
      ownerUserId: user('owner'),
      sourceChannelId: whatsapp.id,
    };
    const idempotencyKey = key();
    const [first, second] = await Promise.all([
      commands.create(web('manager'), idempotencyKey, request),
      commands.create(web('manager'), idempotencyKey, request),
    ]);
    expect(second.id).toBe(first.id);
    expect(first).toMatchObject({
      archived: false,
      displayName: 'Cliente Sintético Uno',
      kind: 'PERSON',
      owner: { displayName: 'Persona owner', id: user('owner') },
      primaryContact: { kind: 'WHATSAPP', value: '8100 0001' },
      relationship: 'PROSPECT',
      sourceChannel: { code: 'WHATSAPP' },
      version: 1,
    });
    expect(first.customerNumber).toMatch(/^CLI-\d{9}$/u);
    expect(first.contactPoints).toHaveLength(2);
    expect(await client.crmCustomer.count()).toBe(1);

    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.customer.created', entityId: first.id },
    });
    expect(audit.actorUserId).toBe(user('manager'));
    expect(audit.beforeData).toBeNull();
    expect(audit.afterData).toBeNull();
    expect(audit.metadata).toMatchObject({
      contactPointCount: 2,
      kind: 'PERSON',
      via: 'WEB',
    });
    const serialized = JSON.stringify(audit.metadata);
    for (const value of ['Sintético', '8100', 'Ficticia', 'tarde']) {
      expect(serialized).not.toContain(value);
    }
    const command = await client.crmCommand.findFirstOrThrow({
      where: { operation: 'crm.customer.create' },
    });
    expect(command.result).toEqual({ customerId: first.id, version: 1 });
    expect(command.keyHash).not.toContain(idempotencyKey);

    await expectCrmError(
      commands.create(web('manager'), idempotencyKey, {
        ...request,
        displayName: 'Otro nombre',
      }),
      'CRM_IDEMPOTENCY_KEY_REUSED',
    );
    await expectCrmError(
      commands.create(web('manager'), undefined, request),
      'CRM_IDEMPOTENCY_KEY_REQUIRED',
    );
    await expectCrmError(
      commands.create(web('manager'), 'short', request),
      'CRM_IDEMPOTENCY_KEY_INVALID',
    );
  });

  it('warns about a shared phone or WhatsApp number until acknowledged', async () => {
    const request = {
      contactPoints: [{ kind: 'WHATSAPP' as const, value: '(505) 8100-0001' }],
      displayName: 'Cliente Sintético Dos',
      kind: 'PERSON' as const,
    };
    const warning = await expectCrmError(
      commands.create(web('manager'), key(), request),
      'CRM_POSSIBLE_DUPLICATE',
    );
    expect(warning.duplicates).toEqual([
      expect.objectContaining({
        archived: false,
        displayName: 'Cliente Sintético Uno',
        matchedKinds: ['PHONE'],
      }),
    ]);
    expect(await client.crmCustomer.count()).toBe(1);
    const created = await commands.create(web('manager'), key(), {
      ...request,
      acknowledgeDuplicates: true,
    });
    expect(created.customerNumber).not.toBe(
      warning.duplicates[0]?.customerNumber,
    );
    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.customer.created', entityId: created.id },
    });
    expect(audit.metadata).toMatchObject({ duplicatesAcknowledged: true });
  });

  it('updates with optimistic versions and preserves contact history', async () => {
    const customer = await commands.create(web('manager'), key(), {
      contactPoints: [
        { kind: 'EMAIL', value: 'tres@example.com' },
        { kind: 'PHONE', value: '8100-0003' },
      ],
      displayName: 'Cliente Sintético Tres',
      kind: 'BUSINESS',
    });
    const email = customer.contactPoints.find(
      (point) => point.kind === 'EMAIL',
    );
    const phone = customer.contactPoints.find(
      (point) => point.kind === 'PHONE',
    );
    if (!email || !phone) throw new Error('Missing seeded contacts.');

    await expectCrmError(
      commands.update(web('manager'), key(), customer.id, {
        displayName: 'Nombre nuevo',
        expectedVersion: 2,
      }),
      'CRM_STALE_UPDATE',
    );
    const unchanged = await commands.update(
      web('manager'),
      key(),
      customer.id,
      {
        displayName: 'Cliente Sintético Tres',
        expectedVersion: 1,
      },
    );
    expect(unchanged.version).toBe(1);
    expect(
      await client.auditLog.count({
        where: { action: 'crm.customer.updated', entityId: customer.id },
      }),
    ).toBe(0);

    const updated = await commands.update(web('manager'), key(), customer.id, {
      contactPoints: [
        { id: email.id, kind: 'EMAIL', label: 'Ventas', value: email.value },
        // Same number formatted differently keeps the original point.
        { kind: 'PHONE', value: '81000003' },
        { kind: 'INSTAGRAM', value: '@cliente.tres' },
      ],
      displayName: 'Cliente Sintético Tres S.A.',
      expectedVersion: 1,
      locality: 'Barrio Demo',
      ownerUserId: user('owner'),
    });
    expect(updated.version).toBe(2);
    expect(updated.contactPoints.map((point) => point.id)).toEqual(
      expect.arrayContaining([email.id, phone.id]),
    );
    expect(updated.contactPoints).toHaveLength(3);
    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.customer.updated', entityId: customer.id },
    });
    expect(audit.metadata).toMatchObject({
      changedFields: ['displayName', 'ownerUserId', 'locality'],
      contactPointsAdded: 1,
      contactPointsRelabeled: 1,
      contactPointsRemoved: 0,
      version: 2,
    });
    expect(JSON.stringify(audit.metadata)).not.toContain('cliente.tres');

    await expectCrmError(
      commands.update(web('manager'), key(), customer.id, {
        contactPoints: [
          { id: email.id, kind: 'EMAIL', value: 'otra@example.com' },
        ],
        expectedVersion: 2,
      }),
      'CRM_CONTACT_POINT_IMMUTABLE',
    );

    const trimmed = await commands.update(web('manager'), key(), customer.id, {
      contactPoints: [{ id: email.id, kind: 'EMAIL', value: email.value }],
      expectedVersion: 2,
    });
    expect(trimmed.contactPoints.map((point) => point.id)).toEqual([email.id]);
    const removed = await client.crmContactPoint.findMany({
      where: { customerId: customer.id, removedAt: { not: null } },
    });
    expect(removed).toHaveLength(2);
    expect(
      removed.every((point) => point.removedByUserId === user('manager')),
    ).toBe(true);

    // The removed number is searchable no more.
    const search = await reads.list(web('reader'), { q: '81000003' });
    expect(search.items.map((item) => item.id)).not.toContain(customer.id);
  });

  it('archives and restores without deleting, and hides archived records by default', async () => {
    const customer = await commands.create(web('manager'), key(), {
      displayName: 'Cliente Sintético Cuatro',
      kind: 'PERSON',
    });
    await expectCrmError(
      commands.archive(web('manager'), key(), customer.id, {
        expectedVersion: 1,
        reason: '   ',
      }),
      'CRM_REQUEST_INVALID',
    );
    const archived = await commands.archive(
      web('manager'),
      key(),
      customer.id,
      {
        expectedVersion: 1,
        reason: 'Registro de prueba duplicado',
      },
    );
    expect(archived).toMatchObject({
      archived: true,
      archiveReason: 'Registro de prueba duplicado',
      archivedBy: { id: user('manager') },
      version: 2,
    });
    await expectCrmError(
      commands.update(web('manager'), key(), customer.id, {
        displayName: 'No permitido',
        expectedVersion: 2,
      }),
      'CRM_CUSTOMER_ARCHIVED',
    );
    const hidden = await reads.list(web('reader'), { q: 'cuatro' });
    expect(hidden.items).toHaveLength(0);
    const shown = await reads.list(web('reader'), {
      includeArchived: true,
      q: 'cuatro',
    });
    expect(shown.items.map((item) => item.id)).toEqual([customer.id]);

    const restored = await commands.restore(
      web('manager'),
      key(),
      customer.id,
      {
        expectedVersion: 2,
      },
    );
    expect(restored).toMatchObject({
      archived: false,
      archiveReason: null,
      archivedAt: null,
      version: 3,
    });
    await expectCrmError(
      commands.restore(web('manager'), key(), customer.id, {
        expectedVersion: 3,
      }),
      'CRM_CUSTOMER_NOT_ARCHIVED',
    );
    expect(
      await client.auditLog.count({
        where: {
          action: { in: ['crm.customer.archived', 'crm.customer.restored'] },
          entityId: customer.id,
        },
      }),
    ).toBe(2);
  });

  it('authorizes every read and command against current permissions', async () => {
    const request = {
      displayName: 'Cliente Sintético Cinco',
      kind: 'PERSON' as const,
    };
    for (const name of ['reader', 'denied', 'inactive', 'outsider']) {
      await expectCrmError(
        commands.create(web(name), key(), request),
        'CRM_PERMISSION_DENIED',
      );
    }
    await expectCrmError(
      reads.list(web('outsider'), {}),
      'CRM_PERMISSION_DENIED',
    );
    await expectCrmError(
      reads.assignableUsers(web('reader')),
      'CRM_PERMISSION_DENIED',
    );
    expect((await reads.list(web('reader'), {})).items.length).toBeGreaterThan(
      0,
    );
    await expectCrmError(
      commands.create({ userId: 'not-a-uuid', via: 'WEB' }, key(), request),
      'CRM_REQUEST_INVALID',
    );
    await expectCrmError(
      commands.create(
        { userId: user('manager'), via: 'EMAIL' as never },
        key(),
        request,
      ),
      'CRM_REQUEST_INVALID',
    );

    const viaMcp = await commands.create(
      { userId: user('manager'), via: 'MCP' },
      key(),
      request,
    );
    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.customer.created', entityId: viaMcp.id },
    });
    expect(audit.metadata).toMatchObject({ via: 'MCP' });

    const assignable = await reads.assignableUsers(web('manager'));
    expect(assignable.map((user) => user.id)).not.toContain(user('inactive'));
    expect(Object.keys(assignable[0] ?? {}).sort()).toEqual([
      'displayName',
      'id',
    ]);
  });

  it('accepts only active owners and active channels as new references', async () => {
    const tiktok = await client.crmChannel.update({
      data: { active: false },
      where: { code: 'TIKTOK' },
    });
    await expectCrmError(
      commands.create(web('manager'), key(), {
        displayName: 'Cliente Sintético Seis',
        kind: 'PERSON',
        sourceChannelId: tiktok.id,
      }),
      'CRM_REFERENCE_INVALID',
    );
    await expectCrmError(
      commands.create(web('manager'), key(), {
        displayName: 'Cliente Sintético Seis',
        kind: 'PERSON',
        ownerUserId: user('inactive'),
      }),
      'CRM_REFERENCE_INVALID',
    );
    await expectCrmError(
      reads.get(web('reader'), randomUUID()),
      'CRM_CUSTOMER_NOT_FOUND',
    );
  });

  it('searches without accents or formatting and filters server-side', async () => {
    const byName = await reads.list(web('reader'), { q: 'SINTETICO uno' });
    expect(byName.items.map((item) => item.displayName)).toEqual([
      'Cliente Sintético Uno',
    ]);
    const byPhone = await reads.list(web('reader'), { q: '81000001' });
    expect(byPhone.items.map((item) => item.displayName).sort()).toEqual([
      'Cliente Sintético Dos',
      'Cliente Sintético Uno',
    ]);
    const number = byName.items[0]?.customerNumber ?? '';
    const byNumber = await reads.list(web('reader'), {
      q: number.toLowerCase(),
    });
    expect(byNumber.items.map((item) => item.customerNumber)).toEqual([number]);
    const wildcard = await reads.list(web('reader'), { q: '%' });
    expect(wildcard.pagination.totalItems).toBe(
      (await reads.list(web('reader'), {})).pagination.totalItems,
    );

    const owned = await reads.list(web('reader'), {
      ownerUserId: user('owner'),
    });
    expect(owned.items.map((item) => item.displayName).sort()).toEqual([
      'Cliente Sintético Tres S.A.',
      'Cliente Sintético Uno',
    ]);
    const channel = await client.crmChannel.findUniqueOrThrow({
      where: { code: 'WHATSAPP' },
    });
    expect(
      (await reads.list(web('reader'), { channelId: channel.id })).items,
    ).toHaveLength(1);
    expect(
      (await reads.list(web('reader'), { locality: 'barrio' })).items,
    ).toHaveLength(1);
    expect(
      (await reads.list(web('reader'), { relationship: 'CUSTOMER' })).items,
    ).toHaveLength(0);

    const firstPage = await reads.list(web('reader'), { page: 1, pageSize: 2 });
    const secondPage = await reads.list(web('reader'), {
      page: 2,
      pageSize: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pagination.totalItems).toBeGreaterThan(2);
    expect(secondPage.items[0]?.id).not.toBe(firstPage.items[0]?.id);
    await expectCrmError(
      reads.list(web('reader'), { pageSize: 101 }),
      'CRM_REQUEST_INVALID',
    );
  });

  it('enforces no deletion, stable identity and versioned updates in PostgreSQL', async () => {
    const customer = await client.crmCustomer.findFirstOrThrow({
      select: { id: true, version: true },
    });
    const point = await client.crmContactPoint.findFirstOrThrow({
      where: { removedAt: null },
    });
    await expect(
      client.$executeRaw`DELETE FROM crm_customers WHERE id = ${customer.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`UPDATE crm_customers SET customer_number = 'CLI-999999999', version = version + 1 WHERE id = ${customer.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`UPDATE crm_customers SET display_name = 'Sin versión' WHERE id = ${customer.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`UPDATE crm_contact_points SET value = '8199-9999' WHERE id = ${point.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_contact_points WHERE id = ${point.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_commands`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_channels WHERE code = 'OTRO'`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`
        UPDATE crm_customers
        SET archived_at = now(), version = version + 1
        WHERE id = ${customer.id}::uuid
      `,
    ).rejects.toThrow();
  });
});

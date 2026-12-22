import { randomUUID } from 'node:crypto';

import type { CreateSaleRequest, CrmActor } from '@sgi/contracts';
import { createDatabaseClient, type DatabaseClient } from '@sgi/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  activateCrmSaleLinks,
  CrmSaleLinkActivationError,
} from '../src/crm/application/activate-crm-sale-links.js';
import { CrmCustomerCommandService } from '../src/crm/application/crm-customer-command.service.js';
import { CrmCustomerReadService } from '../src/crm/application/crm-customer-read.service.js';
import { CrmInterestService } from '../src/crm/application/crm-interest.service.js';
import { CrmOpportunityCommandService } from '../src/crm/application/crm-opportunity-command.service.js';
import { CrmSaleLinkService } from '../src/crm/application/crm-sale-link.service.js';
import { prepareCrmStages } from '../src/crm/application/prepare-crm-stages.js';
import { CrmError } from '../src/crm/domain/crm.errors.js';
import { CreateSaleService } from '../src/sales/create-sale.service.js';
import { SaleLifecycleService } from '../src/sales/sale-lifecycle.service.js';
import { SaleError } from '../src/sales/sale.errors.js';
import { bootstrapPermissions } from '../../../packages/database/src/bootstrap/manifest.js';
import { createIntegrationDatabase } from '../../../packages/database/test/integration-global-setup.js';

/**
 * ADR-027 CRM-3. Links, settings and interests cannot be deleted, so the
 * suite owns its temporary database. All data is synthetic.
 */
describe.sequential('ADR-027 CRM sale links, purchases and waitlist', () => {
  let client: DatabaseClient;
  let customers: CrmCustomerCommandService;
  let directory: CrmCustomerReadService;
  let opportunities: CrmOpportunityCommandService;
  let links: CrmSaleLinkService;
  let interests: CrmInterestService;
  let sales: CreateSaleService;
  let lifecycle: SaleLifecycleService;
  let database:
    Awaited<ReturnType<typeof createIntegrationDatabase>> | undefined;
  const users: Record<string, string> = {};
  const logins: Record<string, string> = {};
  let warehouseId = '';
  let productId = '';
  let otherProductId = '';
  let inactiveProductId = '';
  let preActivationSaleId = '';

  const user = (name: string): string => {
    const id = users[name];
    if (!id) throw new Error(`Missing fixture user ${name}.`);
    return id;
  };
  const web = (name: string): CrmActor => ({ userId: user(name), via: 'WEB' });
  const key = () => randomUUID();

  async function rejection(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      () => {
        throw new Error('Expected a rejection.');
      },
      (caught: unknown) => caught,
    );
  }

  async function expectCrmError(promise: Promise<unknown>, code: string) {
    const error = await rejection(promise);
    expect(error).toBeInstanceOf(CrmError);
    expect((error as CrmError).code).toBe(code);
  }

  async function expectSaleError(promise: Promise<unknown>, code: string) {
    const error = await rejection(promise);
    expect(error).toBeInstanceOf(SaleError);
    expect((error as SaleError).code).toBe(code);
  }

  async function newCustomer(name: string): Promise<string> {
    const customer = await customers.create(web('manager'), key(), {
      displayName: name,
      kind: 'PERSON',
    });
    return customer.id;
  }

  function saleRequest(extra: Partial<CreateSaleRequest> = {}) {
    return {
      businessDate: new Date().toISOString().slice(0, 10),
      items: [{ productId, quantity: '1', warehouseId }],
      status: 'COMPLETED' as const,
      ...extra,
    };
  }

  async function stock(): Promise<string> {
    const balance = await client.inventoryBalance.findUniqueOrThrow({
      select: { quantity: true },
      where: { productId_warehouseId: { productId, warehouseId } },
    });
    return balance.quantity.toString();
  }

  async function relationship(customerId: string) {
    return (await directory.get(web('reader'), customerId)).relationship;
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
    opportunities = new CrmOpportunityCommandService(client);
    links = new CrmSaleLinkService(client);
    interests = new CrmInterestService(client);
    sales = new CreateSaleService(client);
    lifecycle = new SaleLifecycleService(client);
    const codes = [
      'crm.read',
      'crm.manage',
      'crm.sales.link',
      'sales.create',
      'sales.read',
      'sales.cancel',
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
      // Everything, including money and stock.
      manager: [
        'crm.read',
        'crm.manage',
        'crm.sales.link',
        'sales.create',
        'sales.read',
        'sales.cancel',
        'finances.read',
        'inventory.read',
      ],
      // Sells and links, but sees no money or stock.
      seller: [
        'crm.read',
        'crm.manage',
        'crm.sales.link',
        'sales.create',
        'sales.read',
      ],
      // Sells, but cannot name a CRM customer.
      cashier: ['crm.read', 'sales.create', 'sales.read'],
      // Links, but cannot see sales.
      linker: ['crm.read', 'crm.manage', 'crm.sales.link'],
      reader: ['crm.read', 'sales.read'],
    };
    for (const [name, granted] of Object.entries(grants)) {
      const login = `crm3-${name}-${randomUUID().slice(0, 8)}`;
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
    const warehouse = await client.warehouse.create({
      data: { code: 'CRM3_BODEGA', name: 'Bodega CRM-3' },
      select: { id: true },
    });
    warehouseId = warehouse.id;
    const product = await client.product.create({
      data: { code: 'CRM3_SILLA', name: 'Silla de prueba CRM-3' },
      select: { id: true },
    });
    productId = product.id;
    const other = await client.product.create({
      data: { code: 'CRM3_MESA', name: 'Mesa de prueba CRM-3' },
      select: { id: true },
    });
    otherProductId = other.id;
    const inactive = await client.product.create({
      data: {
        active: false,
        code: 'CRM3_RETIRADO',
        name: 'Producto retirado CRM-3',
      },
      select: { id: true },
    });
    inactiveProductId = inactive.id;
    await client.inventoryBalance.create({
      data: {
        currentUnitCost: '40.00',
        currentUnitPrice: '100.00',
        productId,
        quantity: '50',
        warehouseId,
      },
    });
    await client.inventoryBalance.create({
      data: {
        currentUnitCost: '80.00',
        currentUnitPrice: '250.00',
        productId: otherProductId,
        quantity: '0',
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

  it('keeps sale links off until one explicit, audited activation', async () => {
    const customerId = await newCustomer('Cliente Antes de Activar');
    const before = await sales.create(user('seller'), key(), saleRequest());
    preActivationSaleId = before.id;
    expect(await links.settings(web('reader'))).toEqual({
      active: false,
      saleLinkFrom: null,
    });
    const salesBefore = await client.sale.count();
    await expectSaleError(
      sales.create(
        user('seller'),
        key(),
        saleRequest({ crmCustomerId: customerId }),
      ),
      'SALE_CUSTOMER_LINK_INVALID',
    );
    expect(await client.sale.count()).toBe(salesBefore);
    await expectCrmError(
      links.link(web('seller'), key(), before.id, {
        customerId,
        note: 'Venta anterior',
      }),
      'CRM_SALE_LINKS_NOT_ACTIVE',
    );

    const denied = await rejection(
      activateCrmSaleLinks(client, logins.reader ?? '', true),
    );
    expect(denied).toBeInstanceOf(CrmSaleLinkActivationError);
    const dryRun = await activateCrmSaleLinks(client, logins.manager ?? '');
    expect(dryRun).toEqual({
      alreadyActive: false,
      mode: 'dry-run',
      saleLinkFrom: null,
    });
    expect(await client.crmSettings.count()).toBe(0);
    const activated = await activateCrmSaleLinks(
      client,
      logins.manager ?? '',
      true,
    );
    expect(activated.alreadyActive).toBe(false);
    const again = await activateCrmSaleLinks(
      client,
      logins.manager ?? '',
      true,
    );
    expect(again).toEqual({
      alreadyActive: true,
      mode: 'commit',
      saleLinkFrom: activated.saleLinkFrom,
    });
    expect(
      await client.auditLog.count({
        where: { action: 'crm.sale_links_activated' },
      }),
    ).toBe(1);
    expect(await links.settings(web('reader'))).toEqual({
      active: true,
      saleLinkFrom: activated.saleLinkFrom,
    });
    // The floor never moves.
    await expect(
      client.$executeRaw`UPDATE crm_settings SET sale_link_from = now() - interval '1 year'`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_settings`,
    ).rejects.toThrow();
  });

  it('links a new sale atomically when it is created', async () => {
    const customerId = await newCustomer('Cliente Venta Nueva');
    expect(await relationship(customerId)).toBe('PROSPECT');
    const idempotencyKey = key();
    const request = saleRequest({ crmCustomerId: customerId });
    const created = await sales.create(user('seller'), idempotencyKey, request);
    const replay = await sales.create(user('seller'), idempotencyKey, request);
    expect(replay.id).toBe(created.id);
    const link = await client.crmSaleLink.findFirstOrThrow({
      where: { saleId: created.id },
    });
    expect(link).toMatchObject({
      customerId,
      linkedByUserId: user('seller'),
      linkedVia: 'SALE_CREATION',
      note: null,
      opportunityId: null,
      revokedAt: null,
    });
    expect(
      await client.crmSaleLink.count({ where: { saleId: created.id } }),
    ).toBe(1);
    const audit = await client.auditLog.findFirstOrThrow({
      where: { action: 'crm.sale_link.created', entityId: link.id },
    });
    expect(audit.metadata).toEqual({
      customerId,
      linkedVia: 'SALE_CREATION',
      opportunityId: null,
      saleId: created.id,
    });
    expect(await relationship(customerId)).toBe('CUSTOMER');
    // The same key can never drop or swap the customer.
    await expectSaleError(
      sales.create(user('seller'), idempotencyKey, saleRequest()),
      'IDEMPOTENCY_KEY_REUSED',
    );

    const filtered = await directory.list(web('reader'), {
      relationship: 'CUSTOMER',
    });
    expect(filtered.items.map((item) => item.id)).toContain(customerId);
    const prospects = await directory.list(web('reader'), {
      relationship: 'PROSPECT',
      pageSize: 100,
    });
    expect(prospects.items.map((item) => item.id)).not.toContain(customerId);
  });

  it('rejects the whole sale when the customer cannot be linked', async () => {
    const customerId = await newCustomer('Cliente Rechazos');
    const otherCustomerId = await newCustomer('Cliente Ajeno');
    await prepareCrmStages(client, logins.manager ?? '', true);
    const foreign = await opportunities.create(web('manager'), key(), {
      customerId: otherCustomerId,
      title: 'Oportunidad ajena',
    });
    const salesBefore = await client.sale.count();
    const stockBefore = await stock();

    await expectSaleError(
      sales.create(
        user('cashier'),
        key(),
        saleRequest({ crmCustomerId: customerId }),
      ),
      'SALES_PERMISSION_DENIED',
    );
    await expectSaleError(
      sales.create(
        user('seller'),
        key(),
        saleRequest({
          crmCustomerId: customerId,
          crmOpportunityId: foreign.id,
        }),
      ),
      'SALE_CUSTOMER_LINK_INVALID',
    );
    await expectSaleError(
      sales.create(
        user('seller'),
        key(),
        saleRequest({ crmCustomerId: randomUUID() }),
      ),
      'SALE_CUSTOMER_LINK_INVALID',
    );
    const archived = await customers.create(web('manager'), key(), {
      displayName: 'Cliente Archivado Venta',
      kind: 'PERSON',
    });
    await customers.archive(web('manager'), key(), archived.id, {
      expectedVersion: archived.version,
      reason: 'Prueba',
    });
    await expectSaleError(
      sales.create(
        user('seller'),
        key(),
        saleRequest({ crmCustomerId: archived.id }),
      ),
      'SALE_CUSTOMER_LINK_INVALID',
    );
    expect(await client.sale.count()).toBe(salesBefore);
    expect(await stock()).toBe(stockBefore);
    // A cashier still sells without naming a customer.
    await sales.create(user('cashier'), key(), saleRequest());

    const own = await opportunities.create(web('manager'), key(), {
      customerId,
      title: 'Oportunidad propia',
    });
    const withOpportunity = await sales.create(
      user('seller'),
      key(),
      saleRequest({ crmCustomerId: customerId, crmOpportunityId: own.id }),
    );
    const state = await links.saleState(web('reader'), withOpportunity.id);
    expect(state.active).toMatchObject({
      customer: { id: customerId },
      linkedVia: 'SALE_CREATION',
      opportunity: { id: own.id },
    });
    expect(state.linkable).toBe(false);
  });

  it('never links imported or pre-activation sales', async () => {
    const customerId = await newCustomer('Cliente Historico');
    await expectCrmError(
      links.link(web('seller'), key(), preActivationSaleId, {
        customerId,
        note: 'Intento sobre venta vieja',
      }),
      'CRM_SALE_NOT_LINKABLE',
    );
    expect(
      (await links.saleState(web('reader'), preActivationSaleId)).linkable,
    ).toBe(false);
    const legacyId = randomUUID();
    await client.$executeRaw`
      INSERT INTO sales (id, origin, sale_number, business_date, status, subtotal, total, updated_at)
      VALUES (${legacyId}::uuid, 'LEGACY_IMPORT', ${('CRM3_LEG_' + legacyId.slice(0, 8)).toUpperCase()}, CURRENT_DATE, 'LEGACY_UNKNOWN', 10, 10, now())
    `;
    await expectCrmError(
      links.link(web('seller'), key(), legacyId, {
        customerId,
        note: 'Intento sobre venta importada',
      }),
      'CRM_SALE_NOT_LINKABLE',
    );
    await expectCrmError(
      links.link(web('seller'), key(), randomUUID(), {
        customerId,
        note: 'Venta inexistente',
      }),
      'CRM_SALE_NOT_FOUND',
    );
    // The database refuses it too, whoever writes.
    for (const saleId of [legacyId, preActivationSaleId]) {
      await expect(
        client.crmSaleLink.create({
          data: {
            customerId,
            linkedByUserId: user('manager'),
            linkedVia: 'MANUAL',
            note: 'Escritura directa',
            saleId,
          },
        }),
      ).rejects.toThrow(/crm_sale_links_sale_eligible|only operational sales/u);
    }
    expect(await client.crmSaleLink.count({ where: { customerId } })).toBe(0);
  });

  it('links manually with a note, refuses a second link, revokes and relinks', async () => {
    const firstId = await newCustomer('Cliente Manual Uno');
    const secondId = await newCustomer('Cliente Manual Dos');
    const sale = await sales.create(user('cashier'), key(), saleRequest());
    expect((await links.saleState(web('reader'), sale.id)).linkable).toBe(true);
    await expectCrmError(
      links.link(web('linker'), key(), sale.id, {
        customerId: firstId,
        note: 'Sin ver ventas',
      }),
      'CRM_PERMISSION_DENIED',
    );
    await expectCrmError(
      links.link(web('reader'), key(), sale.id, {
        customerId: firstId,
        note: 'Sin permiso de vínculo',
      }),
      'CRM_PERMISSION_DENIED',
    );
    await expectCrmError(
      links.link(web('seller'), key(), sale.id, {
        customerId: firstId,
        note: '   ',
      }),
      'CRM_REQUEST_INVALID',
    );
    const idempotencyKey = key();
    const input = {
      customerId: firstId,
      note: 'El cliente pagó en caja sin ficha',
    };
    const linked = await links.link(
      web('seller'),
      idempotencyKey,
      sale.id,
      input,
    );
    const replay = await links.link(
      web('seller'),
      idempotencyKey,
      sale.id,
      input,
    );
    expect(replay.active?.id).toBe(linked.active?.id);
    expect(linked.active).toMatchObject({
      customer: { id: firstId },
      linkedVia: 'MANUAL',
      note: 'El cliente pagó en caja sin ficha',
    });
    expect(linked.linkable).toBe(false);
    expect(await relationship(firstId)).toBe('CUSTOMER');
    await expectCrmError(
      links.link(web('seller'), key(), sale.id, {
        customerId: secondId,
        note: 'Segundo vínculo',
      }),
      'CRM_SALE_ALREADY_LINKED',
    );

    await expectCrmError(
      links.revoke(web('seller'), key(), sale.id, { reason: '' }),
      'CRM_REQUEST_INVALID',
    );
    const revoked = await links.revoke(web('seller'), key(), sale.id, {
      reason: 'Era otro cliente',
    });
    expect(revoked.active).toBeNull();
    expect(revoked.linkable).toBe(true);
    expect(revoked.revoked).toEqual([
      expect.objectContaining({
        revokeReason: 'Era otro cliente',
        revokedBy: expect.objectContaining({ id: user('seller') }),
      }),
    ]);
    expect(await relationship(firstId)).toBe('PROSPECT');
    await expectCrmError(
      links.revoke(web('seller'), key(), sale.id, { reason: 'Otra vez' }),
      'CRM_SALE_LINK_NOT_FOUND',
    );
    const relinked = await links.link(web('seller'), key(), sale.id, {
      customerId: secondId,
      note: 'Cliente correcto',
    });
    expect(relinked.active?.customer.id).toBe(secondId);
    expect(relinked.revoked).toHaveLength(1);
    expect(
      await client.auditLog.count({
        where: {
          action: { in: ['crm.sale_link.created', 'crm.sale_link.revoked'] },
          entityId: {
            in: [linked.active?.id ?? '', relinked.active?.id ?? ''],
          },
        },
      }),
    ).toBe(3);

    // A link is never rewritten or deleted, and is revoked only once.
    const linkId = relinked.active?.id ?? '';
    await expect(
      client.$executeRaw`UPDATE crm_sale_links SET customer_id = ${firstId}::uuid WHERE id = ${linkId}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_sale_links WHERE id = ${linkId}::uuid`,
    ).rejects.toThrow();
    const revokedId = revoked.revoked[0]?.id ?? '';
    await expect(
      client.$executeRaw`UPDATE crm_sale_links SET revoke_reason = 'Cambiado' WHERE id = ${revokedId}::uuid`,
    ).rejects.toThrow();
  });

  it('turns a customer back into a prospect when the sale is cancelled', async () => {
    const customerId = await newCustomer('Cliente Venta Anulada');
    const sale = await sales.create(
      user('manager'),
      key(),
      saleRequest({ crmCustomerId: customerId, status: 'IN_TRANSIT' }),
    );
    expect(await relationship(customerId)).toBe('CUSTOMER');
    await lifecycle.cancel(user('manager'), sale.id, 'Error de captura', key());
    expect(await relationship(customerId)).toBe('PROSPECT');
    const purchases = await links.purchases(web('manager'), customerId, {});
    expect(purchases.summary).toEqual({
      cancelledCount: 1,
      firstPurchaseDate: null,
      lastPurchaseDate: null,
      purchaseCount: 0,
      totalAmount: '0.00',
    });
    expect(purchases.sales.items).toEqual([
      expect.objectContaining({ saleId: sale.id, status: 'CANCELLED' }),
    ]);
    // A cancelled sale cannot be linked afresh either.
    const state = await links.saleState(web('reader'), sale.id);
    expect(state.linkable).toBe(false);
  });

  it('shows purchases, with totals only for finance readers', async () => {
    const customerId = await newCustomer('Cliente Compras');
    const today = new Date().toISOString().slice(0, 10);
    await sales.create(
      user('seller'),
      key(),
      saleRequest({ crmCustomerId: customerId }),
    );
    await sales.create(
      user('seller'),
      key(),
      saleRequest({
        crmCustomerId: customerId,
        items: [{ productId, quantity: '2', warehouseId }],
        shippingAmount: '25.5',
      }),
    );
    const withMoney = await links.purchases(web('manager'), customerId, {});
    expect(withMoney.amountsVisible).toBe(true);
    expect(withMoney.summary).toEqual({
      cancelledCount: 0,
      firstPurchaseDate: today,
      lastPurchaseDate: today,
      purchaseCount: 2,
      totalAmount: '325.50',
    });
    expect(withMoney.sales.items.map((item) => item.total).sort()).toEqual([
      '100.00',
      '225.50',
    ]);
    const withoutMoney = await links.purchases(web('reader'), customerId, {});
    expect(withoutMoney.amountsVisible).toBe(false);
    expect(withoutMoney.summary.totalAmount).toBeNull();
    expect(withoutMoney.sales.items.every((item) => item.total === null)).toBe(
      true,
    );
    await expectCrmError(
      links.purchases(web('linker'), customerId, {}),
      'CRM_PERMISSION_DENIED',
    );
    await expectCrmError(
      links.purchases(web('reader'), randomUUID(), {}),
      'CRM_CUSTOMER_NOT_FOUND',
    );
  });

  it('keeps a FIFO waitlist without reserving stock', async () => {
    const first = await newCustomer('Cliente Espera Uno');
    const second = await newCustomer('Cliente Espera Dos');
    const third = await newCustomer('Cliente Espera Tres');
    const stockBefore = await stock();
    const idempotencyKey = key();
    const request = {
      customerId: first,
      kind: 'WAITLIST' as const,
      productId: otherProductId,
      quantity: '2.50',
      variantNote: 'Color nogal',
    };
    const created = await interests.create(
      web('seller'),
      idempotencyKey,
      request,
    );
    const replay = await interests.create(
      web('seller'),
      idempotencyKey,
      request,
    );
    expect(replay.id).toBe(created.id);
    expect(created).toMatchObject({
      availableQuantity: null,
      kind: 'WAITLIST',
      product: { code: 'CRM3_MESA' },
      quantity: '2.5',
      status: 'ACTIVE',
      variantNote: 'Color nogal',
      version: 1,
      waitlistPosition: 1,
    });
    await expectCrmError(
      interests.create(web('seller'), key(), {
        ...request,
        variantNote: 'COLOR NOGAL',
      }),
      'CRM_INTEREST_DUPLICATE',
    );
    const otherVariant = await interests.create(web('seller'), key(), {
      ...request,
      variantNote: 'Color blanco',
    });
    const secondEntry = await interests.create(web('seller'), key(), {
      customerId: second,
      kind: 'WAITLIST',
      productId: otherProductId,
    });
    const thirdEntry = await interests.create(web('seller'), key(), {
      customerId: third,
      kind: 'WAITLIST',
      productId: otherProductId,
    });
    const interest = await interests.create(web('seller'), key(), {
      customerId: third,
      kind: 'INTEREST',
      productId,
    });
    expect(interest.waitlistPosition).toBeNull();
    expect(await stock()).toBe(stockBefore);

    await expectCrmError(
      interests.create(web('seller'), key(), {
        customerId: first,
        kind: 'WAITLIST',
        productId: inactiveProductId,
      }),
      'CRM_PRODUCT_NOT_FOUND',
    );
    await expectCrmError(
      interests.create(web('seller'), key(), {
        customerId: first,
        kind: 'WAITLIST',
        productId,
        quantity: '0',
      }),
      'CRM_REQUEST_INVALID',
    );
    await expectCrmError(
      interests.create(web('reader'), key(), {
        customerId: first,
        kind: 'INTEREST',
        productId,
      }),
      'CRM_PERMISSION_DENIED',
    );

    const board = await interests.waitlist(web('manager'), {});
    expect(board.inventoryVisible).toBe(true);
    const group = board.groups.find(
      (entry) => entry.product.id === otherProductId,
    );
    expect(group).toMatchObject({
      availableQuantity: '0',
      notified: 0,
      waiting: 4,
    });
    expect(
      group?.entries.map((entry) => [entry.id, entry.waitlistPosition]),
    ).toEqual([
      [created.id, 1],
      [otherVariant.id, 2],
      [secondEntry.id, 3],
      [thirdEntry.id, 4],
    ]);
    expect((await interests.waitlist(web('seller'), {})).inventoryVisible).toBe(
      false,
    );
    expect(
      (await interests.waitlist(web('reader'), { q: 'silla' })).groups,
    ).toHaveLength(0);

    const notified = await interests.notify(web('seller'), key(), created.id, {
      expectedVersion: 1,
    });
    expect(notified).toMatchObject({
      notifiedBy: { id: user('seller') },
      status: 'NOTIFIED',
      version: 2,
      waitlistPosition: 1,
    });
    await expectCrmError(
      interests.fulfill(web('seller'), key(), created.id, {
        expectedVersion: 1,
      }),
      'CRM_STALE_UPDATE',
    );
    const fulfilled = await interests.fulfill(
      web('seller'),
      key(),
      created.id,
      {
        expectedVersion: 2,
      },
    );
    expect(fulfilled).toMatchObject({
      closedBy: { id: user('seller') },
      status: 'FULFILLED',
      waitlistPosition: null,
    });
    await interests.cancel(web('seller'), key(), otherVariant.id, {
      expectedVersion: 1,
    });
    await expectCrmError(
      interests.cancel(web('seller'), key(), created.id, {
        expectedVersion: 3,
      }),
      'CRM_INTEREST_CLOSED',
    );
    const afterwards = await interests.list(web('reader'), {
      open: true,
      productId: otherProductId,
    });
    expect(
      afterwards.items
        .map((entry) => [entry.id, entry.waitlistPosition])
        .sort((left, right) => Number(left[1]) - Number(right[1])),
    ).toEqual([
      [secondEntry.id, 1],
      [thirdEntry.id, 2],
    ]);
    const byCustomer = await interests.list(web('reader'), {
      customerId: first,
    });
    expect(byCustomer.items.map((entry) => entry.status).sort()).toEqual([
      'CANCELLED',
      'FULFILLED',
    ]);
    expect(
      await client.auditLog.count({
        where: {
          action: { startsWith: 'crm.interest.' },
          entityId: created.id,
        },
      }),
    ).toBe(3);

    // Open interests are open work: the record cannot be archived yet.
    const thirdRecord = await directory.get(web('reader'), third);
    await expectCrmError(
      customers.archive(web('manager'), key(), third, {
        expectedVersion: thirdRecord.version,
        reason: 'Prueba',
      }),
      'CRM_CUSTOMER_HAS_OPEN_WORK',
    );

    // A closed entry is final and nothing is ever deleted.
    await expect(
      client.$executeRaw`UPDATE crm_product_interests SET status = 'ACTIVE', closed_at = NULL, closed_by_user_id = NULL, version = version + 1 WHERE id = ${created.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`DELETE FROM crm_product_interests WHERE id = ${secondEntry.id}::uuid`,
    ).rejects.toThrow();
    await expect(
      client.$executeRaw`UPDATE crm_product_interests SET product_id = ${productId}::uuid, version = version + 1 WHERE id = ${secondEntry.id}::uuid`,
    ).rejects.toThrow();
  });

  it('offers only active products to the interest selector', async () => {
    const found = await interests.products(web('seller'), 'crm3');
    expect(found.map((product) => product.code).sort()).toEqual([
      'CRM3_MESA',
      'CRM3_SILLA',
    ]);
    expect(Object.keys(found[0] ?? {}).sort()).toEqual(['code', 'id', 'name']);
    // Underscores in a code are literal text, not wildcards.
    expect(
      (await interests.products(web('seller'), 'crm3_m')).map(
        (product) => product.code,
      ),
    ).toEqual(['CRM3_MESA']);
    expect(await interests.products(web('seller'), 'crm3%silla')).toEqual([]);
    await expectCrmError(
      interests.products(web('reader'), 'crm3'),
      'CRM_PERMISSION_DENIED',
    );
  });
});

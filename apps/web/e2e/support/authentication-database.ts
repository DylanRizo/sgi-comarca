import { createHash, randomBytes } from 'node:crypto';

import {
  createDatabaseClient,
  type DatabaseClient,
} from '../../../../packages/database/src/client.js';
import {
  bootstrapUserPermissions,
  bootstrapUserRoles,
} from '../../../../packages/database/src/bootstrap/manifest.js';
import { prepareOperationalCatalogs } from '../../../../packages/database/src/bootstrap/operational-catalogs.js';
import { prepareFinancialCatalogs } from '../../../api/src/finances/prepare-financial-catalogs.js';
import { activateCrmSaleLinks } from '../../../api/src/crm/application/activate-crm-sale-links.js';
import { CrmCustomerCommandService } from '../../../api/src/crm/application/crm-customer-command.service.js';
import { CreateSaleService } from '../../../api/src/sales/create-sale.service.js';
import { SaleLifecycleService } from '../../../api/src/sales/sale-lifecycle.service.js';

function requireDatabaseUrl(): string {
  const value = process.env.SGI_E2E_DATABASE_URL;
  if (!value) throw new Error('SGI_E2E_DATABASE_URL is required.');
  return value;
}

type TransactionClient = Omit<
  DatabaseClient,
  '$connect' | '$disconnect' | '$extends' | '$on' | '$transaction'
>;

export class AuthenticationDatabase {
  private readonly client = createDatabaseClient(requireDatabaseUrl());

  /**
   * A developer PostgreSQL shared with the API, the web server and a Turbopack
   * build starves Prisma's 2 s default wait for a transaction slot, which fails
   * fixture setup with `Unable to start a transaction in the given time` on a
   * database that is merely busy. Fixtures are setup rather than assertions, so
   * they wait instead of failing the suite for a healthy service.
   */
  private transaction<T>(
    body: (transaction: TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.client.$transaction(body, {
      maxWait: 30_000,
      timeout: 120_000,
    });
  }

  async disconnect(): Promise<void> {
    await this.client.$disconnect();
  }

  async reset(): Promise<void> {
    await this.transaction(async (transaction) => {
      // Inventory movements, sales, sale items and lifecycle documents are
      // immutable. Preserve every fixture product referenced by either ledger
      // or sales history and remove only fixtures that were never used. The
      // whole E2E database is temporary and dropped by the runner, so nothing
      // accumulates across runs.
      const fixtureProducts = await transaction.product.findMany({
        select: { id: true },
        where: {
          OR: [
            { code: { startsWith: 'E2E-' } },
            { code: { in: ['DGGR-X', 'CCWH-L'] } },
          ],
          inventoryMovements: { none: {} },
          saleItems: { none: {} },
          countLines: { none: {} },
          // ADR-027 CRM-3 interests are never deleted either.
          crmInterests: { none: {} },
        },
      });
      const productIds = fixtureProducts.map(({ id }) => id);
      await transaction.productWarehouseValuation.deleteMany({
        where: { productId: { in: productIds } },
      });
      await transaction.inventoryBalance.deleteMany({
        where: { productId: { in: productIds } },
      });
      await transaction.product.deleteMany({
        where: { id: { in: productIds } },
      });
      await transaction.unit.deleteMany({
        where: { code: 'E2E-UNIT', products: { none: {} } },
      });
      // Financial entries and daily closings are immutable by FASE 8A
      // triggers and are never deleted; the E2E database is temporary and
      // dropped by the runner. Only remove fixture categories no entry
      // references yet.
      await transaction.financialCategory.deleteMany({
        where: { code: { startsWith: 'E2E-FIN-' }, entries: { none: {} } },
      });
      await this.restoreManifestAssignments(transaction);
      await transaction.session.deleteMany();
      await transaction.loginThrottle.deleteMany();
      await transaction.userInvitation.deleteMany();
      await transaction.passwordCredential.deleteMany();
      // Credentials are gone for everyone, so nobody can be ACTIVE; the
      // settings suite also deactivates accounts it must hand back.
      await transaction.user.updateMany({
        data: { activatedAt: null, status: 'PENDING_ACTIVATION' },
      });
    });
  }

  /**
   * ADR-020 lets the settings suite change people's roles and exceptions from
   * the panel, and other suites add DENY exceptions. Every suite starts from
   * the manifest's assignments instead of inheriting them. The E2E database is
   * temporary, so the rows are replaced rather than revoked.
   */
  private async restoreManifestAssignments(
    transaction: TransactionClient,
  ): Promise<void> {
    const [users, roles, permissions] = await Promise.all([
      transaction.user.findMany({
        select: { id: true, loginIdentifier: true },
      }),
      transaction.role.findMany({ select: { code: true, id: true } }),
      transaction.permission.findMany({ select: { code: true, id: true } }),
    ]);
    const userId = new Map(
      users.map(({ id, loginIdentifier }) => [loginIdentifier, id]),
    );
    const roleId = new Map(roles.map(({ code, id }) => [code, id]));
    const permissionId = new Map(permissions.map(({ code, id }) => [code, id]));
    const required = (map: Map<string, string>, key: string): string => {
      const value = map.get(key);
      if (!value) throw new Error(`Bootstrap record ${key} is missing.`);
      return value;
    };

    await transaction.userRole.deleteMany();
    await transaction.userPermission.deleteMany();
    await transaction.userRole.createMany({
      data: bootstrapUserRoles.map(({ loginIdentifier, roleCode }) => ({
        roleId: required(roleId, roleCode),
        userId: required(userId, loginIdentifier),
      })),
    });
    await transaction.userPermission.createMany({
      data: bootstrapUserPermissions.map(
        ({ loginIdentifier, permissionCode }) => ({
          permissionId: required(permissionId, permissionCode),
          userId: required(userId, loginIdentifier),
        }),
      ),
    });
  }

  async prepareOperationalFixtures(): Promise<void> {
    await prepareOperationalCatalogs(this.client);
    const unit = await this.client.unit.findUniqueOrThrow({
      where: { code: 'UNIDADES' },
    });
    const group = await this.client.productGroup.findUniqueOrThrow({
      where: { code: 'GENERAL' },
    });
    await this.client.product.createMany({
      skipDuplicates: true,
      data: Array.from({ length: 155 }, (_, index) => ({
        code: `OPS-SYN-${String(index + 1).padStart(3, '0')}`,
        name: `Producto de prueba operativa ${index + 1}`,
        unitId: unit.id,
        groupId: group.id,
      })),
    });
    const [countedProduct, warehouse] = await Promise.all([
      this.client.product.findUniqueOrThrow({ where: { code: 'OPS-SYN-155' } }),
      this.client.warehouse.findUniqueOrThrow({
        where: { code: 'CASA_DYLAN' },
      }),
    ]);
    await this.client.inventoryBalance.upsert({
      where: {
        productId_warehouseId: {
          productId: countedProduct.id,
          warehouseId: warehouse.id,
        },
      },
      create: {
        productId: countedProduct.id,
        warehouseId: warehouse.id,
        quantity: '4',
      },
      update: { quantity: '4' },
    });
  }

  async seedInventoryReadFixtures(): Promise<void> {
    await this.transaction(async (transaction) => {
      // A prior suite's sold or moved product can keep E2E-UNIT alive across
      // resets (products referencing it cannot be deleted), so this reuses
      // the existing row instead of assuming reset() removed it.
      const unit = await transaction.unit.upsert({
        create: { code: 'E2E-UNIT', name: 'Unidad sintética' },
        update: {},
        where: { code: 'E2E-UNIT' },
      });
      await transaction.product.createMany({
        data: [
          { code: 'DGGR-X', name: 'Producto multi-almacén', unitId: unit.id },
          { code: 'CCWH-L', name: 'Producto sin valoración', unitId: unit.id },
          ...Array.from({ length: 24 }, (_, index) => ({
            code: `E2E-${String(index + 1).padStart(3, '0')}`,
            name: `Producto sintético ${String(index + 1).padStart(3, '0')}`,
            unitId: unit.id,
          })),
        ],
      });
      const [products, warehouses] = await Promise.all([
        transaction.product.findMany({
          select: { code: true, id: true },
          where: { code: { in: ['DGGR-X', 'CCWH-L'] } },
        }),
        transaction.warehouse.findMany({
          orderBy: { code: 'asc' },
          select: { code: true, id: true },
        }),
      ]);
      const byCode = new Map(
        products.map((product) => [product.code, product]),
      );
      const warehouseByCode = new Map(
        warehouses.map((warehouse) => [warehouse.code, warehouse]),
      );
      const dggr = byCode.get('DGGR-X');
      const ccwh = byCode.get('CCWH-L');
      const dylan = warehouseByCode.get('CASA_DYLAN');
      const jean = warehouseByCode.get('CASA_JEAN');
      const luden = warehouseByCode.get('CASA_LUDEN');
      if (!dggr || !ccwh || !dylan || !jean || !luden) {
        throw new Error(
          'Synthetic inventory fixture prerequisites are missing.',
        );
      }
      await transaction.inventoryBalance.createMany({
        data: [
          {
            currentUnitCost: 0,
            currentUnitPrice: 10,
            productId: dggr.id,
            quantity: 2.5,
            warehouseId: dylan.id,
          },
          {
            currentUnitCost: 3,
            currentUnitPrice: 12,
            productId: dggr.id,
            quantity: 3.5,
            warehouseId: jean.id,
          },
          {
            costReviewRequired: true,
            currentUnitCost: null,
            currentUnitPrice: null,
            productId: ccwh.id,
            quantity: 4,
            warehouseId: luden.id,
          },
        ],
      });
      await transaction.productWarehouseValuation.create({
        data: {
          currencyCode: 'NIO',
          observedAt: new Date('2026-01-15T12:00:00.000Z'),
          productId: dggr.id,
          unitCost: 0,
          unitPrice: 10,
          warehouseId: dylan.id,
        },
      });
    });
  }

  /**
   * Seed one adjustable balance under a suffixed code, so a suite running
   * after the numbered ones never collides with a fixture an earlier suite
   * made undeletable by selling or moving it (see playwright.config.ts).
   */
  /**
   * `count` stocked products sharing one searchable description, under a prefix the
   * caller makes unique: seedInventoryReadFixtures cannot be reused once an
   * earlier suite has moved its fixed codes, because reset() keeps them.
   */
  async seedSearchableProducts(prefix: string, count: number): Promise<void> {
    await this.transaction(async (transaction) => {
      const unit = await transaction.unit.upsert({
        create: { code: 'E2E-UNIT', name: 'Unidad sintética' },
        update: {},
        where: { code: 'E2E-UNIT' },
      });
      const warehouse = await transaction.warehouse.findUniqueOrThrow({
        select: { id: true },
        where: { code: 'CASA_DYLAN' },
      });
      // The sale dialog offers only products the inventory read returns,
      // which means products holding a balance.
      const products = await transaction.product.createManyAndReturn({
        data: Array.from({ length: count }, (_, index) => ({
          code: `${prefix}-${String(index + 1).padStart(3, '0')}`,
          name: `Producto buscable ${prefix} ${String(index + 1).padStart(3, '0')}`,
          unitId: unit.id,
        })),
        select: { id: true },
      });
      await transaction.inventoryBalance.createMany({
        data: products.map(({ id }) => ({
          currentUnitCost: 1,
          currentUnitPrice: 2,
          productId: id,
          quantity: 1,
          warehouseId: warehouse.id,
        })),
      });
    });
  }

  async seedAdjustableProduct(suffix: string): Promise<string> {
    const code = `E2E-A11Y-${suffix.toUpperCase()}`;
    await this.transaction(async (transaction) => {
      const unit = await transaction.unit.upsert({
        create: { code: 'E2E-UNIT', name: 'Unidad sintética' },
        update: {},
        where: { code: 'E2E-UNIT' },
      });
      const product = await transaction.product.create({
        data: {
          code,
          name: `Producto accesibilidad ${suffix}`,
          unitId: unit.id,
        },
        select: { id: true },
      });
      const warehouse = await transaction.warehouse.findFirstOrThrow({
        orderBy: { code: 'asc' },
        select: { id: true },
      });
      await transaction.inventoryBalance.create({
        data: {
          currentUnitCost: 2,
          currentUnitPrice: 6,
          productId: product.id,
          quantity: 5,
          warehouseId: warehouse.id,
        },
      });
    });
    return code;
  }

  async inventoryFixtureProductCount(): Promise<number> {
    const products = await this.client.product.findMany({
      include: { unit: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
      skip: 0,
      take: 25,
      where: { active: true },
    });
    return products.length;
  }

  async denyUsersRead(): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({
        where: { code: 'users.read' },
      }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.client.userPermission.create({
      data: { effect: 'DENY', permissionId: permission.id, userId: user.id },
    });
  }

  async denyIntegrationsManage(): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({
        where: { code: 'integrations.manage' },
      }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.client.userPermission.create({
      data: { effect: 'DENY', permissionId: permission.id, userId: user.id },
    });
  }

  async denyInventoryRead(): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({
        where: { code: 'inventory.read' },
      }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.client.userPermission.create({
      data: { effect: 'DENY', permissionId: permission.id, userId: user.id },
    });
  }

  async denyInventoryAdjust(): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({
        where: { code: 'inventory.adjust' },
      }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.client.userPermission.create({
      data: { effect: 'DENY', permissionId: permission.id, userId: user.id },
    });
  }

  async denyTransfersCreate(): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({
        where: { code: 'transfers.create' },
      }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.client.userPermission.create({
      data: { effect: 'DENY', permissionId: permission.id, userId: user.id },
    });
  }

  async inventoryTransferCounts(): Promise<{
    items: number;
    movements: number;
    transfers: number;
  }> {
    const [transfers, items, movements] = await Promise.all([
      this.client.inventoryTransfer.count(),
      this.client.inventoryTransferItem.count(),
      this.client.inventoryMovement.count({
        where: { type: { in: ['TRANSFER_OUT', 'TRANSFER_IN'] } },
      }),
    ]);
    return { items, movements, transfers };
  }

  /**
   * ADR-027. No role grants CRM access, so the CRM suite grants it to one
   * account directly. `reset()` restores the manifest, removing these grants
   * before the next suite.
   */
  async grantCrm(
    codes: readonly (
      'crm.export' | 'crm.manage' | 'crm.read' | 'crm.sales.link'
    )[],
    identifier = 'dylan',
  ): Promise<void> {
    const user = await this.client.user.findUniqueOrThrow({
      select: { id: true },
      where: { loginIdentifier: identifier },
    });
    for (const code of codes) {
      const permission = await this.client.permission.findUniqueOrThrow({
        select: { id: true },
        where: { code },
      });
      await this.client.userPermission.create({
        data: { effect: 'GRANT', permissionId: permission.id, userId: user.id },
      });
    }
  }

  /** Two synthetic channels; channel rows are never deleted. */
  async seedCrmChannels(): Promise<void> {
    for (const [code, name, position] of [
      ['E2E_WHATSAPP', 'WhatsApp E2E', 10],
      ['E2E_MARKETPLACE', 'Marketplace E2E', 20],
    ] as const) {
      await this.client.crmChannel.upsert({
        create: { code, name, position },
        update: {},
        where: { code },
      });
    }
  }

  /** The proposed stage catalog; stage rows are never deleted. */
  async seedCrmStages(): Promise<void> {
    for (const [code, name, outcome, position] of [
      ['NUEVO', 'Nuevo', 'OPEN', 10],
      ['CONTACTADO', 'Contactado', 'OPEN', 20],
      ['INTERESADO', 'Interesado', 'OPEN', 30],
      ['NEGOCIACION', 'Negociación', 'OPEN', 40],
      ['GANADO', 'Ganado', 'WON', 90],
      ['PERDIDO', 'Perdido', 'LOST', 100],
    ] as const) {
      await this.client.crmPipelineStage.upsert({
        create: { code, name, outcome, position },
        update: {},
        where: { code },
      });
    }
  }

  /**
   * A synthetic record created through the real application service, so it
   * carries its number, audit and command like any other. The actor must
   * already be active and hold crm.manage.
   */
  async createCrmCustomer(
    name: string,
    identifier = 'dylan',
    details: { locality?: string; notes?: string } = {},
  ): Promise<string> {
    const user = await this.client.user.findUniqueOrThrow({
      select: { id: true },
      where: { loginIdentifier: identifier },
    });
    const customer = await new CrmCustomerCommandService(this.client).create(
      { userId: user.id, via: 'WEB' },
      randomBytes(16).toString('hex'),
      { displayName: name, kind: 'PERSON', ...details },
    );
    return customer.id;
  }

  /** ADR-027 CRM-4: how many audited exports a segment has. */
  async crmExportAudits(segmentName: string): Promise<number> {
    const segment = await this.client.crmSegment.findFirstOrThrow({
      select: { id: true },
      where: { name: segmentName },
    });
    return this.client.auditLog.count({
      where: { action: 'crm.segment.exported', entityId: segment.id },
    });
  }

  /**
   * ADR-027 CRM-3. Activation is permanent; the E2E database is temporary and
   * dropped by the runner. The actor must be active and hold crm.sales.link.
   */
  async activateCrmSaleLinks(identifier = 'dylan'): Promise<void> {
    await activateCrmSaleLinks(this.client, identifier, true);
  }

  /** A sale recorded through the real service, without a CRM customer. */
  async createSaleWithoutCustomer(
    productCode: string,
    identifier = 'dylan',
  ): Promise<{ id: string; saleNumber: string }> {
    const actor = await this.client.user.findUniqueOrThrow({
      where: { loginIdentifier: identifier },
    });
    const product = await this.client.product.findUniqueOrThrow({
      where: { code: productCode },
    });
    const warehouse = await this.client.warehouse.findUniqueOrThrow({
      where: { code: 'CASA_DYLAN' },
    });
    const sale = await new CreateSaleService(this.client).create(
      actor.id,
      crypto.randomUUID(),
      {
        businessDate: new Date().toISOString().slice(0, 10),
        items: [
          { productId: product.id, quantity: '1', warehouseId: warehouse.id },
        ],
        status: 'COMPLETED',
      },
    );
    return { id: sale.id, saleNumber: sale.saleNumber };
  }

  async crmSaleLinks(
    saleId: string,
  ): Promise<
    { customerId: string; linkedVia: string; revokedAt: Date | null }[]
  > {
    return this.client.crmSaleLink.findMany({
      orderBy: { linkedAt: 'asc' },
      select: { customerId: true, linkedVia: true, revokedAt: true },
      where: { saleId },
    });
  }

  async createInvitation(identifier = 'dylan'): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const createdAt = new Date();
    const user = await this.client.user.findUniqueOrThrow({
      select: { id: true },
      where: { loginIdentifier: identifier },
    });
    await this.client.userInvitation.create({
      data: {
        createdAt,
        expiresAt: new Date(createdAt.getTime() + 24 * 60 * 60 * 1_000),
        tokenHash,
        userId: user.id,
      },
    });
    return token;
  }

  async revokeSessions(): Promise<number> {
    const user = await this.client.user.findUniqueOrThrow({
      select: { id: true },
      where: { loginIdentifier: 'dylan' },
    });
    const result = await this.client.session.updateMany({
      data: {
        revokeReason: 'E2E_CONTROLLED_REVOCATION',
        revokedAt: new Date(),
      },
      where: { revokedAt: null, userId: user.id },
    });
    return result.count;
  }

  async expireLatestSession(expiration: 'absolute' | 'idle'): Promise<void> {
    const user = await this.client.user.findUniqueOrThrow({
      select: { id: true },
      where: { loginIdentifier: 'dylan' },
    });
    await this.transaction(async (transaction) => {
      const current = await transaction.session.findFirstOrThrow({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        where: { revokedAt: null, userId: user.id },
      });
      const now = new Date();
      const createdAt = new Date(
        now.getTime() - (expiration === 'absolute' ? 9 : 1) * 60 * 60 * 1_000,
      );
      const absoluteExpiresAt = new Date(
        createdAt.getTime() + 8 * 60 * 60 * 1_000,
      );
      const lastSeenAt =
        expiration === 'absolute'
          ? new Date(absoluteExpiresAt.getTime() - 30 * 60 * 1_000)
          : new Date(now.getTime() - 31 * 60 * 1_000);
      const idleExpiresAt = new Date(
        Math.min(
          lastSeenAt.getTime() + 30 * 60 * 1_000,
          absoluteExpiresAt.getTime(),
        ),
      );

      await transaction.session.delete({ where: { id: current.id } });
      await transaction.session.create({
        data: {
          absoluteExpiresAt,
          createdAt,
          idleExpiresAt,
          lastSeenAt,
          tokenHash: current.tokenHash,
          userId: current.userId,
        },
      });
    });
  }

  async originalTokenMatchesPersistedValue(token: string): Promise<boolean> {
    const pattern = `%${token}%`;
    const rows = await this.client.$queryRaw<Array<{ found: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM "user_invitations" WHERE "token_hash"::text = ${token}
        UNION ALL
        SELECT 1 FROM "sessions" WHERE "token_hash"::text = ${token}
        UNION ALL
        SELECT 1
          FROM "audit_logs"
         WHERE COALESCE("before_data"::text, '') LIKE ${pattern}
            OR COALESCE("after_data"::text, '') LIKE ${pattern}
            OR COALESCE("metadata"::text, '') LIKE ${pattern}
      ) AS "found"
    `;
    return rows[0]?.found ?? false;
  }

  /**
   * Seed products dedicated to one sales test. Codes are suffixed so a test
   * that sells a product never collides with the next test, which matters
   * because sold products cannot be deleted.
   */
  async seedSalesFixtures(suffix: string): Promise<{
    multiWarehouseCode: string;
    nullCostCode: string;
  }> {
    const normalizedSuffix = suffix.toUpperCase();
    const multiWarehouseCode = `E2E-SALE-${normalizedSuffix}`;
    const nullCostCode = `E2E-SALE-NC-${normalizedSuffix}`;
    await this.transaction(async (transaction) => {
      const unit = await transaction.unit.upsert({
        create: { code: 'E2E-UNIT', name: 'Unidad sintética' },
        update: {},
        where: { code: 'E2E-UNIT' },
      });
      const [sellable, nullCost] = await Promise.all([
        transaction.product.create({
          data: {
            code: multiWarehouseCode,
            name: `Producto vendible ${normalizedSuffix}`,
            unitId: unit.id,
          },
          select: { id: true },
        }),
        transaction.product.create({
          data: {
            code: nullCostCode,
            name: `Producto sin costo ${normalizedSuffix}`,
            unitId: unit.id,
          },
          select: { id: true },
        }),
      ]);
      const warehouses = await transaction.warehouse.findMany({
        orderBy: { code: 'asc' },
        select: { code: true, id: true },
      });
      const byCode = new Map(
        warehouses.map((warehouse) => [warehouse.code, warehouse]),
      );
      const dylan = byCode.get('CASA_DYLAN');
      const jean = byCode.get('CASA_JEAN');
      if (!dylan || !jean) {
        throw new Error('Synthetic sales fixture prerequisites are missing.');
      }
      await transaction.inventoryBalance.createMany({
        data: [
          {
            // Zero cost is valid and must remain zero (ADR-009).
            currentUnitCost: 0,
            currentUnitPrice: 10,
            productId: sellable.id,
            quantity: 8,
            warehouseId: dylan.id,
          },
          {
            currentUnitCost: 3,
            currentUnitPrice: 12,
            productId: sellable.id,
            quantity: 5,
            warehouseId: jean.id,
          },
          {
            // A null cost must reject the whole sale with HTTP 422.
            costReviewRequired: true,
            currentUnitCost: null,
            currentUnitPrice: 9,
            productId: nullCost.id,
            quantity: 4,
            warehouseId: dylan.id,
          },
        ],
      });
    });
    return { multiWarehouseCode, nullCostCode };
  }

  async salesCounts(): Promise<{
    cancellations: number;
    confirmations: number;
    items: number;
    payments: number;
    saleCancellationMovements: number;
    saleMovements: number;
    sales: number;
  }> {
    const [
      sales,
      items,
      cancellations,
      confirmations,
      payments,
      saleMovements,
      saleCancellationMovements,
    ] = await Promise.all([
      this.client.sale.count(),
      this.client.saleItem.count(),
      this.client.saleCancellation.count(),
      this.client.inTransitConfirmation.count(),
      this.client.salePayment.count(),
      this.client.inventoryMovement.count({ where: { type: 'SALE' } }),
      this.client.inventoryMovement.count({
        where: { type: 'SALE_CANCELLATION' },
      }),
    ]);
    return {
      cancellations,
      confirmations,
      items,
      payments,
      saleCancellationMovements,
      saleMovements,
      sales,
    };
  }

  async seedDuplicateSalesFixtures(suffix: string) {
    const { multiWarehouseCode: wrongCode } = await this.seedSalesFixtures(
      `${suffix}-WRONG`,
    );
    const { multiWarehouseCode: rightCode } = await this.seedSalesFixtures(
      `${suffix}-RIGHT`,
    );
    const actor = await this.client.user.findUniqueOrThrow({
      where: { loginIdentifier: 'dylan' },
    });
    const warehouse = await this.client.warehouse.findUniqueOrThrow({
      where: { code: 'CASA_DYLAN' },
    });
    const wrong = await this.client.product.findUniqueOrThrow({
      where: { code: wrongCode },
    });
    const right = await this.client.product.findUniqueOrThrow({
      where: { code: rightCode },
    });
    const create = new CreateSaleService(this.client);
    const businessDate = '2026-06-15';
    const source = await create.create(actor.id, crypto.randomUUID(), {
      businessDate,
      status: 'COMPLETED',
      items: [
        { productId: wrong.id, warehouseId: warehouse.id, quantity: '2' },
      ],
    });
    await new SaleLifecycleService(this.client).recordPayment(
      actor.id,
      source.id,
      'Digital',
      crypto.randomUUID(),
    );
    const target = await create.create(actor.id, crypto.randomUUID(), {
      businessDate,
      status: 'COMPLETED',
      items: [
        { productId: right.id, warehouseId: warehouse.id, quantity: '2' },
      ],
    });
    return { source, target, wrongCode, rightCode };
  }

  async paymentParts(saleId: string) {
    const parts = await this.client.salePaymentPart.findMany({
      where: { payment: { saleId } },
      orderBy: { position: 'asc' },
      select: { amount: true, methodText: true },
    });
    return parts.map((part) => ({
      amount: part.amount.toFixed(2),
      methodText: part.methodText,
    }));
  }

  async balanceQuantity(
    productCode: string,
    warehouseCode: string,
  ): Promise<number> {
    const balance = await this.client.inventoryBalance.findFirstOrThrow({
      select: { quantity: true },
      where: {
        product: { code: productCode },
        warehouse: { code: warehouseCode },
      },
    });
    return Number(balance.quantity.toString());
  }

  async denySalesPermission(
    code:
      'sales.cancel' | 'sales.create' | 'sales.read' | 'sales.record_payment',
  ): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({ where: { code } }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.transaction(async (transaction) => {
      await transaction.userPermission.updateMany({
        where: {
          userId: user.id,
          permissionId: permission.id,
          revokedAt: null,
        },
        data: { revokedAt: new Date(), revokedByUserId: user.id },
      });
      await transaction.userPermission.create({
        data: { effect: 'DENY', permissionId: permission.id, userId: user.id },
      });
    });
  }

  /**
   * Seed one income and one expense category dedicated to one finance test.
   * Codes are suffixed so a test that posts an entry against a category never
   * collides with the next test, which matters because a category already
   * referenced by an entry cannot be deleted.
   */
  async seedFinanceFixtures(suffix: string): Promise<{
    expenseCategoryId: string;
    incomeCategoryId: string;
  }> {
    const [expense, income] = await Promise.all([
      this.client.financialCategory.create({
        data: {
          code: `E2E-FIN-EXP-${suffix}`,
          entryType: 'EXPENSE',
          name: `Gasto sintético ${suffix}`,
        },
        select: { id: true },
      }),
      this.client.financialCategory.create({
        data: {
          code: `E2E-FIN-INC-${suffix}`,
          entryType: 'INCOME',
          name: `Ingreso sintético ${suffix}`,
        },
        select: { id: true },
      }),
    ]);
    return { expenseCategoryId: expense.id, incomeCategoryId: income.id };
  }

  async prepareFinanceCatalogFixtures(): Promise<void> {
    await prepareFinancialCatalogs(this.client, 'dylan', true);
  }

  async financeCounts(): Promise<{
    closings: number;
    entries: number;
    reopenings: number;
  }> {
    const [entries, closings, reopenings] = await Promise.all([
      this.client.financialEntry.count(),
      this.client.dailyClosing.count(),
      this.client.dailyClosingReopening.count(),
    ]);
    return { closings, entries, reopenings };
  }

  async grantFinancePermission(
    code: 'treasury.adjustments.approve',
  ): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({ where: { code } }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.client.userPermission.create({
      data: { effect: 'GRANT', permissionId: permission.id, userId: user.id },
    });
  }

  async denyFinancePermission(
    code:
      | 'closings.create'
      | 'closings.read'
      | 'closings.reopen'
      | 'finances.manual.create'
      | 'finances.read',
  ): Promise<void> {
    const [permission, user] = await Promise.all([
      this.client.permission.findUniqueOrThrow({ where: { code } }),
      this.client.user.findUniqueOrThrow({
        where: { loginIdentifier: 'dylan' },
      }),
    ]);
    await this.client.userPermission.create({
      data: { effect: 'DENY', permissionId: permission.id, userId: user.id },
    });
  }
}

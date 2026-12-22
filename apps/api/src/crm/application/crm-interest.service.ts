import type {
  CreateCrmInterestRequest,
  CrmActor,
  CrmInterestListQuery,
  CrmInterestStatus,
  CrmProductInterestView,
  CrmProductRef,
  CrmWaitlistBoard,
  CrmWaitlistGroup,
  CrmWaitlistQuery,
  PaginatedData,
  TransitionCrmInterestRequest,
} from '@sgi/contracts';
import { crmLimits } from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { pageOffset, pageResult } from '../../common/pagination.js';
import { positiveVersion, requireUuid } from '../domain/crm-customer-input.js';
import {
  interestKind,
  interestStatus,
  normalizeInterestCreate,
} from '../domain/crm-sales-input.js';
import { CrmError } from '../domain/crm.errors.js';
import { CrmAccess } from './crm-access.js';
import {
  CrmCommandRunner,
  normalizeActor,
  type CrmTransaction,
} from './crm-command-runner.js';

const person = { select: { id: true, displayName: true } } as const;

const interestSelect = {
  id: true,
  kind: true,
  status: true,
  quantity: true,
  variantNote: true,
  notifiedAt: true,
  closedAt: true,
  createdAt: true,
  version: true,
  productId: true,
  customer: { select: { id: true, customerNumber: true, displayName: true } },
  product: { select: { id: true, code: true, name: true } },
  opportunity: { select: { id: true, opportunityNumber: true, title: true } },
  notifiedBy: person,
  closedBy: person,
  createdBy: person,
} as const satisfies Prisma.CrmProductInterestSelect;

type InterestRecord = Prisma.CrmProductInterestGetPayload<{
  select: typeof interestSelect;
}>;

const openStatuses = ['ACTIVE', 'NOTIFIED'] as const;

interface Enrichment {
  positions: ReadonlyMap<string, number>;
  /** Null when the reader cannot see inventory. */
  available: ReadonlyMap<string, string> | null;
}

function mapInterest(
  record: InterestRecord,
  enrichment: Enrichment,
): CrmProductInterestView {
  return {
    availableQuantity: enrichment.available
      ? (enrichment.available.get(record.productId) ?? '0')
      : null,
    closedAt: record.closedAt?.toISOString() ?? null,
    closedBy: record.closedBy,
    createdAt: record.createdAt.toISOString(),
    createdBy: record.createdBy,
    customer: record.customer,
    id: record.id,
    kind: record.kind,
    notifiedAt: record.notifiedAt?.toISOString() ?? null,
    notifiedBy: record.notifiedBy,
    opportunity: record.opportunity,
    product: record.product,
    quantity:
      record.quantity === null ? null : decimalText(record.quantity.toFixed(4)),
    status: record.status,
    variantNote: record.variantNote,
    version: record.version,
    waitlistPosition: enrichment.positions.get(record.id) ?? null,
  };
}

/**
 * A `LIKE` pattern matching the text anywhere, with the input's own
 * wildcards escaped (product codes use underscores). Null when blank.
 */
function containsPattern(value: string | undefined): string | null {
  const text = (value ?? '').trim().slice(0, crmLimits.search);
  if (!text) return null;
  return `%${text.replace(/[\\%_]/gu, (match) => `\\${match}`)}%`;
}

interface LockedInterest {
  id: string;
  version: number;
  status: CrmInterestStatus;
  customer_id: string;
  product_id: string;
}

type Transition = 'notify' | 'fulfill' | 'cancel';

const transitions: Record<
  Transition,
  { operation: string; action: string; status: CrmInterestStatus }
> = {
  cancel: {
    action: 'crm.interest.cancelled',
    operation: 'crm.interest.cancel',
    status: 'CANCELLED',
  },
  fulfill: {
    action: 'crm.interest.fulfilled',
    operation: 'crm.interest.fulfill',
    status: 'FULFILLED',
  },
  notify: {
    action: 'crm.interest.notified',
    operation: 'crm.interest.notify',
    status: 'NOTIFIED',
  },
};

/**
 * ADR-027 CRM-3: products a customer asked about, and their place in a
 * product's waitlist. Nothing here reserves or moves stock, and nothing
 * changes state by itself when stock arrives: a person notifies, fulfills or
 * cancels each entry.
 */
export class CrmInterestService {
  private readonly access: CrmAccess;
  private readonly permissions: EffectivePermissionsService;
  private readonly runner: CrmCommandRunner;

  constructor(private readonly client: DatabaseClient) {
    this.access = new CrmAccess(client);
    this.permissions = new EffectivePermissionsService(client);
    this.runner = new CrmCommandRunner(client);
  }

  async list(
    actor: CrmActor,
    query: CrmInterestListQuery,
  ): Promise<PaginatedData<CrmProductInterestView>> {
    const reader = await this.access.authorize(actor, 'crm.read');
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    ) {
      throw new CrmError('CRM_REQUEST_INVALID');
    }
    const where: Prisma.CrmProductInterestWhereInput = {
      ...(query.customerId
        ? { customerId: requireUuid(query.customerId) }
        : {}),
      ...(query.productId ? { productId: requireUuid(query.productId) } : {}),
      ...(query.kind ? { kind: interestKind(query.kind) } : {}),
      ...(query.status
        ? { status: interestStatus(query.status) }
        : query.open
          ? { status: { in: [...openStatuses] } }
          : {}),
    };
    const [totalItems, records] = await this.client.$transaction([
      this.client.crmProductInterest.count({ where }),
      this.client.crmProductInterest.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: interestSelect,
        skip: pageOffset({ page, pageSize }),
        take: pageSize,
        where,
      }),
    ]);
    const enrichment = await this.enrich(reader.userId, records);
    return pageResult(
      records.map((record) => mapInterest(record, enrichment)),
      totalItems,
      { page, pageSize },
    );
  }

  /** Products with open waitlist entries, oldest request first. */
  async waitlist(
    actor: CrmActor,
    query: CrmWaitlistQuery,
  ): Promise<CrmWaitlistBoard> {
    const reader = await this.access.authorize(actor, 'crm.read');
    const productId = query.productId ? requireUuid(query.productId) : null;
    const pattern = containsPattern(query.q);
    const limit = crmLimits.waitlistProducts;
    const productRows = await this.client.$queryRaw<{ product_id: string }[]>`
      SELECT i.product_id
      FROM crm_product_interests i
      JOIN products p ON p.id = i.product_id
      WHERE i.kind = 'WAITLIST' AND i.status IN ('ACTIVE', 'NOTIFIED')
        AND (${productId}::uuid IS NULL OR i.product_id = ${productId}::uuid)
        AND (
          ${pattern}::text IS NULL
          OR p.name ILIKE ${pattern}::text ESCAPE '\\'
          OR p.code ILIKE ${pattern}::text ESCAPE '\\'
        )
      GROUP BY i.product_id
      ORDER BY MIN(i.created_at), i.product_id
      LIMIT ${limit + 1}
    `;
    const truncated = productRows.length > limit;
    const productIds = productRows.slice(0, limit).map((row) => row.product_id);
    const records = productIds.length
      ? await this.client.crmProductInterest.findMany({
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: interestSelect,
          where: {
            kind: 'WAITLIST',
            productId: { in: productIds },
            status: { in: [...openStatuses] },
          },
        })
      : [];
    const enrichment = await this.enrich(reader.userId, records);
    const groups: CrmWaitlistGroup[] = productIds.flatMap((id) => {
      const entries = records.filter((record) => record.productId === id);
      const first = entries[0];
      if (!first) return [];
      return [
        {
          availableQuantity: enrichment.available
            ? (enrichment.available.get(id) ?? '0')
            : null,
          entries: entries.map((record) => mapInterest(record, enrichment)),
          notified: entries.filter((record) => record.status === 'NOTIFIED')
            .length,
          product: first.product,
          waiting: entries.filter((record) => record.status === 'ACTIVE')
            .length,
        },
      ];
    });
    return {
      groups,
      inventoryVisible: enrichment.available !== null,
      truncated,
    };
  }

  /** Active products for a selector: identifier, code and name only. */
  async products(
    actor: CrmActor,
    q: string | undefined,
  ): Promise<CrmProductRef[]> {
    await this.access.authorize(actor, 'crm.manage');
    const pattern = containsPattern(q);
    return this.client.$queryRaw<CrmProductRef[]>`
      SELECT id, code, name FROM products
      WHERE active
        AND (
          ${pattern}::text IS NULL
          OR name ILIKE ${pattern}::text ESCAPE '\\'
          OR code ILIKE ${pattern}::text ESCAPE '\\'
        )
      ORDER BY name, id
      LIMIT ${crmLimits.productSearchResults}
    `;
  }

  async create(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    input: CreateCrmInterestRequest,
  ): Promise<CrmProductInterestView> {
    const who = normalizeActor(actor);
    const normalized = normalizeInterestCreate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.interest.create',
      permission: 'crm.manage',
      request: normalized,
      execute: async (transaction) => {
        await this.access.lockActiveCustomer(
          transaction,
          normalized.customerId,
        );
        const product = await transaction.product.findUnique({
          select: { active: true },
          where: { id: normalized.productId },
        });
        if (!product?.active) throw new CrmError('CRM_PRODUCT_NOT_FOUND');
        if (
          normalized.opportunityId &&
          !(await transaction.crmOpportunity.findFirst({
            select: { id: true },
            where: {
              customerId: normalized.customerId,
              id: normalized.opportunityId,
            },
          }))
        ) {
          throw new CrmError('CRM_REFERENCE_INVALID');
        }
        // One open entry per customer, product, kind and variant: a second
        // would take a second place in the same queue.
        if (
          await transaction.crmProductInterest.findFirst({
            select: { id: true },
            where: {
              customerId: normalized.customerId,
              kind: normalized.kind,
              productId: normalized.productId,
              status: { in: [...openStatuses] },
              variantNote:
                normalized.variantNote === null
                  ? null
                  : { equals: normalized.variantNote, mode: 'insensitive' },
            },
          })
        ) {
          throw new CrmError('CRM_INTEREST_DUPLICATE');
        }
        const created = await transaction.crmProductInterest.create({
          data: {
            createdByUserId: who.userId,
            customerId: normalized.customerId,
            kind: normalized.kind,
            opportunityId: normalized.opportunityId,
            productId: normalized.productId,
            quantity: normalized.quantity,
            variantNote: normalized.variantNote,
          },
          select: { id: true, version: true },
        });
        return {
          audit: {
            action: 'crm.interest.created',
            entityId: created.id,
            entityType: 'CrmProductInterest',
            metadata: {
              customerId: normalized.customerId,
              hasQuantity: normalized.quantity !== null,
              hasVariantNote: normalized.variantNote !== null,
              kind: normalized.kind,
              opportunityId: normalized.opportunityId,
              productId: normalized.productId,
            },
          },
          result: { interestId: created.id, version: created.version },
        };
      },
    });
    return this.view(who.userId, String(result.interestId));
  }

  /** The customer was told the product is available (again, if repeated). */
  notify(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    interestId: string,
    input: TransitionCrmInterestRequest,
  ): Promise<CrmProductInterestView> {
    return this.transition(actor, idempotencyKey, interestId, input, 'notify');
  }

  fulfill(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    interestId: string,
    input: TransitionCrmInterestRequest,
  ): Promise<CrmProductInterestView> {
    return this.transition(actor, idempotencyKey, interestId, input, 'fulfill');
  }

  cancel(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    interestId: string,
    input: TransitionCrmInterestRequest,
  ): Promise<CrmProductInterestView> {
    return this.transition(actor, idempotencyKey, interestId, input, 'cancel');
  }

  private async transition(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    interestId: string,
    input: TransitionCrmInterestRequest,
    kind: Transition,
  ): Promise<CrmProductInterestView> {
    const who = normalizeActor(actor);
    const id = requireUuid(interestId);
    const expectedVersion = positiveVersion(input?.expectedVersion);
    const spec = transitions[kind];
    const result = await this.runner.run(who, idempotencyKey, {
      operation: spec.operation,
      permission: 'crm.manage',
      request: { expectedVersion, interestId: id },
      execute: async (transaction, now) => {
        const locked = await this.lockOpen(transaction, id, expectedVersion);
        const updated = await transaction.crmProductInterest.update({
          data:
            kind === 'notify'
              ? {
                  notifiedAt: now,
                  notifiedByUserId: who.userId,
                  status: 'NOTIFIED',
                  version: { increment: 1 },
                }
              : {
                  closedAt: now,
                  closedByUserId: who.userId,
                  status: spec.status,
                  version: { increment: 1 },
                },
          select: { version: true },
          where: { id },
        });
        return {
          audit: {
            action: spec.action,
            entityId: id,
            entityType: 'CrmProductInterest',
            metadata: {
              customerId: locked.customer_id,
              fromStatus: locked.status,
              productId: locked.product_id,
              version: updated.version,
            },
          },
          result: { interestId: id, version: updated.version },
        };
      },
    });
    return this.view(who.userId, String(result.interestId));
  }

  private async lockOpen(
    transaction: CrmTransaction,
    id: string,
    expectedVersion: number,
  ): Promise<LockedInterest> {
    const rows = await transaction.$queryRaw<LockedInterest[]>`
      SELECT id, version, status::text AS status, customer_id, product_id
      FROM crm_product_interests WHERE id = ${id}::uuid FOR UPDATE
    `;
    const row = rows[0];
    if (!row) throw new CrmError('CRM_INTEREST_NOT_FOUND');
    if (row.status === 'FULFILLED' || row.status === 'CANCELLED') {
      throw new CrmError('CRM_INTEREST_CLOSED');
    }
    if (row.version !== expectedVersion) throw new CrmError('CRM_STALE_UPDATE');
    return row;
  }

  /** Waitlist places and, for inventory readers, current availability. */
  private async enrich(
    userId: string,
    records: readonly InterestRecord[],
  ): Promise<Enrichment> {
    const productIds = [...new Set(records.map((record) => record.productId))];
    const canSeeInventory = await this.permissions.hasPermissionUsing(
      this.client,
      userId,
      'inventory.read',
    );
    if (productIds.length === 0) {
      return {
        available: canSeeInventory ? new Map() : null,
        positions: new Map(),
      };
    }
    const waitlistIds = records
      .filter(
        (record) =>
          record.kind === 'WAITLIST' &&
          (record.status === 'ACTIVE' || record.status === 'NOTIFIED'),
      )
      .map((record) => record.id);
    const positions = waitlistIds.length
      ? await this.client.$queryRaw<{ id: string; position: bigint }[]>`
          SELECT id, position FROM (
            SELECT id, ROW_NUMBER() OVER (
              PARTITION BY product_id ORDER BY created_at, id
            ) AS position
            FROM crm_product_interests
            WHERE kind = 'WAITLIST' AND status IN ('ACTIVE', 'NOTIFIED')
              AND product_id = ANY(${productIds}::uuid[])
          ) ranked
          WHERE id = ANY(${waitlistIds}::uuid[])
        `
      : [];
    const available = canSeeInventory
      ? await this.client.$queryRaw<{ product_id: string; quantity: string }[]>`
          SELECT b.product_id, SUM(b.quantity)::text AS quantity
          FROM inventory_balances b
          JOIN warehouses w ON w.id = b.warehouse_id AND w.active
          WHERE b.product_id = ANY(${productIds}::uuid[])
          GROUP BY b.product_id
        `
      : null;
    return {
      available: available
        ? new Map(
            available.map((row) => [row.product_id, decimalText(row.quantity)]),
          )
        : null,
      positions: new Map(
        positions.map((row) => [row.id, Number(row.position)]),
      ),
    };
  }

  private async view(
    userId: string,
    id: string,
  ): Promise<CrmProductInterestView> {
    const record = await this.client.crmProductInterest.findUniqueOrThrow({
      select: interestSelect,
      where: { id },
    });
    return mapInterest(record, await this.enrich(userId, [record]));
  }
}

/** `NUMERIC` text without trailing fractional zeros, like other quantities. */
function decimalText(value: string): string {
  if (!value.includes('.')) return value;
  const trimmed = value.replace(/0+$/u, '');
  return trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
}

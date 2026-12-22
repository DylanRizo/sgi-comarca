import type {
  CrmActor,
  CrmCustomerPurchases,
  CrmLinkedSaleView,
  CrmSaleLinkSettings,
  CrmSaleLinkState,
  CrmSaleLinkView,
  LinkCrmSaleRequest,
  RevokeCrmSaleLinkRequest,
} from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { pageOffset, pageResult } from '../../common/pagination.js';
import { requireUuid } from '../domain/crm-customer-input.js';
import {
  normalizeRevokeReason,
  normalizeSaleLink,
} from '../domain/crm-sales-input.js';
import { CrmError } from '../domain/crm.errors.js';
import { CrmAccess } from './crm-access.js';
import {
  assertActorPermission,
  CrmCommandRunner,
  normalizeActor,
  type CrmTransaction,
} from './crm-command-runner.js';

const person = { select: { id: true, displayName: true } } as const;

const linkSelect = {
  id: true,
  saleId: true,
  linkedVia: true,
  note: true,
  linkedAt: true,
  revokedAt: true,
  revokeReason: true,
  customer: { select: { id: true, customerNumber: true, displayName: true } },
  opportunity: { select: { id: true, opportunityNumber: true, title: true } },
  linkedBy: person,
  revokedBy: person,
} as const satisfies Prisma.CrmSaleLinkSelect;

type LinkRecord = Prisma.CrmSaleLinkGetPayload<{ select: typeof linkSelect }>;

function mapLink(record: LinkRecord): CrmSaleLinkView {
  return {
    customer: record.customer,
    id: record.id,
    linkedAt: record.linkedAt.toISOString(),
    linkedBy: record.linkedBy,
    linkedVia: record.linkedVia,
    note: record.note,
    opportunity: record.opportunity,
    revokeReason: record.revokeReason,
    revokedAt: record.revokedAt?.toISOString() ?? null,
    revokedBy: record.revokedBy,
    saleId: record.saleId,
  };
}

function businessDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function uniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String(error.code) === 'P2002'
  );
}

/**
 * The part of a transaction the writer touches, so the sales module can pass
 * its own transaction client.
 */
export type SaleLinkTransaction = Pick<
  CrmTransaction,
  '$queryRaw' | 'auditLog' | 'crmOpportunity' | 'crmSaleLink'
>;

interface SaleFacts {
  origin: 'OPERATIONAL' | 'LEGACY_IMPORT';
  status: string;
  created_at: Date;
}

/** Owner decision of 2026-12-17: only operational sales made after activation. */
function eligible(sale: SaleFacts, linkFrom: Date): boolean {
  return (
    sale.origin === 'OPERATIONAL' &&
    sale.status !== 'CANCELLED' &&
    sale.created_at.getTime() >= linkFrom.getTime()
  );
}

/**
 * Link writes shared by the sale-creation flow and the manual commands. The
 * database repeats every eligibility rule in `crm_sale_links_insert_guard`.
 */
export class CrmSaleLinkWriter {
  private readonly access: CrmAccess;

  constructor(client: DatabaseClient) {
    this.access = new CrmAccess(client);
  }

  /** The activation instant, once it has passed for this transaction. */
  async activeSince(transaction: SaleLinkTransaction): Promise<Date> {
    const rows = await transaction.$queryRaw<
      { sale_link_from: Date; started: boolean }[]
    >`
      SELECT sale_link_from, sale_link_from <= now() AS started
      FROM crm_settings WHERE id = 1
    `;
    const row = rows[0];
    if (!row || !row.started) throw new CrmError('CRM_SALE_LINKS_NOT_ACTIVE');
    return row.sale_link_from;
  }

  /**
   * Validate the customer side: an active record (held against a concurrent
   * archive) and, if given, one of its own opportunities.
   */
  async assertCustomer(
    transaction: SaleLinkTransaction,
    customerId: string,
    opportunityId: string | null,
  ): Promise<void> {
    await this.access.lockActiveCustomer(transaction, customerId);
    if (
      opportunityId &&
      !(await transaction.crmOpportunity.findFirst({
        select: { id: true },
        where: { customerId, id: opportunityId },
      }))
    ) {
      throw new CrmError('CRM_REFERENCE_INVALID');
    }
  }

  /**
   * Called by `CreateSaleService` inside its own transaction, before any stock
   * is locked, so an invalid customer rejects the whole sale early.
   */
  async prepareForNewSale(
    transaction: SaleLinkTransaction,
    customerId: string,
    opportunityId: string | null,
  ): Promise<void> {
    await this.activeSince(transaction);
    await this.assertCustomer(transaction, customerId, opportunityId);
  }

  /** Called right after the sale row exists, in the same transaction. */
  async linkNewSale(
    transaction: SaleLinkTransaction,
    link: {
      saleId: string;
      customerId: string;
      opportunityId: string | null;
      actorUserId: string;
    },
  ): Promise<string> {
    const id = await this.insert(transaction, {
      ...link,
      linkedVia: 'SALE_CREATION',
      note: null,
    });
    // The channel is the sale's own; its `sale.created` event records it.
    await transaction.auditLog.create({
      data: {
        action: 'crm.sale_link.created',
        actorUserId: link.actorUserId,
        entityId: id,
        entityType: 'CrmSaleLink',
        metadata: {
          customerId: link.customerId,
          linkedVia: 'SALE_CREATION',
          opportunityId: link.opportunityId,
          saleId: link.saleId,
        },
      },
    });
    return id;
  }

  async insert(
    transaction: SaleLinkTransaction,
    link: {
      saleId: string;
      customerId: string;
      opportunityId: string | null;
      actorUserId: string;
      linkedVia: 'SALE_CREATION' | 'MANUAL';
      note: string | null;
    },
  ): Promise<string> {
    try {
      const created = await transaction.crmSaleLink.create({
        data: {
          customerId: link.customerId,
          linkedByUserId: link.actorUserId,
          linkedVia: link.linkedVia,
          note: link.note,
          opportunityId: link.opportunityId,
          saleId: link.saleId,
        },
        select: { id: true },
      });
      return created.id;
    } catch (error) {
      if (uniqueViolation(error)) throw new CrmError('CRM_SALE_ALREADY_LINKED');
      throw error;
    }
  }
}

/**
 * ADR-027 CRM-3: links between CRM customers and new sales, and the
 * purchases they make a customer out of a prospect. Every read here shows
 * sales, so it needs `sales.read` besides `crm.read`; totals also need
 * `finances.read`.
 */
export class CrmSaleLinkService {
  private readonly access: CrmAccess;
  private readonly permissions: EffectivePermissionsService;
  private readonly runner: CrmCommandRunner;
  private readonly writer: CrmSaleLinkWriter;

  constructor(private readonly client: DatabaseClient) {
    this.access = new CrmAccess(client);
    this.permissions = new EffectivePermissionsService(client);
    this.runner = new CrmCommandRunner(client);
    this.writer = new CrmSaleLinkWriter(client);
  }

  async settings(actor: CrmActor): Promise<CrmSaleLinkSettings> {
    await this.access.authorize(actor, 'crm.read');
    const row = await this.client.crmSettings.findUnique({
      select: { saleLinkFrom: true },
      where: { id: 1 },
    });
    return {
      active: row !== null && row.saleLinkFrom.getTime() <= Date.now(),
      saleLinkFrom: row?.saleLinkFrom.toISOString() ?? null,
    };
  }

  async saleState(actor: CrmActor, saleId: string): Promise<CrmSaleLinkState> {
    const reader = await this.access.authorize(actor, 'crm.read');
    await this.access.authorize(reader, 'sales.read');
    const id = requireUuid(saleId);
    const [sale, settings, links] = await this.client.$transaction([
      this.client.sale.findUnique({
        select: { createdAt: true, origin: true, status: true },
        where: { id },
      }),
      this.client.crmSettings.findUnique({
        select: { saleLinkFrom: true },
        where: { id: 1 },
      }),
      this.client.crmSaleLink.findMany({
        orderBy: [{ linkedAt: 'desc' }, { id: 'asc' }],
        select: linkSelect,
        where: { saleId: id },
      }),
    ]);
    if (!sale) throw new CrmError('CRM_SALE_NOT_FOUND');
    const active = links.find((link) => link.revokedAt === null) ?? null;
    return {
      active: active ? mapLink(active) : null,
      linkable:
        active === null &&
        settings !== null &&
        settings.saleLinkFrom.getTime() <= Date.now() &&
        eligible(
          {
            created_at: sale.createdAt,
            origin: sale.origin,
            status: sale.status,
          },
          settings.saleLinkFrom,
        ),
      revoked: links
        .filter((link) => link.revokedAt !== null)
        .map((link) => mapLink(link)),
      saleId: id,
    };
  }

  /** A link made after the sale, by a person, with a reason. */
  async link(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    saleId: string,
    input: LinkCrmSaleRequest,
  ): Promise<CrmSaleLinkState> {
    const who = normalizeActor(actor);
    const id = requireUuid(saleId);
    const normalized = normalizeSaleLink(input);
    await this.runner.run(who, idempotencyKey, {
      operation: 'crm.sale_link.create',
      permission: 'crm.sales.link',
      request: { ...normalized, saleId: id },
      execute: async (transaction) => {
        await assertActorPermission(
          this.permissions,
          transaction,
          who.userId,
          'sales.read',
        );
        await this.writer.activeSince(transaction);
        // Compared in SQL, at the database's own precision, exactly as the
        // insert trigger will compare it.
        const rows = await transaction.$queryRaw<{ eligible: boolean }[]>`
          SELECT s.origin = 'OPERATIONAL'
            AND s.status <> 'CANCELLED'
            AND s.created_at >= c.sale_link_from AS eligible
          FROM sales s CROSS JOIN crm_settings c
          WHERE s.id = ${id}::uuid AND c.id = 1
        `;
        const sale = rows[0];
        if (!sale) throw new CrmError('CRM_SALE_NOT_FOUND');
        if (!sale.eligible) throw new CrmError('CRM_SALE_NOT_LINKABLE');
        if (
          await transaction.crmSaleLink.findFirst({
            select: { id: true },
            where: { revokedAt: null, saleId: id },
          })
        ) {
          throw new CrmError('CRM_SALE_ALREADY_LINKED');
        }
        await this.writer.assertCustomer(
          transaction,
          normalized.customerId,
          normalized.opportunityId,
        );
        const linkId = await this.writer.insert(transaction, {
          actorUserId: who.userId,
          customerId: normalized.customerId,
          linkedVia: 'MANUAL',
          note: normalized.note,
          opportunityId: normalized.opportunityId,
          saleId: id,
        });
        return {
          audit: {
            action: 'crm.sale_link.created',
            entityId: linkId,
            entityType: 'CrmSaleLink',
            metadata: {
              customerId: normalized.customerId,
              linkedVia: 'MANUAL',
              opportunityId: normalized.opportunityId,
              saleId: id,
            },
          },
          result: { linkId, saleId: id },
        };
      },
    });
    return this.saleState(who, id);
  }

  /** Undo a wrong link; the record stays, and the sale can be linked again. */
  async revoke(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    saleId: string,
    input: RevokeCrmSaleLinkRequest,
  ): Promise<CrmSaleLinkState> {
    const who = normalizeActor(actor);
    const id = requireUuid(saleId);
    const reason = normalizeRevokeReason(input?.reason);
    await this.runner.run(who, idempotencyKey, {
      operation: 'crm.sale_link.revoke',
      permission: 'crm.sales.link',
      request: { reason, saleId: id },
      execute: async (transaction, now) => {
        await assertActorPermission(
          this.permissions,
          transaction,
          who.userId,
          'sales.read',
        );
        const rows = await transaction.$queryRaw<
          { id: string; customer_id: string }[]
        >`
          SELECT id, customer_id FROM crm_sale_links
          WHERE sale_id = ${id}::uuid AND revoked_at IS NULL
          FOR UPDATE
        `;
        const link = rows[0];
        if (!link) throw new CrmError('CRM_SALE_LINK_NOT_FOUND');
        await transaction.crmSaleLink.update({
          data: {
            revokeReason: reason,
            revokedAt: now,
            revokedByUserId: who.userId,
          },
          where: { id: link.id },
        });
        return {
          audit: {
            action: 'crm.sale_link.revoked',
            entityId: link.id,
            entityType: 'CrmSaleLink',
            metadata: { customerId: link.customer_id, saleId: id },
          },
          result: { linkId: link.id, saleId: id },
        };
      },
    });
    return this.saleState(who, id);
  }

  /** The customer's linked purchases, newest first. */
  async purchases(
    actor: CrmActor,
    customerId: string,
    query: { page?: number; pageSize?: number },
  ): Promise<CrmCustomerPurchases> {
    const reader = await this.access.authorize(actor, 'crm.read');
    await this.access.authorize(reader, 'sales.read');
    const id = requireUuid(customerId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    ) {
      throw new CrmError('CRM_REQUEST_INVALID');
    }
    const customer = await this.client.crmCustomer.findUnique({
      select: { id: true },
      where: { id },
    });
    if (!customer) throw new CrmError('CRM_CUSTOMER_NOT_FOUND');
    const amountsVisible = await this.access.canSeeMoney(reader.userId);
    const where: Prisma.CrmSaleLinkWhereInput = {
      customerId: id,
      revokedAt: null,
    };
    const [totalItems, records, summaryRows] = await this.client.$transaction([
      this.client.crmSaleLink.count({ where }),
      this.client.crmSaleLink.findMany({
        orderBy: [
          { sale: { businessDate: 'desc' } },
          { sale: { createdAt: 'desc' } },
          { id: 'asc' },
        ],
        select: {
          id: true,
          linkedAt: true,
          linkedVia: true,
          opportunity: {
            select: { id: true, opportunityNumber: true, title: true },
          },
          sale: {
            select: {
              businessDate: true,
              id: true,
              paymentStatus: true,
              saleNumber: true,
              status: true,
              total: true,
            },
          },
        },
        skip: pageOffset({ page, pageSize }),
        take: pageSize,
        where,
      }),
      this.client.$queryRaw<
        {
          purchases: bigint;
          cancelled: bigint;
          total: string;
          first_day: Date | null;
          last_day: Date | null;
        }[]
      >`
        SELECT
          COUNT(*) FILTER (WHERE s.status <> 'CANCELLED') AS purchases,
          COUNT(*) FILTER (WHERE s.status = 'CANCELLED') AS cancelled,
          COALESCE(SUM(s.total) FILTER (WHERE s.status <> 'CANCELLED'), 0)::numeric(20, 2)::text AS total,
          MIN(s.business_date) FILTER (WHERE s.status <> 'CANCELLED') AS first_day,
          MAX(s.business_date) FILTER (WHERE s.status <> 'CANCELLED') AS last_day
        FROM crm_sale_links l
        JOIN sales s ON s.id = l.sale_id
        WHERE l.customer_id = ${id}::uuid AND l.revoked_at IS NULL
      `,
    ]);
    const summary = summaryRows[0];
    const items: CrmLinkedSaleView[] = records.map((record) => ({
      businessDate: businessDay(record.sale.businessDate),
      linkId: record.id,
      linkedAt: record.linkedAt.toISOString(),
      linkedVia: record.linkedVia,
      opportunity: record.opportunity,
      paymentStatus: record.sale.paymentStatus,
      saleId: record.sale.id,
      saleNumber: record.sale.saleNumber,
      status: record.sale.status,
      total: amountsVisible ? record.sale.total.toFixed(2) : null,
    }));
    return {
      amountsVisible,
      sales: pageResult(items, totalItems, { page, pageSize }),
      summary: {
        cancelledCount: Number(summary?.cancelled ?? 0n),
        firstPurchaseDate: summary?.first_day
          ? businessDay(summary.first_day)
          : null,
        lastPurchaseDate: summary?.last_day
          ? businessDay(summary.last_day)
          : null,
        purchaseCount: Number(summary?.purchases ?? 0n),
        // Linkable sales are operational, and those are always in NIO.
        totalAmount: amountsVisible ? (summary?.total ?? '0.00') : null,
      },
    };
  }
}

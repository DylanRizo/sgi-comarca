import type {
  ArchiveCrmSegmentRequest,
  CreateCrmSegmentRequest,
  CrmActor,
  CrmSegmentFilters,
  CrmSegmentListQuery,
  CrmSegmentReferences,
  CrmSegmentView,
  UpdateCrmSegmentRequest,
} from '@sgi/contracts';
import { crmLimits, crmUnassignedOwner } from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { csvDocument, csvFilename } from '../../reports/report-csv.js';
import { positiveVersion, requireUuid } from '../domain/crm-customer-input.js';
import {
  normalizeSegmentCreate,
  normalizeSegmentUpdate,
  storedSegmentFilters,
  usesPurchaseFilters,
  type NormalizedSegmentFilters,
} from '../domain/crm-segment-input.js';
import { CrmError } from '../domain/crm.errors.js';
import { CrmAccess } from './crm-access.js';
import {
  CrmCommandRunner,
  normalizeActor,
  type CrmTransaction,
} from './crm-command-runner.js';
import { purchaseLink, segmentWhere } from './crm-segment-scope.js';

const person = { select: { id: true, displayName: true } } as const;

const segmentSelect = {
  id: true,
  name: true,
  description: true,
  filters: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
  createdBy: person,
  archivedBy: person,
} as const satisfies Prisma.CrmSegmentSelect;

type SegmentRecord = Prisma.CrmSegmentGetPayload<{
  select: typeof segmentSelect;
}>;

/** Columns of an export, in order. Never notes, and never sale data. */
export const crmExportColumns = [
  ['customerNumber', 'Número'],
  ['displayName', 'Nombre'],
  ['kind', 'Tipo'],
  ['relationship', 'Relación'],
  ['channel', 'Canal de origen'],
  ['owner', 'Responsable'],
  ['locality', 'Localidad'],
  ['phone', 'Teléfono'],
  ['whatsapp', 'WhatsApp'],
  ['email', 'Correo'],
] as const;

export interface CrmSegmentExport {
  filename: string;
  document: string;
  rowCount: number;
}

interface LockedSegment {
  id: string;
  version: number;
  archived_at: Date | null;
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
 * ADR-027 CRM-4: named, team-wide segments over the closed filter list.
 * Members are computed on every read. `crm.read` sees them, `crm.manage`
 * maintains them, and saving a purchase filter also needs `sales.read`.
 */
export class CrmSegmentService {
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
    query: CrmSegmentListQuery,
  ): Promise<CrmSegmentView[]> {
    await this.access.authorize(actor, 'crm.read');
    const records = await this.client.crmSegment.findMany({
      orderBy: [
        { archivedAt: { sort: 'desc', nulls: 'first' } },
        { name: 'asc' },
      ],
      select: segmentSelect,
      where: query.includeArchived ? {} : { archivedAt: null },
    });
    const now = new Date();
    return Promise.all(records.map((record) => this.map(record, now)));
  }

  async get(actor: CrmActor, id: string): Promise<CrmSegmentView> {
    await this.access.authorize(actor, 'crm.read');
    return this.view(requireUuid(id));
  }

  /** The member filter of an active segment, for the directory and analytics. */
  async membersWhere(
    segmentId: string,
    now: Date,
  ): Promise<{ name: string; where: Prisma.CrmCustomerWhereInput }> {
    const segment = await this.client.crmSegment.findUnique({
      select: { archivedAt: true, filters: true, name: true },
      where: { id: requireUuid(segmentId) },
    });
    if (!segment) throw new CrmError('CRM_SEGMENT_NOT_FOUND');
    if (segment.archivedAt) throw new CrmError('CRM_SEGMENT_ARCHIVED');
    return {
      name: segment.name,
      where: await segmentWhere(
        this.client,
        storedSegmentFilters(segment.filters),
        now,
      ),
    };
  }

  async create(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    input: CreateCrmSegmentRequest,
  ): Promise<CrmSegmentView> {
    const who = normalizeActor(actor);
    const normalized = normalizeSegmentCreate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.segment.create',
      permission: 'crm.manage',
      request: normalized,
      execute: async (transaction) => {
        await this.assertFilters(transaction, who.userId, normalized.filters);
        await this.assertNameFree(transaction, normalized.name, null);
        const created = await this.insert(transaction, {
          createdByUserId: who.userId,
          description: normalized.description,
          filters: normalized.filters as Prisma.InputJsonObject,
          name: normalized.name,
        });
        return {
          audit: {
            action: 'crm.segment.created',
            entityId: created.id,
            entityType: 'CrmSegment',
            metadata: {
              filterKeys: Object.keys(normalized.filters),
              filterVersion: 1,
            },
          },
          result: { segmentId: created.id, version: created.version },
        };
      },
    });
    return this.view(String(result.segmentId));
  }

  async update(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    segmentId: string,
    input: UpdateCrmSegmentRequest,
  ): Promise<CrmSegmentView> {
    const who = normalizeActor(actor);
    const id = requireUuid(segmentId);
    const normalized = normalizeSegmentUpdate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.segment.update',
      permission: 'crm.manage',
      request: { ...normalized, segmentId: id },
      execute: async (transaction) => {
        const locked = await this.lock(
          transaction,
          id,
          normalized.expectedVersion,
        );
        const current = await transaction.crmSegment.findUniqueOrThrow({
          select: { description: true, filters: true, name: true },
          where: { id },
        });
        const { changes } = normalized;
        const changedFields: string[] = [];
        if (changes.name !== undefined && changes.name !== current.name) {
          await this.assertNameFree(transaction, changes.name, id);
          changedFields.push('name');
        }
        if (
          changes.description !== undefined &&
          changes.description !== current.description
        ) {
          changedFields.push('description');
        }
        if (
          changes.filters !== undefined &&
          JSON.stringify(changes.filters) !==
            JSON.stringify(storedSegmentFilters(current.filters))
        ) {
          await this.assertFilters(transaction, who.userId, changes.filters);
          changedFields.push('filters');
        }
        if (changedFields.length === 0) {
          return {
            audit: null,
            result: { segmentId: id, version: locked.version },
          };
        }
        let updated: { version: number };
        try {
          updated = await transaction.crmSegment.update({
            data: {
              ...(changedFields.includes('name') ? { name: changes.name } : {}),
              ...(changedFields.includes('description')
                ? { description: changes.description ?? null }
                : {}),
              ...(changedFields.includes('filters')
                ? { filters: changes.filters as Prisma.InputJsonObject }
                : {}),
              version: { increment: 1 },
            },
            select: { version: true },
            where: { id },
          });
        } catch (error) {
          if (uniqueViolation(error)) {
            throw new CrmError('CRM_SEGMENT_NAME_TAKEN');
          }
          throw error;
        }
        return {
          audit: {
            action: 'crm.segment.updated',
            entityId: id,
            entityType: 'CrmSegment',
            metadata: {
              changedFields,
              ...(changes.filters && changedFields.includes('filters')
                ? { filterKeys: Object.keys(changes.filters) }
                : {}),
              version: updated.version,
            },
          },
          result: { segmentId: id, version: updated.version },
        };
      },
    });
    return this.view(String(result.segmentId));
  }

  /** Archiving is final; a new version of a segment is a new segment. */
  async archive(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    segmentId: string,
    input: ArchiveCrmSegmentRequest,
  ): Promise<CrmSegmentView> {
    const who = normalizeActor(actor);
    const id = requireUuid(segmentId);
    const expectedVersion = positiveVersion(input?.expectedVersion);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.segment.archive',
      permission: 'crm.manage',
      request: { expectedVersion, segmentId: id },
      execute: async (transaction, now) => {
        await this.lock(transaction, id, expectedVersion);
        const updated = await transaction.crmSegment.update({
          data: {
            archivedAt: now,
            archivedByUserId: who.userId,
            version: { increment: 1 },
          },
          select: { version: true },
          where: { id },
        });
        return {
          audit: {
            action: 'crm.segment.archived',
            entityId: id,
            entityType: 'CrmSegment',
            metadata: { version: updated.version },
          },
          result: { segmentId: id, version: updated.version },
        };
      },
    });
    return this.view(String(result.segmentId));
  }

  /**
   * The segment's members as CSV, with their primary contacts. Personal data
   * leaves the SGI here, so it needs `crm.export` (assigned on its own), is
   * capped instead of truncated, and is audited before anything is returned:
   * the segment, its version, the row count and the columns, never a value.
   */
  async exportCsv(
    actor: CrmActor,
    segmentId: string,
    now = new Date(),
  ): Promise<CrmSegmentExport> {
    const reader = await this.access.authorize(actor, 'crm.read');
    await this.access.authorize(reader, 'crm.export');
    const id = requireUuid(segmentId);
    const segment = await this.client.crmSegment.findUnique({
      select: { version: true },
      where: { id },
    });
    if (!segment) throw new CrmError('CRM_SEGMENT_NOT_FOUND');
    const { where } = await this.membersWhere(id, now);
    const rowCount = await this.client.crmCustomer.count({ where });
    if (rowCount > crmLimits.exportRows) {
      throw new CrmError('CRM_EXPORT_TOO_LARGE');
    }
    const records = await this.client.crmCustomer.findMany({
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      select: {
        customerNumber: true,
        displayName: true,
        kind: true,
        locality: true,
        owner: { select: { displayName: true } },
        sourceChannel: { select: { name: true } },
        saleLinks: { select: { id: true }, take: 1, where: purchaseLink },
        contactPoints: {
          orderBy: { createdAt: 'asc' },
          select: { kind: true, value: true },
          where: {
            isPrimary: true,
            kind: { in: ['PHONE', 'WHATSAPP', 'EMAIL'] },
            removedAt: null,
          },
        },
      },
      where,
    });
    const rows = records.map((record) => {
      const contact = (kind: 'EMAIL' | 'PHONE' | 'WHATSAPP') =>
        record.contactPoints.find((point) => point.kind === kind)?.value ??
        null;
      return [
        record.customerNumber,
        record.displayName,
        record.kind === 'BUSINESS' ? 'Negocio' : 'Persona',
        record.saleLinks.length > 0 ? 'Cliente' : 'Prospecto',
        record.sourceChannel?.name ?? null,
        record.owner?.displayName ?? null,
        record.locality,
        contact('PHONE'),
        contact('WHATSAPP'),
        contact('EMAIL'),
      ];
    });
    await this.client.auditLog.create({
      data: {
        action: 'crm.segment.exported',
        actorUserId: reader.userId,
        entityId: id,
        entityType: 'CrmSegment',
        metadata: {
          columns: crmExportColumns.map(([key]) => key),
          rowCount: rows.length,
          segmentVersion: segment.version,
          via: reader.via,
        },
      },
    });
    return {
      document: csvDocument(
        crmExportColumns.map(([, header]) => header),
        rows,
      ),
      filename: csvFilename('crm-segmento', now),
      rowCount: rows.length,
    };
  }

  /** Purchase filters reveal sale dates; every referenced id must exist. */
  private async assertFilters(
    transaction: CrmTransaction,
    userId: string,
    filters: NormalizedSegmentFilters,
  ): Promise<void> {
    if (
      usesPurchaseFilters(filters) &&
      !(await this.permissions.hasPermissionUsing(
        transaction,
        userId,
        'sales.read',
      ))
    ) {
      throw new CrmError('CRM_SEGMENT_FILTER_FORBIDDEN');
    }
    const checks: Promise<boolean>[] = [];
    if (filters.channelIds) {
      const ids = filters.channelIds;
      checks.push(
        transaction.crmChannel
          .count({ where: { id: { in: ids } } })
          .then((count) => count === ids.length),
      );
    }
    if (filters.ownerUserId && filters.ownerUserId !== crmUnassignedOwner) {
      const ownerId = filters.ownerUserId;
      checks.push(
        transaction.user
          .count({ where: { id: ownerId } })
          .then((count) => count === 1),
      );
    }
    if (filters.stageId) {
      const stageId = filters.stageId;
      checks.push(
        transaction.crmPipelineStage
          .count({ where: { id: stageId } })
          .then((count) => count === 1),
      );
    }
    if (filters.interestProductId) {
      const productId = filters.interestProductId;
      checks.push(
        transaction.product
          .count({ where: { id: productId } })
          .then((count) => count === 1),
      );
    }
    if ((await Promise.all(checks)).some((found) => !found)) {
      throw new CrmError('CRM_REFERENCE_INVALID');
    }
  }

  private async assertNameFree(
    transaction: CrmTransaction,
    name: string,
    exceptId: string | null,
  ): Promise<void> {
    const taken = await transaction.crmSegment.findFirst({
      select: { id: true },
      where: {
        archivedAt: null,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (taken) throw new CrmError('CRM_SEGMENT_NAME_TAKEN');
  }

  private async insert(
    transaction: CrmTransaction,
    data: Prisma.CrmSegmentUncheckedCreateInput,
  ): Promise<{ id: string; version: number }> {
    try {
      return await transaction.crmSegment.create({
        data,
        select: { id: true, version: true },
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new CrmError('CRM_SEGMENT_NAME_TAKEN');
      throw error;
    }
  }

  private async lock(
    transaction: CrmTransaction,
    id: string,
    expectedVersion: number,
  ): Promise<LockedSegment> {
    const rows = await transaction.$queryRaw<LockedSegment[]>`
      SELECT id, version, archived_at FROM crm_segments WHERE id = ${id}::uuid FOR UPDATE
    `;
    const row = rows[0];
    if (!row) throw new CrmError('CRM_SEGMENT_NOT_FOUND');
    if (row.archived_at !== null) throw new CrmError('CRM_SEGMENT_ARCHIVED');
    if (row.version !== expectedVersion) throw new CrmError('CRM_STALE_UPDATE');
    return row;
  }

  private async map(record: SegmentRecord, now: Date): Promise<CrmSegmentView> {
    const filters = storedSegmentFilters(record.filters);
    const memberCount = record.archivedAt
      ? 0
      : await this.client.crmCustomer.count({
          where: await segmentWhere(this.client, filters, now),
        });
    return {
      archived: record.archivedAt !== null,
      archivedAt: record.archivedAt?.toISOString() ?? null,
      archivedBy: record.archivedBy,
      createdAt: record.createdAt.toISOString(),
      createdBy: record.createdBy,
      description: record.description,
      filters: filters as CrmSegmentFilters,
      id: record.id,
      memberCount,
      name: record.name,
      references: await this.references(filters),
      updatedAt: record.updatedAt.toISOString(),
      version: record.version,
    };
  }

  private async references(
    filters: NormalizedSegmentFilters,
  ): Promise<CrmSegmentReferences> {
    const ownerId =
      filters.ownerUserId && filters.ownerUserId !== crmUnassignedOwner
        ? filters.ownerUserId
        : null;
    const [channels, owner, stage, product] = await Promise.all([
      filters.channelIds
        ? this.client.crmChannel.findMany({
            orderBy: [{ position: 'asc' }, { name: 'asc' }],
            select: { code: true, id: true, name: true },
            where: { id: { in: filters.channelIds } },
          })
        : [],
      ownerId
        ? this.client.user.findUnique({
            select: { displayName: true, id: true },
            where: { id: ownerId },
          })
        : null,
      filters.stageId
        ? this.client.crmPipelineStage.findUnique({
            select: { id: true, name: true },
            where: { id: filters.stageId },
          })
        : null,
      filters.interestProductId
        ? this.client.product.findUnique({
            select: { code: true, id: true, name: true },
            where: { id: filters.interestProductId },
          })
        : null,
    ]);
    return { channels, owner, product, stage };
  }

  private async view(id: string): Promise<CrmSegmentView> {
    const record = await this.client.crmSegment.findUnique({
      select: segmentSelect,
      where: { id },
    });
    if (!record) throw new CrmError('CRM_SEGMENT_NOT_FOUND');
    return this.map(record, new Date());
  }
}

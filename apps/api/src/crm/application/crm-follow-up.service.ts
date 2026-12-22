import type {
  CloseCrmFollowUpRequest,
  CreateCrmFollowUpRequest,
  CrmActor,
  CrmFollowUpListQuery,
  CrmFollowUpStatus,
  CrmFollowUpSummary,
  CrmFollowUpView,
  PaginatedData,
  UpdateCrmFollowUpRequest,
} from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { pageOffset, pageResult } from '../../common/pagination.js';
import { positiveVersion, requireUuid } from '../domain/crm-customer-input.js';
import {
  followUpStatus,
  normalizeFollowUpCreate,
  normalizeFollowUpUpdate,
  normalizeOutcomeNote,
} from '../domain/crm-pipeline-input.js';
import { CrmError } from '../domain/crm.errors.js';
import { CrmAccess } from './crm-access.js';
import {
  CrmCommandRunner,
  normalizeActor,
  type CrmTransaction,
} from './crm-command-runner.js';

const person = { select: { id: true, displayName: true } } as const;

const followUpSelect = {
  id: true,
  title: true,
  dueAt: true,
  status: true,
  outcomeNote: true,
  completedAt: true,
  createdAt: true,
  version: true,
  assignee: person,
  completedBy: person,
  createdBy: person,
  customer: { select: { id: true, customerNumber: true, displayName: true } },
  opportunity: {
    select: { id: true, opportunityNumber: true, title: true },
  },
} as const satisfies Prisma.CrmFollowUpSelect;

type FollowUpRecord = Prisma.CrmFollowUpGetPayload<{
  select: typeof followUpSelect;
}>;

function mapFollowUp(record: FollowUpRecord, now: Date): CrmFollowUpView {
  return {
    assignee: record.assignee,
    completedAt: record.completedAt?.toISOString() ?? null,
    completedBy: record.completedBy,
    createdAt: record.createdAt.toISOString(),
    createdBy: record.createdBy,
    customer: record.customer,
    dueAt: record.dueAt.toISOString(),
    id: record.id,
    opportunity: record.opportunity,
    outcomeNote: record.outcomeNote,
    overdue: record.status === 'PENDING' && record.dueAt < now,
    status: record.status,
    title: record.title,
    version: record.version,
  };
}

interface LockedFollowUp {
  id: string;
  version: number;
  status: CrmFollowUpStatus;
}

/** ADR-027 CRM-2: in-app follow-ups and reminders; no external delivery. */
export class CrmFollowUpService {
  private readonly access: CrmAccess;
  private readonly runner: CrmCommandRunner;

  constructor(private readonly client: DatabaseClient) {
    this.access = new CrmAccess(client);
    this.runner = new CrmCommandRunner(client);
  }

  async list(
    actor: CrmActor,
    query: CrmFollowUpListQuery,
    now = new Date(),
  ): Promise<PaginatedData<CrmFollowUpView>> {
    await this.access.authorize(actor, 'crm.read');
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
    const status = query.status ? followUpStatus(query.status) : undefined;
    const where: Prisma.CrmFollowUpWhereInput = {
      ...(status ? { status } : {}),
      ...(query.assigneeUserId
        ? { assigneeUserId: requireUuid(query.assigneeUserId) }
        : {}),
      ...(query.customerId
        ? { customerId: requireUuid(query.customerId) }
        : {}),
      ...(query.opportunityId
        ? { opportunityId: requireUuid(query.opportunityId) }
        : {}),
    };
    const orderBy: Prisma.CrmFollowUpOrderByWithRelationInput[] =
      status === 'PENDING'
        ? [{ dueAt: 'asc' }, { id: 'asc' }]
        : [{ status: 'asc' }, { dueAt: 'desc' }, { id: 'asc' }];
    const [totalItems, records] = await this.client.$transaction([
      this.client.crmFollowUp.count({ where }),
      this.client.crmFollowUp.findMany({
        orderBy,
        select: followUpSelect,
        skip: pageOffset({ page, pageSize }),
        take: pageSize,
        where,
      }),
    ]);
    return pageResult(
      records.map((record) => mapFollowUp(record, now)),
      totalItems,
      { page, pageSize },
    );
  }

  /**
   * The reader's own pending follow-ups, by calendar day in America/Managua:
   * overdue (due before now), due later today, and due in the next seven days.
   */
  async summary(
    actor: CrmActor,
    now = new Date(),
  ): Promise<CrmFollowUpSummary> {
    const reader = await this.access.authorize(actor, 'crm.read');
    const rows = await this.client.$queryRaw<
      { overdue: bigint; due_today: bigint; upcoming: bigint }[]
    >`
      WITH local AS (
        SELECT
          due_at,
          (due_at AT TIME ZONE 'America/Managua')::date AS due_day,
          (${now}::timestamptz AT TIME ZONE 'America/Managua')::date AS today
        FROM crm_follow_ups
        WHERE assignee_user_id = ${reader.userId}::uuid AND status = 'PENDING'
      )
      SELECT
        COUNT(*) FILTER (WHERE due_at < ${now}::timestamptz) AS overdue,
        COUNT(*) FILTER (WHERE due_at >= ${now}::timestamptz AND due_day = today) AS due_today,
        COUNT(*) FILTER (WHERE due_day > today AND due_day <= today + 7) AS upcoming
      FROM local
    `;
    const row = rows[0];
    return {
      dueToday: Number(row?.due_today ?? 0n),
      overdue: Number(row?.overdue ?? 0n),
      upcoming: Number(row?.upcoming ?? 0n),
    };
  }

  async create(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    input: CreateCrmFollowUpRequest,
  ): Promise<CrmFollowUpView> {
    const who = normalizeActor(actor);
    const normalized = normalizeFollowUpCreate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.follow_up.create',
      permission: 'crm.manage',
      request: { ...normalized, dueAt: normalized.dueAt.toISOString() },
      execute: async (transaction) => {
        await this.access.lockActiveCustomer(
          transaction,
          normalized.customerId,
        );
        const assigneeUserId = normalized.assigneeUserId ?? who.userId;
        await this.access.assertActiveUser(transaction, assigneeUserId);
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
        const followUp = await transaction.crmFollowUp.create({
          data: {
            assigneeUserId,
            createdByUserId: who.userId,
            customerId: normalized.customerId,
            dueAt: normalized.dueAt,
            opportunityId: normalized.opportunityId,
            title: normalized.title,
          },
          select: { id: true, version: true },
        });
        return {
          audit: {
            action: 'crm.follow_up.created',
            entityId: followUp.id,
            entityType: 'CrmFollowUp',
            metadata: {
              assigneeUserId,
              customerId: normalized.customerId,
              opportunityId: normalized.opportunityId,
            },
          },
          result: { followUpId: followUp.id, version: followUp.version },
        };
      },
    });
    return this.view(String(result.followUpId));
  }

  /** Reschedule, rename or reassign a pending follow-up. */
  async update(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    followUpId: string,
    input: UpdateCrmFollowUpRequest,
  ): Promise<CrmFollowUpView> {
    const who = normalizeActor(actor);
    const id = requireUuid(followUpId);
    const normalized = normalizeFollowUpUpdate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.follow_up.update',
      permission: 'crm.manage',
      request: {
        changes: {
          ...normalized.changes,
          dueAt: normalized.changes.dueAt?.toISOString(),
        },
        expectedVersion: normalized.expectedVersion,
        followUpId: id,
      },
      execute: async (transaction) => {
        const locked = await this.lockPending(
          transaction,
          id,
          normalized.expectedVersion,
        );
        const current = await transaction.crmFollowUp.findUniqueOrThrow({
          select: { assigneeUserId: true, dueAt: true, title: true },
          where: { id },
        });
        const { changes } = normalized;
        const changedFields: string[] = [];
        if (changes.title !== undefined && changes.title !== current.title) {
          changedFields.push('title');
        }
        if (
          changes.dueAt !== undefined &&
          changes.dueAt.getTime() !== current.dueAt.getTime()
        ) {
          changedFields.push('dueAt');
        }
        if (
          changes.assigneeUserId !== undefined &&
          changes.assigneeUserId !== current.assigneeUserId
        ) {
          await this.access.assertActiveUser(
            transaction,
            changes.assigneeUserId,
          );
          changedFields.push('assigneeUserId');
        }
        if (changedFields.length === 0) {
          return {
            audit: null,
            result: { followUpId: id, version: locked.version },
          };
        }
        const updated = await transaction.crmFollowUp.update({
          data: {
            ...(changedFields.includes('title')
              ? { title: changes.title }
              : {}),
            ...(changedFields.includes('dueAt')
              ? { dueAt: changes.dueAt }
              : {}),
            ...(changedFields.includes('assigneeUserId')
              ? { assigneeUserId: changes.assigneeUserId }
              : {}),
            version: { increment: 1 },
          },
          select: { version: true },
          where: { id },
        });
        return {
          audit: {
            action: 'crm.follow_up.updated',
            entityId: id,
            entityType: 'CrmFollowUp',
            metadata: { changedFields, version: updated.version },
          },
          result: { followUpId: id, version: updated.version },
        };
      },
    });
    return this.view(String(result.followUpId));
  }

  complete(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    followUpId: string,
    input: CloseCrmFollowUpRequest,
  ): Promise<CrmFollowUpView> {
    return this.close(actor, idempotencyKey, followUpId, input, 'DONE');
  }

  cancel(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    followUpId: string,
    input: CloseCrmFollowUpRequest,
  ): Promise<CrmFollowUpView> {
    return this.close(actor, idempotencyKey, followUpId, input, 'CANCELLED');
  }

  private async close(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    followUpId: string,
    input: CloseCrmFollowUpRequest,
    status: 'CANCELLED' | 'DONE',
  ): Promise<CrmFollowUpView> {
    const who = normalizeActor(actor);
    const id = requireUuid(followUpId);
    const expectedVersion = positiveVersion(input?.expectedVersion);
    const outcomeNote = normalizeOutcomeNote(input?.outcomeNote);
    const result = await this.runner.run(who, idempotencyKey, {
      operation:
        status === 'DONE' ? 'crm.follow_up.complete' : 'crm.follow_up.cancel',
      permission: 'crm.manage',
      request: { expectedVersion, followUpId: id, outcomeNote },
      execute: async (transaction, now) => {
        await this.lockPending(transaction, id, expectedVersion);
        const updated = await transaction.crmFollowUp.update({
          data: {
            completedAt: now,
            completedByUserId: who.userId,
            outcomeNote,
            status,
            version: { increment: 1 },
          },
          select: { version: true },
          where: { id },
        });
        return {
          audit: {
            action:
              status === 'DONE'
                ? 'crm.follow_up.completed'
                : 'crm.follow_up.cancelled',
            entityId: id,
            entityType: 'CrmFollowUp',
            metadata: {
              hasOutcomeNote: outcomeNote !== null,
              version: updated.version,
            },
          },
          result: { followUpId: id, version: updated.version },
        };
      },
    });
    return this.view(String(result.followUpId));
  }

  private async lockPending(
    transaction: CrmTransaction,
    id: string,
    expectedVersion: number,
  ): Promise<LockedFollowUp> {
    const rows = await transaction.$queryRaw<LockedFollowUp[]>`
      SELECT id, version, status FROM crm_follow_ups WHERE id = ${id}::uuid FOR UPDATE
    `;
    const row = rows[0];
    if (!row) throw new CrmError('CRM_FOLLOW_UP_NOT_FOUND');
    if (row.status !== 'PENDING') throw new CrmError('CRM_FOLLOW_UP_CLOSED');
    if (row.version !== expectedVersion) throw new CrmError('CRM_STALE_UPDATE');
    return row;
  }

  private async view(id: string): Promise<CrmFollowUpView> {
    const record = await this.client.crmFollowUp.findUniqueOrThrow({
      select: followUpSelect,
      where: { id },
    });
    return mapFollowUp(record, new Date());
  }
}

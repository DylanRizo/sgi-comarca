import type {
  CreateCrmOpportunityRequest,
  CrmActor,
  CrmOpportunityDetail,
  CrmPipelineOutcome,
  LoseCrmOpportunityRequest,
  MoveCrmOpportunityRequest,
  UpdateCrmOpportunityRequest,
  WinCrmOpportunityRequest,
} from '@sgi/contracts';
import type { DatabaseClient } from '@sgi/database';

import { positiveVersion, requireUuid } from '../domain/crm-customer-input.js';
import {
  normalizeLostReason,
  normalizeOpportunityCreate,
  normalizeOpportunityUpdate,
} from '../domain/crm-pipeline-input.js';
import { CrmError } from '../domain/crm.errors.js';
import { CrmAccess } from './crm-access.js';
import {
  CrmCommandRunner,
  normalizeActor,
  type CrmTransaction,
} from './crm-command-runner.js';
import { CrmPipelineReadService } from './crm-pipeline-read.service.js';

const manage = 'crm.manage';

interface LockedOpportunity {
  id: string;
  version: number;
  status: CrmPipelineOutcome;
  stage_id: string;
  estimated_amount: string | null;
}

function managuaDate(value: string | null): Date | null {
  return value === null ? null : new Date(`${value}T00:00:00Z`);
}

export class CrmOpportunityCommandService {
  private readonly runner: CrmCommandRunner;
  private readonly access: CrmAccess;
  private readonly reads: CrmPipelineReadService;

  constructor(client: DatabaseClient) {
    this.runner = new CrmCommandRunner(client);
    this.access = new CrmAccess(client);
    this.reads = new CrmPipelineReadService(client);
  }

  async create(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    input: CreateCrmOpportunityRequest,
  ): Promise<CrmOpportunityDetail> {
    const who = normalizeActor(actor);
    const normalized = normalizeOpportunityCreate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.opportunity.create',
      permission: manage,
      request: normalized,
      execute: async (transaction, now) => {
        await this.assertMoneyAllowed(
          transaction,
          who.userId,
          normalized.estimatedAmount !== null,
        );
        await this.access.lockActiveCustomer(
          transaction,
          normalized.customerId,
        );
        if (normalized.ownerUserId) {
          await this.access.assertActiveUser(
            transaction,
            normalized.ownerUserId,
          );
        }
        const stage = await this.openStage(transaction, normalized.stageId);
        const opportunity = await transaction.crmOpportunity.create({
          data: {
            createdByUserId: who.userId,
            customerId: normalized.customerId,
            estimatedAmount: normalized.estimatedAmount,
            expectedCloseDate: managuaDate(normalized.expectedCloseDate),
            ownerUserId: normalized.ownerUserId,
            stageEnteredAt: now,
            stageId: stage.id,
            status: 'OPEN',
            title: normalized.title,
          },
          select: { id: true, version: true },
        });
        await transaction.crmOpportunityStageChange.create({
          data: {
            actorUserId: who.userId,
            occurredAt: now,
            opportunityId: opportunity.id,
            toStageId: stage.id,
          },
        });
        return {
          audit: {
            action: 'crm.opportunity.created',
            entityId: opportunity.id,
            entityType: 'CrmOpportunity',
            metadata: {
              customerId: normalized.customerId,
              hasEstimatedAmount: normalized.estimatedAmount !== null,
              hasOwner: normalized.ownerUserId !== null,
              stageCode: stage.code,
            },
          },
          result: {
            opportunityId: opportunity.id,
            version: opportunity.version,
          },
        };
      },
    });
    return this.reads.detail(String(result.opportunityId), who.userId);
  }

  async update(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    opportunityId: string,
    input: UpdateCrmOpportunityRequest,
  ): Promise<CrmOpportunityDetail> {
    const who = normalizeActor(actor);
    const id = requireUuid(opportunityId);
    const normalized = normalizeOpportunityUpdate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.opportunity.update',
      permission: manage,
      request: { ...normalized, opportunityId: id },
      execute: async (transaction) => {
        const locked = await this.lockOpen(
          transaction,
          id,
          normalized.expectedVersion,
        );
        await this.assertMoneyAllowed(
          transaction,
          who.userId,
          normalized.changes.estimatedAmount !== undefined,
        );
        const current = await transaction.crmOpportunity.findUniqueOrThrow({
          select: {
            expectedCloseDate: true,
            ownerUserId: true,
            title: true,
          },
          where: { id },
        });
        const changes = normalized.changes;
        const changedFields: string[] = [];
        if (changes.title !== undefined && changes.title !== current.title) {
          changedFields.push('title');
        }
        if (
          changes.ownerUserId !== undefined &&
          changes.ownerUserId !== current.ownerUserId
        ) {
          if (changes.ownerUserId) {
            await this.access.assertActiveUser(
              transaction,
              changes.ownerUserId,
            );
          }
          changedFields.push('ownerUserId');
        }
        if (
          changes.estimatedAmount !== undefined &&
          changes.estimatedAmount !== locked.estimated_amount
        ) {
          changedFields.push('estimatedAmount');
        }
        const currentDate =
          current.expectedCloseDate?.toISOString().slice(0, 10) ?? null;
        if (
          changes.expectedCloseDate !== undefined &&
          changes.expectedCloseDate !== currentDate
        ) {
          changedFields.push('expectedCloseDate');
        }
        if (changedFields.length === 0) {
          return {
            audit: null,
            result: { opportunityId: id, version: locked.version },
          };
        }
        const updated = await transaction.crmOpportunity.update({
          data: {
            ...(changedFields.includes('title')
              ? { title: changes.title }
              : {}),
            ...(changedFields.includes('ownerUserId')
              ? { ownerUserId: changes.ownerUserId ?? null }
              : {}),
            ...(changedFields.includes('estimatedAmount')
              ? { estimatedAmount: changes.estimatedAmount ?? null }
              : {}),
            ...(changedFields.includes('expectedCloseDate')
              ? {
                  expectedCloseDate: managuaDate(
                    changes.expectedCloseDate ?? null,
                  ),
                }
              : {}),
            version: { increment: 1 },
          },
          select: { version: true },
          where: { id },
        });
        return {
          audit: {
            action: 'crm.opportunity.updated',
            entityId: id,
            entityType: 'CrmOpportunity',
            metadata: { changedFields, version: updated.version },
          },
          result: { opportunityId: id, version: updated.version },
        };
      },
    });
    return this.reads.detail(String(result.opportunityId), who.userId);
  }

  /** Move between open stages; closing uses win or lose. */
  async move(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    opportunityId: string,
    input: MoveCrmOpportunityRequest,
  ): Promise<CrmOpportunityDetail> {
    const who = normalizeActor(actor);
    const id = requireUuid(opportunityId);
    const expectedVersion = positiveVersion(input?.expectedVersion);
    const stageId = requireUuid(input?.stageId);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.opportunity.move',
      permission: manage,
      request: { expectedVersion, opportunityId: id, stageId },
      execute: async (transaction, now) => {
        const locked = await this.lockOpen(transaction, id, expectedVersion);
        const stage = await this.openStage(transaction, stageId);
        if (stage.id === locked.stage_id) {
          throw new CrmError('CRM_STAGE_INVALID');
        }
        return this.changeStage(transaction, who.userId, locked, now, {
          action: 'crm.opportunity.moved',
          stage,
          status: 'OPEN',
        });
      },
    });
    return this.reads.detail(String(result.opportunityId), who.userId);
  }

  async win(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    opportunityId: string,
    input: WinCrmOpportunityRequest,
  ): Promise<CrmOpportunityDetail> {
    return this.close(actor, idempotencyKey, opportunityId, input, 'WON', null);
  }

  async lose(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    opportunityId: string,
    input: LoseCrmOpportunityRequest,
  ): Promise<CrmOpportunityDetail> {
    return this.close(
      actor,
      idempotencyKey,
      opportunityId,
      input,
      'LOST',
      normalizeLostReason(input?.reason),
    );
  }

  private async close(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    opportunityId: string,
    input: { expectedVersion: number },
    outcome: 'LOST' | 'WON',
    lostReason: string | null,
  ): Promise<CrmOpportunityDetail> {
    const who = normalizeActor(actor);
    const id = requireUuid(opportunityId);
    const expectedVersion = positiveVersion(input?.expectedVersion);
    const result = await this.runner.run(who, idempotencyKey, {
      operation:
        outcome === 'WON' ? 'crm.opportunity.win' : 'crm.opportunity.lose',
      permission: manage,
      request: { expectedVersion, lostReason, opportunityId: id },
      execute: async (transaction, now) => {
        const locked = await this.lockOpen(transaction, id, expectedVersion);
        const stage = await transaction.crmPipelineStage.findFirst({
          orderBy: [{ position: 'asc' }, { name: 'asc' }],
          select: { code: true, id: true },
          where: { active: true, outcome },
        });
        if (!stage) throw new CrmError('CRM_STAGE_INVALID');
        return this.changeStage(transaction, who.userId, locked, now, {
          action:
            outcome === 'WON' ? 'crm.opportunity.won' : 'crm.opportunity.lost',
          lostReason,
          stage,
          status: outcome,
        });
      },
    });
    return this.reads.detail(String(result.opportunityId), who.userId);
  }

  private async changeStage(
    transaction: CrmTransaction,
    actorUserId: string,
    locked: LockedOpportunity,
    now: Date,
    change: {
      action: string;
      stage: { id: string; code: string };
      status: CrmPipelineOutcome;
      lostReason?: string | null;
    },
  ) {
    const closing = change.status !== 'OPEN';
    const updated = await transaction.crmOpportunity.update({
      data: {
        stageEnteredAt: now,
        stageId: change.stage.id,
        status: change.status,
        version: { increment: 1 },
        ...(closing
          ? {
              closedAt: now,
              closedByUserId: actorUserId,
              lostReason: change.lostReason ?? null,
            }
          : {}),
      },
      select: { version: true },
      where: { id: locked.id },
    });
    await transaction.crmOpportunityStageChange.create({
      data: {
        actorUserId,
        fromStageId: locked.stage_id,
        occurredAt: now,
        opportunityId: locked.id,
        toStageId: change.stage.id,
      },
    });
    return {
      audit: {
        action: change.action,
        entityId: locked.id,
        entityType: 'CrmOpportunity',
        metadata: {
          fromStageId: locked.stage_id,
          toStageCode: change.stage.code,
          version: updated.version,
        },
      },
      result: { opportunityId: locked.id, version: updated.version },
    };
  }

  private async lockOpen(
    transaction: CrmTransaction,
    id: string,
    expectedVersion: number,
  ): Promise<LockedOpportunity> {
    const rows = await transaction.$queryRaw<LockedOpportunity[]>`
      SELECT id, version, status, stage_id, estimated_amount::text AS estimated_amount
      FROM crm_opportunities
      WHERE id = ${id}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    if (!row) throw new CrmError('CRM_OPPORTUNITY_NOT_FOUND');
    if (row.status !== 'OPEN') throw new CrmError('CRM_OPPORTUNITY_CLOSED');
    if (row.version !== expectedVersion) throw new CrmError('CRM_STALE_UPDATE');
    return row;
  }

  /** The requested open stage, or the first active open stage. */
  private async openStage(
    transaction: CrmTransaction,
    stageId: string | null,
  ): Promise<{ id: string; code: string }> {
    const stage = await transaction.crmPipelineStage.findFirst({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      select: { code: true, id: true },
      where: {
        active: true,
        outcome: 'OPEN',
        ...(stageId ? { id: stageId } : {}),
      },
    });
    if (!stage) throw new CrmError('CRM_STAGE_INVALID');
    return stage;
  }

  /** Every amount the CRM records or shows also requires finances.read. */
  private async assertMoneyAllowed(
    transaction: CrmTransaction,
    userId: string,
    touchesMoney: boolean,
  ): Promise<void> {
    if (touchesMoney && !(await this.access.canSeeMoney(userId, transaction))) {
      throw new CrmError('CRM_MONEY_PERMISSION_DENIED');
    }
  }
}

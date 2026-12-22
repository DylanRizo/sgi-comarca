import {
  crmLimits,
  type CrmActor,
  type CrmOpportunityCard,
  type CrmOpportunityDetail,
  type CrmOpportunityListQuery,
  type CrmPipelineBoard,
  type CrmPipelineBoardQuery,
  type CrmPipelineColumn,
  type CrmPipelineStageView,
  type PaginatedData,
} from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { pageOffset, pageResult } from '../../common/pagination.js';
import { requireUuid } from '../domain/crm-customer-input.js';
import { pipelineOutcome } from '../domain/crm-pipeline-input.js';
import { foldForSearch } from '../domain/crm-text.js';
import { CrmError } from '../domain/crm.errors.js';
import { CrmAccess } from './crm-access.js';

const person = { select: { id: true, displayName: true } } as const;

const cardSelect = {
  id: true,
  opportunityNumber: true,
  title: true,
  status: true,
  stageId: true,
  estimatedAmount: true,
  expectedCloseDate: true,
  stageEnteredAt: true,
  closedAt: true,
  version: true,
  customer: { select: { id: true, customerNumber: true, displayName: true } },
  owner: person,
} as const satisfies Prisma.CrmOpportunitySelect;

const stageSelect = {
  id: true,
  code: true,
  name: true,
  position: true,
  outcome: true,
} as const satisfies Prisma.CrmPipelineStageSelect;

const detailSelect = {
  ...cardSelect,
  lostReason: true,
  createdAt: true,
  closedBy: person,
  createdBy: person,
  stage: { select: stageSelect },
  stageChanges: {
    orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      occurredAt: true,
      actor: person,
      fromStage: { select: { id: true, name: true } },
      toStage: { select: { id: true, name: true } },
    },
  },
} as const satisfies Prisma.CrmOpportunitySelect;

type CardRecord = Prisma.CrmOpportunityGetPayload<{
  select: typeof cardSelect;
}>;

function businessDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export function mapCard(
  record: CardRecord,
  amountsVisible: boolean,
  overdueFollowUps: number,
): CrmOpportunityCard {
  return {
    id: record.id,
    opportunityNumber: record.opportunityNumber,
    title: record.title,
    status: record.status,
    stageId: record.stageId,
    customer: record.customer,
    owner: record.owner,
    estimatedAmount:
      amountsVisible && record.estimatedAmount
        ? record.estimatedAmount.toFixed(2)
        : null,
    expectedCloseDate: businessDate(record.expectedCloseDate),
    stageEnteredAt: record.stageEnteredAt.toISOString(),
    closedAt: record.closedAt?.toISOString() ?? null,
    overdueFollowUps,
    version: record.version,
  };
}

function literal(value: string): string {
  return value.replace(/[\\%_]/gu, '');
}

export class CrmPipelineReadService {
  private readonly access: CrmAccess;

  constructor(private readonly client: DatabaseClient) {
    this.access = new CrmAccess(client);
  }

  async stages(actor: CrmActor): Promise<readonly CrmPipelineStageView[]> {
    await this.access.authorize(actor, 'crm.read');
    return this.activeStages();
  }

  activeStages(): Promise<CrmPipelineStageView[]> {
    return this.client.crmPipelineStage.findMany({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      select: stageSelect,
      where: { active: true },
    });
  }

  /**
   * Open stages list every open opportunity, oldest in the stage first, so
   * what has waited longest is seen first. Won and lost stages list only
   * recent closures. Totals cover the whole column, not just the cards sent.
   */
  async board(
    actor: CrmActor,
    query: CrmPipelineBoardQuery,
    now = new Date(),
  ): Promise<CrmPipelineBoard> {
    const reader = await this.access.authorize(actor, 'crm.read');
    const amountsVisible = await this.access.canSeeMoney(reader.userId);
    const filters: Prisma.CrmOpportunityWhereInput[] = [];
    if (query.ownerUserId) {
      filters.push({ ownerUserId: requireUuid(query.ownerUserId) });
    }
    if (query.customerId) {
      filters.push({ customerId: requireUuid(query.customerId) });
    }
    const search = literal(
      foldForSearch(query.q ?? '').slice(0, crmLimits.search),
    );
    if (search) {
      filters.push({
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { customer: { searchText: { contains: search } } },
          { opportunityNumber: { contains: search.toUpperCase() } },
        ],
      });
    }
    const closedSince = new Date(
      now.getTime() - crmLimits.closedWindowDays * 24 * 60 * 60 * 1000,
    );
    const stages = await this.activeStages();
    const columns = await Promise.all(
      stages.map(async (stage): Promise<CrmPipelineColumn> => {
        const where: Prisma.CrmOpportunityWhereInput = {
          AND: [
            { stageId: stage.id, status: stage.outcome },
            ...(stage.outcome === 'OPEN'
              ? []
              : [{ closedAt: { gte: closedSince } }]),
            ...filters,
          ],
        };
        const [totalItems, aggregate, records] = await Promise.all([
          this.client.crmOpportunity.count({ where }),
          amountsVisible
            ? this.client.crmOpportunity.aggregate({
                _sum: { estimatedAmount: true },
                where,
              })
            : Promise.resolve(null),
          this.client.crmOpportunity.findMany({
            orderBy:
              stage.outcome === 'OPEN'
                ? [{ stageEnteredAt: 'asc' }, { id: 'asc' }]
                : [{ closedAt: 'desc' }, { id: 'asc' }],
            select: cardSelect,
            take: crmLimits.boardCardsPerColumn,
            where,
          }),
        ]);
        const overdue = await this.overdueCounts(
          records.map((record) => record.id),
          now,
        );
        return {
          cards: records.map((record) =>
            mapCard(record, amountsVisible, overdue.get(record.id) ?? 0),
          ),
          estimatedTotal: aggregate
            ? (aggregate._sum.estimatedAmount?.toFixed(2) ?? '0.00')
            : null,
          stage,
          totalItems,
          truncated: totalItems > records.length,
        };
      }),
    );
    return {
      amountsVisible,
      closedWindowDays: crmLimits.closedWindowDays,
      columns,
    };
  }

  async list(
    actor: CrmActor,
    query: CrmOpportunityListQuery,
  ): Promise<PaginatedData<CrmOpportunityCard>> {
    const reader = await this.access.authorize(actor, 'crm.read');
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    ) {
      throw new CrmError('CRM_REQUEST_INVALID');
    }
    const where: Prisma.CrmOpportunityWhereInput = {
      ...(query.customerId
        ? { customerId: requireUuid(query.customerId) }
        : {}),
      ...(query.status ? { status: pipelineOutcome(query.status) } : {}),
    };
    const amountsVisible = await this.access.canSeeMoney(reader.userId);
    const [totalItems, records] = await this.client.$transaction([
      this.client.crmOpportunity.count({ where }),
      this.client.crmOpportunity.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: cardSelect,
        skip: pageOffset({ page, pageSize }),
        take: pageSize,
        where,
      }),
    ]);
    const overdue = await this.overdueCounts(
      records.map((record) => record.id),
      new Date(),
    );
    return pageResult(
      records.map((record) =>
        mapCard(record, amountsVisible, overdue.get(record.id) ?? 0),
      ),
      totalItems,
      { page, pageSize },
    );
  }

  async get(actor: CrmActor, id: string): Promise<CrmOpportunityDetail> {
    const reader = await this.access.authorize(actor, 'crm.read');
    return this.detail(requireUuid(id), reader.userId);
  }

  /** Projection after a command; the command already authorized the actor. */
  async detail(
    id: string,
    readerUserId: string,
  ): Promise<CrmOpportunityDetail> {
    const record = await this.client.crmOpportunity.findUnique({
      select: detailSelect,
      where: { id },
    });
    if (!record) throw new CrmError('CRM_OPPORTUNITY_NOT_FOUND');
    const amountsVisible = await this.access.canSeeMoney(readerUserId);
    const overdue = await this.overdueCounts([record.id], new Date());
    return {
      ...mapCard(record, amountsVisible, overdue.get(record.id) ?? 0),
      amountsVisible,
      closedBy: record.closedBy,
      createdAt: record.createdAt.toISOString(),
      createdBy: record.createdBy,
      history: record.stageChanges.map((change) => ({
        actor: change.actor,
        fromStage: change.fromStage,
        id: change.id,
        occurredAt: change.occurredAt.toISOString(),
        toStage: change.toStage,
      })),
      lostReason: record.lostReason,
      stage: record.stage,
    };
  }

  private async overdueCounts(
    opportunityIds: readonly string[],
    now: Date,
  ): Promise<Map<string, number>> {
    if (opportunityIds.length === 0) return new Map();
    const groups = await this.client.crmFollowUp.groupBy({
      _count: { _all: true },
      by: ['opportunityId'],
      where: {
        dueAt: { lt: now },
        opportunityId: { in: [...opportunityIds] },
        status: 'PENDING',
      },
    });
    return new Map(
      groups.flatMap((group) =>
        group.opportunityId ? [[group.opportunityId, group._count._all]] : [],
      ),
    );
  }
}

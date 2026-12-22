import type {
  CreateCrmInteractionRequest,
  CrmActor,
  CrmInteractionListQuery,
  CrmInteractionView,
  PaginatedData,
} from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { pageOffset, pageResult } from '../../common/pagination.js';
import { requireUuid } from '../domain/crm-customer-input.js';
import { normalizeInteraction } from '../domain/crm-pipeline-input.js';
import { CrmError } from '../domain/crm.errors.js';
import { CrmAccess } from './crm-access.js';
import { CrmCommandRunner, normalizeActor } from './crm-command-runner.js';

/** Recording a moment slightly ahead of the server clock is tolerated. */
const futureToleranceMs = 5 * 60 * 1000;

const interactionSelect = {
  id: true,
  customerId: true,
  kind: true,
  direction: true,
  occurredAt: true,
  summary: true,
  recordedVia: true,
  correctsInteractionId: true,
  createdAt: true,
  actor: { select: { id: true, displayName: true } },
  opportunity: {
    select: { id: true, opportunityNumber: true, title: true },
  },
} as const satisfies Prisma.CrmInteractionSelect;

type InteractionRecord = Prisma.CrmInteractionGetPayload<{
  select: typeof interactionSelect;
}>;

function mapInteraction(record: InteractionRecord): CrmInteractionView {
  return {
    actor: record.actor,
    correctsInteractionId: record.correctsInteractionId,
    createdAt: record.createdAt.toISOString(),
    customerId: record.customerId,
    direction: record.direction,
    id: record.id,
    kind: record.kind,
    occurredAt: record.occurredAt.toISOString(),
    opportunity: record.opportunity,
    recordedVia: record.recordedVia,
    summary: record.summary,
  };
}

/** ADR-027 CRM-2: the append-only commercial timeline of a customer. */
export class CrmInteractionService {
  private readonly access: CrmAccess;
  private readonly runner: CrmCommandRunner;

  constructor(private readonly client: DatabaseClient) {
    this.access = new CrmAccess(client);
    this.runner = new CrmCommandRunner(client);
  }

  async list(
    actor: CrmActor,
    customerId: string,
    query: CrmInteractionListQuery,
  ): Promise<PaginatedData<CrmInteractionView>> {
    await this.access.authorize(actor, 'crm.read');
    const id = requireUuid(customerId);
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
    if (
      !(await this.client.crmCustomer.findUnique({
        select: { id: true },
        where: { id },
      }))
    ) {
      throw new CrmError('CRM_CUSTOMER_NOT_FOUND');
    }
    const where: Prisma.CrmInteractionWhereInput = {
      customerId: id,
      ...(query.opportunityId
        ? { opportunityId: requireUuid(query.opportunityId) }
        : {}),
    };
    const [totalItems, records] = await this.client.$transaction([
      this.client.crmInteraction.count({ where }),
      this.client.crmInteraction.findMany({
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        select: interactionSelect,
        skip: pageOffset({ page, pageSize }),
        take: pageSize,
        where,
      }),
    ]);
    return pageResult(records.map(mapInteraction), totalItems, {
      page,
      pageSize,
    });
  }

  async record(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    customerId: string,
    input: CreateCrmInteractionRequest,
  ): Promise<CrmInteractionView> {
    const who = normalizeActor(actor);
    const id = requireUuid(customerId);
    const normalized = normalizeInteraction(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.interaction.record',
      permission: 'crm.manage',
      request: {
        ...normalized,
        customerId: id,
        occurredAt: normalized.occurredAt?.toISOString() ?? null,
      },
      execute: async (transaction, now) => {
        await this.access.lockActiveCustomer(transaction, id);
        const occurredAt = normalized.occurredAt ?? now;
        if (occurredAt.getTime() > now.getTime() + futureToleranceMs) {
          throw new CrmError('CRM_REQUEST_INVALID');
        }
        if (
          normalized.opportunityId &&
          !(await transaction.crmOpportunity.findFirst({
            select: { id: true },
            where: { customerId: id, id: normalized.opportunityId },
          }))
        ) {
          throw new CrmError('CRM_REFERENCE_INVALID');
        }
        if (
          normalized.correctsInteractionId &&
          !(await transaction.crmInteraction.findFirst({
            select: { id: true },
            where: { customerId: id, id: normalized.correctsInteractionId },
          }))
        ) {
          throw new CrmError('CRM_INTERACTION_NOT_FOUND');
        }
        const interaction = await transaction.crmInteraction.create({
          data: {
            actorUserId: who.userId,
            correctsInteractionId: normalized.correctsInteractionId,
            customerId: id,
            direction: normalized.direction,
            kind: normalized.kind,
            occurredAt,
            opportunityId: normalized.opportunityId,
            recordedVia: who.via,
            summary: normalized.summary,
          },
          select: { id: true },
        });
        return {
          // The summary is commercial content; the audit keeps only its shape.
          audit: {
            action: 'crm.interaction.recorded',
            entityId: interaction.id,
            entityType: 'CrmInteraction',
            metadata: {
              customerId: id,
              direction: normalized.direction,
              isCorrection: normalized.correctsInteractionId !== null,
              kind: normalized.kind,
              opportunityId: normalized.opportunityId,
            },
          },
          result: { interactionId: interaction.id },
        };
      },
    });
    const record = await this.client.crmInteraction.findUniqueOrThrow({
      select: interactionSelect,
      where: { id: String(result.interactionId) },
    });
    return mapInteraction(record);
  }
}

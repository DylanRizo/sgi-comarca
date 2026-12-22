import {
  crmFollowUpStatuses,
  crmInteractionDirections,
  crmInteractionKinds,
  crmLimits,
  crmPipelineOutcomes,
  type CreateCrmFollowUpRequest,
  type CreateCrmInteractionRequest,
  type CreateCrmOpportunityRequest,
  type CrmFollowUpStatus,
  type CrmInteractionDirection,
  type CrmInteractionKind,
  type CrmPipelineOutcome,
  type UpdateCrmFollowUpRequest,
  type UpdateCrmOpportunityRequest,
} from '@sgi/contracts';

import { centsToMoney, moneyToCents } from '../../common/money.js';
import {
  boundedText,
  invalid,
  isRecord,
  optionalUuid,
  positiveVersion,
  requireUuid,
} from './crm-customer-input.js';

const businessDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;
const instantPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u;

/** A money string becomes its canonical `Decimal(18,2)` form, or null. */
export function optionalMoney(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return invalid();
  const cents = moneyToCents(value.trim());
  return cents === null ? invalid() : centsToMoney(cents);
}

/** `YYYY-MM-DD` that is a real calendar date. */
export function optionalBusinessDate(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return invalid();
  const match = businessDatePattern.exec(value);
  if (!match) return invalid();
  const date = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return invalid();
  }
  const year = Number(match[1]);
  return year < 2000 || year > 2100 ? invalid() : value;
}

/** ISO 8601 instant with an explicit offset, within a sane range. */
export function requireInstant(value: unknown): Date {
  if (typeof value !== 'string' || !instantPattern.test(value))
    return invalid();
  const instant = new Date(value);
  const year = instant.getUTCFullYear();
  if (Number.isNaN(instant.getTime()) || year < 2000 || year > 2100) {
    return invalid();
  }
  return instant;
}

function multiline(
  value: unknown,
  limit: number,
  required: boolean,
): string | null {
  if (value === undefined || value === null) return required ? invalid() : null;
  if (typeof value !== 'string') return invalid();
  const cleaned = value.replace(/\r\n?/gu, '\n').trim();
  if (!cleaned) return required ? invalid() : null;
  return cleaned.length > limit ? invalid() : cleaned;
}

export function pipelineOutcome(value: unknown): CrmPipelineOutcome {
  return crmPipelineOutcomes.includes(value as CrmPipelineOutcome)
    ? (value as CrmPipelineOutcome)
    : invalid();
}

export function followUpStatus(value: unknown): CrmFollowUpStatus {
  return crmFollowUpStatuses.includes(value as CrmFollowUpStatus)
    ? (value as CrmFollowUpStatus)
    : invalid();
}

export interface NormalizedOpportunityCreate {
  customerId: string;
  title: string;
  stageId: string | null;
  ownerUserId: string | null;
  estimatedAmount: string | null;
  expectedCloseDate: string | null;
}

export function normalizeOpportunityCreate(
  input: CreateCrmOpportunityRequest,
): NormalizedOpportunityCreate {
  if (!isRecord(input)) return invalid();
  return {
    customerId: requireUuid(input.customerId),
    estimatedAmount: optionalMoney(input.estimatedAmount),
    expectedCloseDate: optionalBusinessDate(input.expectedCloseDate),
    ownerUserId: optionalUuid(input.ownerUserId),
    stageId: optionalUuid(input.stageId),
    title: boundedText(input.title, crmLimits.opportunityTitle, true) ?? '',
  };
}

export interface NormalizedOpportunityUpdate {
  expectedVersion: number;
  changes: Partial<
    Pick<
      NormalizedOpportunityCreate,
      'title' | 'ownerUserId' | 'estimatedAmount' | 'expectedCloseDate'
    >
  >;
}

export function normalizeOpportunityUpdate(
  input: UpdateCrmOpportunityRequest,
): NormalizedOpportunityUpdate {
  if (!isRecord(input)) return invalid();
  const changes: NormalizedOpportunityUpdate['changes'] = {};
  if (input.title !== undefined) {
    changes.title =
      boundedText(input.title, crmLimits.opportunityTitle, true) ?? '';
  }
  if (input.ownerUserId !== undefined) {
    changes.ownerUserId = optionalUuid(input.ownerUserId);
  }
  if (input.estimatedAmount !== undefined) {
    changes.estimatedAmount = optionalMoney(input.estimatedAmount);
  }
  if (input.expectedCloseDate !== undefined) {
    changes.expectedCloseDate = optionalBusinessDate(input.expectedCloseDate);
  }
  return { changes, expectedVersion: positiveVersion(input.expectedVersion) };
}

export function normalizeLostReason(value: unknown): string {
  return boundedText(value, crmLimits.lostReason, true) ?? '';
}

export interface NormalizedInteraction {
  kind: CrmInteractionKind;
  direction: CrmInteractionDirection;
  occurredAt: Date | null;
  summary: string;
  opportunityId: string | null;
  correctsInteractionId: string | null;
}

/** A note is always internal, and any other kind always has a direction. */
export function normalizeInteraction(
  input: CreateCrmInteractionRequest,
): NormalizedInteraction {
  if (!isRecord(input)) return invalid();
  const kind = crmInteractionKinds.includes(input.kind)
    ? input.kind
    : invalid();
  const direction = crmInteractionDirections.includes(input.direction)
    ? input.direction
    : invalid();
  if ((kind === 'NOTE') !== (direction === 'INTERNAL')) return invalid();
  return {
    correctsInteractionId: optionalUuid(input.correctsInteractionId),
    direction,
    kind,
    occurredAt:
      input.occurredAt === undefined || input.occurredAt === null
        ? null
        : requireInstant(input.occurredAt),
    opportunityId: optionalUuid(input.opportunityId),
    summary: multiline(input.summary, crmLimits.interactionSummary, true) ?? '',
  };
}

export interface NormalizedFollowUpCreate {
  customerId: string;
  opportunityId: string | null;
  assigneeUserId: string | null;
  title: string;
  dueAt: Date;
}

export function normalizeFollowUpCreate(
  input: CreateCrmFollowUpRequest,
): NormalizedFollowUpCreate {
  if (!isRecord(input)) return invalid();
  return {
    assigneeUserId: optionalUuid(input.assigneeUserId),
    customerId: requireUuid(input.customerId),
    dueAt: requireInstant(input.dueAt),
    opportunityId: optionalUuid(input.opportunityId),
    title: boundedText(input.title, crmLimits.followUpTitle, true) ?? '',
  };
}

export interface NormalizedFollowUpUpdate {
  expectedVersion: number;
  changes: { title?: string; dueAt?: Date; assigneeUserId?: string };
}

export function normalizeFollowUpUpdate(
  input: UpdateCrmFollowUpRequest,
): NormalizedFollowUpUpdate {
  if (!isRecord(input)) return invalid();
  const changes: NormalizedFollowUpUpdate['changes'] = {};
  if (input.title !== undefined) {
    changes.title =
      boundedText(input.title, crmLimits.followUpTitle, true) ?? '';
  }
  if (input.dueAt !== undefined) changes.dueAt = requireInstant(input.dueAt);
  if (input.assigneeUserId !== undefined) {
    changes.assigneeUserId = requireUuid(input.assigneeUserId);
  }
  return { changes, expectedVersion: positiveVersion(input.expectedVersion) };
}

export function normalizeOutcomeNote(value: unknown): string | null {
  return multiline(value, crmLimits.outcomeNote, false);
}

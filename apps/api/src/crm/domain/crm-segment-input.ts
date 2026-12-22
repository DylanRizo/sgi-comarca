import {
  crmLimits,
  crmRelationships,
  crmSegmentPurchaseFilters,
  crmUnassignedOwner,
  type CreateCrmSegmentRequest,
  type CrmRelationship,
  type CrmSegmentFilters,
  type UpdateCrmSegmentRequest,
} from '@sgi/contracts';

import {
  boundedText,
  invalid,
  isRecord,
  positiveVersion,
  requireUuid,
} from './crm-customer-input.js';
import { optionalBusinessDate } from './crm-pipeline-input.js';
import { CrmError } from './crm.errors.js';

/** Filters in their canonical form: only present keys, ids lowercased. */
export interface NormalizedSegmentFilters {
  relationship?: CrmRelationship;
  channelIds?: string[];
  ownerUserId?: string;
  locality?: string;
  hasOpenOpportunity?: boolean;
  stageId?: string;
  minPurchases?: number;
  purchasedWithinDays?: number;
  noPurchaseForDays?: number;
  interestProductId?: string;
  waitlistOnly?: boolean;
  noInteractionForDays?: number;
  createdWithinDays?: number;
}

const allowedKeys = new Set<keyof CrmSegmentFilters>([
  'relationship',
  'channelIds',
  'ownerUserId',
  'locality',
  'hasOpenOpportunity',
  'stageId',
  'minPurchases',
  'purchasedWithinDays',
  'noPurchaseForDays',
  'interestProductId',
  'waitlistOnly',
  'noInteractionForDays',
  'createdWithinDays',
]);

function boundedInteger(value: unknown, maximum: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    return invalid();
  }
  return value;
}

function strictBoolean(value: unknown): boolean {
  return typeof value === 'boolean' ? value : invalid();
}

/**
 * Validate a segment definition against the closed list (version 1). Unknown
 * keys, wrong types and out-of-range values are refused, never dropped, so a
 * stored segment always means exactly what its author saw. At least one
 * filter is required.
 */
export function normalizeSegmentFilters(
  value: unknown,
): NormalizedSegmentFilters {
  if (!isRecord(value)) return invalid();
  const result: NormalizedSegmentFilters = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!allowedKeys.has(key as keyof CrmSegmentFilters)) return invalid();
    if (entry === undefined || entry === null) continue;
    switch (key as keyof CrmSegmentFilters) {
      case 'relationship':
        result.relationship = crmRelationships.includes(
          entry as CrmRelationship,
        )
          ? (entry as CrmRelationship)
          : invalid();
        break;
      case 'channelIds': {
        if (!Array.isArray(entry) || entry.length === 0) return invalid();
        if (entry.length > crmLimits.segmentChannels) return invalid();
        result.channelIds = [...new Set(entry.map(requireUuid))].sort();
        break;
      }
      case 'ownerUserId':
        result.ownerUserId =
          entry === crmUnassignedOwner
            ? crmUnassignedOwner
            : requireUuid(entry);
        break;
      case 'locality': {
        // `LIKE` wildcards are not searchable text; a value made only of them
        // would otherwise match every record.
        const text = boundedText(entry, crmLimits.locality, true) ?? '';
        const literal = text.replace(/[\\%_]/gu, '').trim();
        if (!literal) return invalid();
        result.locality = literal;
        break;
      }
      case 'hasOpenOpportunity':
        result.hasOpenOpportunity = strictBoolean(entry);
        break;
      case 'stageId':
        result.stageId = requireUuid(entry);
        break;
      case 'minPurchases':
        result.minPurchases = boundedInteger(entry, crmLimits.segmentPurchases);
        break;
      case 'purchasedWithinDays':
      case 'noPurchaseForDays':
      case 'noInteractionForDays':
      case 'createdWithinDays':
        result[key as 'createdWithinDays'] = boundedInteger(
          entry,
          crmLimits.segmentDays,
        );
        break;
      case 'interestProductId':
        result.interestProductId = requireUuid(entry);
        break;
      case 'waitlistOnly':
        result.waitlistOnly = strictBoolean(entry);
        break;
    }
  }
  // Dependent filters only make sense with the one they refine.
  if (result.stageId !== undefined && result.hasOpenOpportunity !== true) {
    return invalid();
  }
  if (result.waitlistOnly !== undefined && !result.interestProductId) {
    return invalid();
  }
  if (result.waitlistOnly === false) delete result.waitlistOnly;
  if (Object.keys(result).length === 0) return invalid();
  return Object.fromEntries(
    Object.entries(result).sort(([left], [right]) => left.localeCompare(right)),
  ) as NormalizedSegmentFilters;
}

export function usesPurchaseFilters(
  filters: NormalizedSegmentFilters,
): boolean {
  return crmSegmentPurchaseFilters.some((key) => filters[key] !== undefined);
}

/**
 * A stored definition read back for evaluation. Rows are only written through
 * `normalizeSegmentFilters`, so one that no longer validates was changed
 * around the application: refuse it instead of evaluating it loosely.
 */
export function storedSegmentFilters(value: unknown): NormalizedSegmentFilters {
  try {
    return normalizeSegmentFilters(value);
  } catch {
    throw new Error('A stored CRM segment no longer matches its filter list.');
  }
}

export interface NormalizedSegmentCreate {
  name: string;
  description: string | null;
  filters: NormalizedSegmentFilters;
}

export function normalizeSegmentCreate(
  input: CreateCrmSegmentRequest,
): NormalizedSegmentCreate {
  if (!isRecord(input)) return invalid();
  return {
    description: boundedText(
      input.description,
      crmLimits.segmentDescription,
      false,
    ),
    filters: normalizeSegmentFilters(input.filters),
    name: boundedText(input.name, crmLimits.segmentName, true) ?? '',
  };
}

export interface NormalizedSegmentUpdate {
  expectedVersion: number;
  changes: {
    name?: string;
    description?: string | null;
    filters?: NormalizedSegmentFilters;
  };
}

export function normalizeSegmentUpdate(
  input: UpdateCrmSegmentRequest,
): NormalizedSegmentUpdate {
  if (!isRecord(input)) return invalid();
  const changes: NormalizedSegmentUpdate['changes'] = {};
  if (input.name !== undefined) {
    changes.name = boundedText(input.name, crmLimits.segmentName, true) ?? '';
  }
  if (input.description !== undefined) {
    changes.description = boundedText(
      input.description,
      crmLimits.segmentDescription,
      false,
    );
  }
  if (input.filters !== undefined) {
    changes.filters = normalizeSegmentFilters(input.filters);
  }
  return { changes, expectedVersion: positiveVersion(input.expectedVersion) };
}

export interface NormalizedRange {
  from: string;
  to: string;
}

/** Inclusive Managua business dates, at most `analyticsDays` long. */
export function normalizeAnalyticsRange(
  from: unknown,
  to: unknown,
): NormalizedRange {
  let start: string | null;
  let end: string | null;
  try {
    start = optionalBusinessDate(from);
    end = optionalBusinessDate(to);
  } catch {
    throw new CrmError('CRM_RANGE_INVALID');
  }
  if (!start || !end || end < start) throw new CrmError('CRM_RANGE_INVALID');
  const days =
    (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
      86_400_000 +
    1;
  if (days > crmLimits.analyticsDays) throw new CrmError('CRM_RANGE_TOO_WIDE');
  return { from: start, to: end };
}

import {
  crmContactKinds,
  crmCustomerKinds,
  crmLimits,
  type CreateCrmCustomerRequest,
  type CrmContactKind,
  type CrmContactPointInput,
  type CrmCustomerKind,
  type UpdateCrmCustomerRequest,
} from '@sgi/contracts';

import {
  cleanNotes,
  cleanOptionalText,
  normalizeContactValue,
} from './crm-text.js';
import { CrmError } from './crm.errors.js';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export interface NormalizedContactPoint {
  id: string | null;
  kind: CrmContactKind;
  value: string;
  normalizedValue: string;
  label: string | null;
  isPrimary: boolean;
}

export interface NormalizedCustomerFields {
  kind: CrmCustomerKind;
  displayName: string;
  sourceChannelId: string | null;
  ownerUserId: string | null;
  locality: string | null;
  notes: string | null;
}

export interface NormalizedCreate {
  fields: NormalizedCustomerFields;
  contactPoints: NormalizedContactPoint[];
  acknowledgeDuplicates: boolean;
}

export interface NormalizedUpdate {
  expectedVersion: number;
  changes: Partial<NormalizedCustomerFields>;
  contactPoints: NormalizedContactPoint[] | null;
  acknowledgeDuplicates: boolean;
}

export function invalid(): never {
  throw new CrmError('CRM_REQUEST_INVALID');
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requireUuid(value: unknown): string {
  if (typeof value !== 'string' || !uuidPattern.test(value.toLowerCase())) {
    return invalid();
  }
  return value.toLowerCase();
}

export function optionalUuid(value: unknown): string | null {
  return value === null || value === undefined ? null : requireUuid(value);
}

export function boundedText(
  value: unknown,
  limit: number,
  required: boolean,
): string | null {
  if (value === undefined || value === null) {
    return required ? invalid() : null;
  }
  if (typeof value !== 'string') return invalid();
  const cleaned = cleanOptionalText(value);
  if (cleaned === null) return required ? invalid() : null;
  if (cleaned.length > limit) return invalid();
  return cleaned;
}

function notes(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return invalid();
  const cleaned = cleanNotes(value);
  if (cleaned !== null && cleaned.length > crmLimits.notes) return invalid();
  return cleaned;
}

function customerKind(value: unknown): CrmCustomerKind {
  return crmCustomerKinds.includes(value as CrmCustomerKind)
    ? (value as CrmCustomerKind)
    : invalid();
}

function contactKind(value: unknown): CrmContactKind {
  return crmContactKinds.includes(value as CrmContactKind)
    ? (value as CrmContactKind)
    : invalid();
}

export function positiveVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return invalid();
  }
  return value;
}

/**
 * Validate the complete contact set and settle exactly one primary per kind:
 * the one the caller marked, or the first of that kind when none was.
 */
export function normalizeContactPoints(
  value: unknown,
): NormalizedContactPoint[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > crmLimits.contactPoints) {
    return invalid();
  }
  const seenIds = new Set<string>();
  const seenValues = new Set<string>();
  const points = value.map((raw: unknown): NormalizedContactPoint => {
    if (!isRecord(raw)) return invalid();
    const input = raw as Partial<CrmContactPointInput>;
    const kind = contactKind(input.kind);
    const text = boundedText(input.value, crmLimits.contactValue, true) ?? '';
    const normalizedValue = normalizeContactValue(kind, text);
    const id = optionalUuid(input.id);
    if (id) {
      if (seenIds.has(id)) return invalid();
      seenIds.add(id);
    }
    // The same number may legitimately be both PHONE and WHATSAPP on one
    // record; only an exact repeat of kind and value is a mistake.
    const identity = kind + ':' + normalizedValue;
    if (seenValues.has(identity)) return invalid();
    seenValues.add(identity);
    if (input.isPrimary !== undefined && typeof input.isPrimary !== 'boolean') {
      return invalid();
    }
    return {
      id,
      kind,
      value: text,
      normalizedValue,
      label: boundedText(input.label, crmLimits.contactLabel, false),
      isPrimary: input.isPrimary === true,
    };
  });
  for (const kind of crmContactKinds) {
    const ofKind = points.filter((point) => point.kind === kind);
    const marked = ofKind.filter((point) => point.isPrimary);
    if (marked.length > 1) return invalid();
    const first = ofKind[0];
    if (marked.length === 0 && first) first.isPrimary = true;
  }
  return points;
}

function acknowledge(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') return invalid();
  return value;
}

export function normalizeCreate(
  input: CreateCrmCustomerRequest,
): NormalizedCreate {
  if (!isRecord(input)) return invalid();
  return {
    fields: {
      kind: customerKind(input.kind),
      displayName:
        boundedText(input.displayName, crmLimits.displayName, true) ?? '',
      sourceChannelId: optionalUuid(input.sourceChannelId),
      ownerUserId: optionalUuid(input.ownerUserId),
      locality: boundedText(input.locality, crmLimits.locality, false),
      notes: notes(input.notes),
    },
    contactPoints: normalizeContactPoints(input.contactPoints).map((point) =>
      point.id === null ? point : invalid(),
    ),
    acknowledgeDuplicates: acknowledge(input.acknowledgeDuplicates),
  };
}

export function normalizeUpdate(
  input: UpdateCrmCustomerRequest,
): NormalizedUpdate {
  if (!isRecord(input)) return invalid();
  const changes: Partial<NormalizedCustomerFields> = {};
  if (input.kind !== undefined) changes.kind = customerKind(input.kind);
  if (input.displayName !== undefined) {
    changes.displayName =
      boundedText(input.displayName, crmLimits.displayName, true) ?? '';
  }
  if (input.sourceChannelId !== undefined) {
    changes.sourceChannelId = optionalUuid(input.sourceChannelId);
  }
  if (input.ownerUserId !== undefined) {
    changes.ownerUserId = optionalUuid(input.ownerUserId);
  }
  if (input.locality !== undefined) {
    changes.locality = boundedText(input.locality, crmLimits.locality, false);
  }
  if (input.notes !== undefined) changes.notes = notes(input.notes);
  return {
    expectedVersion: positiveVersion(input.expectedVersion),
    changes,
    contactPoints:
      input.contactPoints === undefined
        ? null
        : normalizeContactPoints(input.contactPoints),
    acknowledgeDuplicates: acknowledge(input.acknowledgeDuplicates),
  };
}

export function normalizeArchiveReason(value: unknown): string {
  return boundedText(value, crmLimits.archiveReason, true) ?? '';
}

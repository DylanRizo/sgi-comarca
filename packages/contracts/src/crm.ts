/**
 * ADR-027 CRM contracts. The same types serve the web client and any other
 * caller of the CRM application services (for example the MCP server of
 * ADR-026), so a projection never widens with the caller.
 */

export const crmCustomerKinds = ['PERSON', 'BUSINESS'] as const;
export type CrmCustomerKind = (typeof crmCustomerKinds)[number];

export const crmContactKinds = [
  'PHONE',
  'WHATSAPP',
  'EMAIL',
  'FACEBOOK',
  'INSTAGRAM',
  'TIKTOK',
  'OTHER',
] as const;
export type CrmContactKind = (typeof crmContactKinds)[number];

/**
 * Derived, never stored (owner decision of 2026-12-17): `CUSTOMER` once the
 * record has at least one active link to a sale that is not cancelled,
 * otherwise `PROSPECT`. Sale links arrive in CRM-3; until then every record is
 * a prospect by that same rule.
 */
export const crmRelationships = ['CUSTOMER', 'PROSPECT'] as const;
export type CrmRelationship = (typeof crmRelationships)[number];

/** How a command reached the CRM; recorded with its audit event. */
export const crmCommandChannels = ['WEB', 'MCP'] as const;
export type CrmCommandChannel = (typeof crmCommandChannels)[number];

export interface CrmActor {
  userId: string;
  via: CrmCommandChannel;
}

export const crmLimits = {
  displayName: 160,
  locality: 120,
  notes: 4000,
  contactValue: 320,
  contactLabel: 60,
  contactPoints: 20,
  archiveReason: 300,
  search: 120,
} as const;

export interface CrmContactPointInput {
  /** Present to keep an existing point; omitted to add a new one. */
  id?: string;
  kind: CrmContactKind;
  value: string;
  label?: string | null;
  isPrimary?: boolean;
}

export interface CreateCrmCustomerRequest {
  kind: CrmCustomerKind;
  displayName: string;
  sourceChannelId?: string | null;
  ownerUserId?: string | null;
  locality?: string | null;
  notes?: string | null;
  contactPoints?: CrmContactPointInput[];
  /** Confirms the caller reviewed the possible duplicates it was shown. */
  acknowledgeDuplicates?: boolean;
}

/**
 * Omitted fields keep their value and `null` clears an optional one. When
 * `contactPoints` is present it is the complete active set: points left out
 * are removed (never deleted) and a changed value is a new point.
 */
export interface UpdateCrmCustomerRequest {
  expectedVersion: number;
  kind?: CrmCustomerKind;
  displayName?: string;
  sourceChannelId?: string | null;
  ownerUserId?: string | null;
  locality?: string | null;
  notes?: string | null;
  contactPoints?: CrmContactPointInput[];
  acknowledgeDuplicates?: boolean;
}

export interface ArchiveCrmCustomerRequest {
  expectedVersion: number;
  reason: string;
}

export interface RestoreCrmCustomerRequest {
  expectedVersion: number;
}

export interface CrmCustomerListQuery {
  q?: string;
  relationship?: CrmRelationship;
  channelId?: string;
  ownerUserId?: string;
  locality?: string;
  includeArchived?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CrmPersonRef {
  id: string;
  displayName: string;
}

export interface CrmChannelView {
  id: string;
  code: string;
  name: string;
}

export interface CrmContactPointView {
  id: string;
  kind: CrmContactKind;
  value: string;
  label: string | null;
  isPrimary: boolean;
  createdAt: string;
}

export interface CrmCustomerSummary {
  id: string;
  customerNumber: string;
  kind: CrmCustomerKind;
  displayName: string;
  relationship: CrmRelationship;
  sourceChannel: CrmChannelView | null;
  owner: CrmPersonRef | null;
  locality: string | null;
  primaryContact: { kind: CrmContactKind; value: string } | null;
  archived: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CrmCustomerDetail extends CrmCustomerSummary {
  notes: string | null;
  contactPoints: readonly CrmContactPointView[];
  createdBy: CrmPersonRef;
  archivedAt: string | null;
  archivedBy: CrmPersonRef | null;
  archiveReason: string | null;
}

/** Shown when a contact value already belongs to another record. */
export interface CrmDuplicateCandidate {
  id: string;
  customerNumber: string;
  displayName: string;
  archived: boolean;
  matchedKinds: readonly CrmContactKind[];
}

export type CrmPublicErrorCode =
  | 'CRM_REQUEST_INVALID'
  | 'CRM_PERMISSION_DENIED'
  | 'CRM_CUSTOMER_NOT_FOUND'
  | 'CRM_CUSTOMER_ARCHIVED'
  | 'CRM_CUSTOMER_NOT_ARCHIVED'
  | 'CRM_STALE_UPDATE'
  | 'CRM_POSSIBLE_DUPLICATE'
  | 'CRM_REFERENCE_INVALID'
  | 'CRM_CONTACT_POINT_IMMUTABLE'
  | 'CRM_IDEMPOTENCY_KEY_REQUIRED'
  | 'CRM_IDEMPOTENCY_KEY_INVALID'
  | 'CRM_IDEMPOTENCY_KEY_REUSED'
  | 'CRM_CONCURRENCY_CONFLICT';

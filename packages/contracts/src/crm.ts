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
  opportunityTitle: 160,
  lostReason: 300,
  interactionSummary: 2000,
  followUpTitle: 160,
  outcomeNote: 1000,
  boardCardsPerColumn: 100,
  closedWindowDays: 30,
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

// ---------------------------------------------------------------------------
// CRM-2: pipeline, interactions and follow-ups.
// ---------------------------------------------------------------------------

/** An opportunity's status always equals the outcome of its current stage. */
export const crmPipelineOutcomes = ['OPEN', 'WON', 'LOST'] as const;
export type CrmPipelineOutcome = (typeof crmPipelineOutcomes)[number];

export const crmInteractionKinds = [
  'CALL',
  'WHATSAPP',
  'MARKETPLACE',
  'FACEBOOK',
  'INSTAGRAM',
  'TIKTOK',
  'EMAIL',
  'IN_PERSON',
  'NOTE',
] as const;
export type CrmInteractionKind = (typeof crmInteractionKinds)[number];

/** A note is always internal; every other kind is inbound or outbound. */
export const crmInteractionDirections = [
  'INBOUND',
  'OUTBOUND',
  'INTERNAL',
] as const;
export type CrmInteractionDirection = (typeof crmInteractionDirections)[number];

export type CrmRecordChannel = CrmCommandChannel | 'INTEGRATION';

export const crmFollowUpStatuses = ['PENDING', 'DONE', 'CANCELLED'] as const;
export type CrmFollowUpStatus = (typeof crmFollowUpStatuses)[number];

export interface CrmCustomerRef {
  id: string;
  customerNumber: string;
  displayName: string;
}

export interface CrmOpportunityRef {
  id: string;
  opportunityNumber: string;
  title: string;
}

export interface CrmPipelineStageView {
  id: string;
  code: string;
  name: string;
  position: number;
  outcome: CrmPipelineOutcome;
}

/**
 * Money is hidden (`null`) unless the reader holds `finances.read`; the
 * board says which through `amountsVisible`.
 */
export interface CrmOpportunityCard {
  id: string;
  opportunityNumber: string;
  title: string;
  status: CrmPipelineOutcome;
  stageId: string;
  customer: CrmCustomerRef;
  owner: CrmPersonRef | null;
  estimatedAmount: string | null;
  expectedCloseDate: string | null;
  stageEnteredAt: string;
  closedAt: string | null;
  overdueFollowUps: number;
  version: number;
}

export interface CrmPipelineColumn {
  stage: CrmPipelineStageView;
  totalItems: number;
  estimatedTotal: string | null;
  cards: readonly CrmOpportunityCard[];
  /** More cards exist than the column returns. */
  truncated: boolean;
}

/** Open stages list every open card; won and lost list recent closures. */
export interface CrmPipelineBoard {
  columns: readonly CrmPipelineColumn[];
  amountsVisible: boolean;
  closedWindowDays: number;
}

export interface CrmPipelineBoardQuery {
  ownerUserId?: string;
  customerId?: string;
  q?: string;
}

export interface CrmStageChangeView {
  id: string;
  fromStage: { id: string; name: string } | null;
  toStage: { id: string; name: string };
  actor: CrmPersonRef;
  occurredAt: string;
}

export interface CrmOpportunityDetail extends CrmOpportunityCard {
  stage: CrmPipelineStageView;
  lostReason: string | null;
  closedBy: CrmPersonRef | null;
  createdBy: CrmPersonRef;
  createdAt: string;
  amountsVisible: boolean;
  history: readonly CrmStageChangeView[];
}

export interface CrmOpportunityListQuery {
  customerId?: string;
  status?: CrmPipelineOutcome;
  page?: number;
  pageSize?: number;
}

export interface CreateCrmOpportunityRequest {
  customerId: string;
  title: string;
  /** An open stage; omitted means the first open stage. */
  stageId?: string | null;
  ownerUserId?: string | null;
  /** Requires `finances.read`. */
  estimatedAmount?: string | null;
  /** `YYYY-MM-DD`, a Managua business date. */
  expectedCloseDate?: string | null;
}

export interface UpdateCrmOpportunityRequest {
  expectedVersion: number;
  title?: string;
  ownerUserId?: string | null;
  estimatedAmount?: string | null;
  expectedCloseDate?: string | null;
}

export interface MoveCrmOpportunityRequest {
  expectedVersion: number;
  /** An open stage; closing uses win or lose. */
  stageId: string;
}

export interface WinCrmOpportunityRequest {
  expectedVersion: number;
}

export interface LoseCrmOpportunityRequest {
  expectedVersion: number;
  reason: string;
}

export interface CrmInteractionView {
  id: string;
  customerId: string;
  opportunity: CrmOpportunityRef | null;
  kind: CrmInteractionKind;
  direction: CrmInteractionDirection;
  occurredAt: string;
  summary: string;
  actor: CrmPersonRef;
  recordedVia: CrmRecordChannel;
  correctsInteractionId: string | null;
  createdAt: string;
}

export interface CreateCrmInteractionRequest {
  kind: CrmInteractionKind;
  direction: CrmInteractionDirection;
  /** Defaults to now; never more than five minutes in the future. */
  occurredAt?: string | null;
  summary: string;
  opportunityId?: string | null;
  correctsInteractionId?: string | null;
}

export interface CrmInteractionListQuery {
  opportunityId?: string;
  page?: number;
  pageSize?: number;
}

export interface CrmFollowUpView {
  id: string;
  customer: CrmCustomerRef;
  opportunity: CrmOpportunityRef | null;
  assignee: CrmPersonRef;
  title: string;
  dueAt: string;
  status: CrmFollowUpStatus;
  overdue: boolean;
  outcomeNote: string | null;
  completedAt: string | null;
  completedBy: CrmPersonRef | null;
  createdBy: CrmPersonRef;
  createdAt: string;
  version: number;
}

export interface CrmFollowUpListQuery {
  assigneeUserId?: string;
  customerId?: string;
  opportunityId?: string;
  status?: CrmFollowUpStatus;
  page?: number;
  pageSize?: number;
}

export interface CreateCrmFollowUpRequest {
  customerId: string;
  opportunityId?: string | null;
  /** Defaults to the actor. */
  assigneeUserId?: string | null;
  title: string;
  dueAt: string;
}

export interface UpdateCrmFollowUpRequest {
  expectedVersion: number;
  title?: string;
  dueAt?: string;
  assigneeUserId?: string;
}

export interface CloseCrmFollowUpRequest {
  expectedVersion: number;
  outcomeNote?: string | null;
}

/** The reader's own pending follow-ups by Managua calendar day. */
export interface CrmFollowUpSummary {
  overdue: number;
  dueToday: number;
  upcoming: number;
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
  | 'CRM_CONCURRENCY_CONFLICT'
  | 'CRM_CUSTOMER_HAS_OPEN_WORK'
  | 'CRM_OPPORTUNITY_NOT_FOUND'
  | 'CRM_OPPORTUNITY_CLOSED'
  | 'CRM_STAGE_INVALID'
  | 'CRM_FOLLOW_UP_NOT_FOUND'
  | 'CRM_FOLLOW_UP_CLOSED'
  | 'CRM_INTERACTION_NOT_FOUND'
  | 'CRM_MONEY_PERMISSION_DENIED';

import type { PaginatedData } from './inventory-read.js';
import type { SalePaymentStatus, SaleStatus } from './sales.js';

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
 * otherwise `PROSPECT`.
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
  saleLinkNote: 300,
  revokeReason: 300,
  variantNote: 160,
  productSearchResults: 20,
  waitlistProducts: 100,
  segmentName: 80,
  segmentDescription: 300,
  segmentChannels: 20,
  segmentDays: 730,
  segmentPurchases: 1000,
  exportRows: 5000,
  analyticsDays: 366,
  analyticsTopProducts: 10,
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
  /** ADR-027 CRM-4: only the members of this saved segment. */
  segmentId?: string;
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

// ---------------------------------------------------------------------------
// CRM-3: sale links, purchases, product interests and waitlist.
// ---------------------------------------------------------------------------

/** How a sale got its link: chosen while creating it, or linked afterwards. */
export const crmSaleLinkSources = ['SALE_CREATION', 'MANUAL'] as const;
export type CrmSaleLinkSource = (typeof crmSaleLinkSources)[number];

/**
 * Sale links are off until an operator activates them once. Only operational
 * sales created from `saleLinkFrom` on can ever be linked (owner decision of
 * 2026-12-17): imported and earlier sales never are, and nothing is matched
 * automatically.
 */
export interface CrmSaleLinkSettings {
  active: boolean;
  saleLinkFrom: string | null;
}

export interface CrmSaleLinkView {
  id: string;
  saleId: string;
  customer: CrmCustomerRef;
  opportunity: CrmOpportunityRef | null;
  linkedVia: CrmSaleLinkSource;
  note: string | null;
  linkedBy: CrmPersonRef;
  linkedAt: string;
  revokedAt: string | null;
  revokedBy: CrmPersonRef | null;
  revokeReason: string | null;
}

/** The CRM side of one sale, for its detail page. */
export interface CrmSaleLinkState {
  saleId: string;
  /** Whether a manual link is possible now (activated, new, not cancelled). */
  linkable: boolean;
  active: CrmSaleLinkView | null;
  revoked: readonly CrmSaleLinkView[];
}

export interface LinkCrmSaleRequest {
  customerId: string;
  opportunityId?: string | null;
  /** Why the sale is linked after the fact; required. */
  note: string;
}

export interface RevokeCrmSaleLinkRequest {
  reason: string;
}

/** A purchase in the customer record. `total` needs `finances.read`. */
export interface CrmLinkedSaleView {
  linkId: string;
  saleId: string;
  saleNumber: string;
  businessDate: string;
  status: SaleStatus;
  paymentStatus: SalePaymentStatus;
  total: string | null;
  opportunity: CrmOpportunityRef | null;
  linkedVia: CrmSaleLinkSource;
  linkedAt: string;
}

/** Counts and amounts cover non-cancelled linked sales only. */
export interface CrmPurchaseSummary {
  purchaseCount: number;
  cancelledCount: number;
  totalAmount: string | null;
  firstPurchaseDate: string | null;
  lastPurchaseDate: string | null;
}

export interface CrmCustomerPurchases {
  summary: CrmPurchaseSummary;
  amountsVisible: boolean;
  sales: PaginatedData<CrmLinkedSaleView>;
}

export const crmInterestKinds = ['INTEREST', 'WAITLIST'] as const;
export type CrmInterestKind = (typeof crmInterestKinds)[number];

/** Notified is still open; fulfilled and cancelled are final. */
export const crmInterestStatuses = [
  'ACTIVE',
  'NOTIFIED',
  'FULFILLED',
  'CANCELLED',
] as const;
export type CrmInterestStatus = (typeof crmInterestStatuses)[number];

export interface CrmProductRef {
  id: string;
  code: string;
  name: string;
}

/**
 * `waitlistPosition` is the FIFO place among the product's open waitlist
 * entries (null otherwise). `availableQuantity` is the product's stock across
 * active warehouses, informative only (nothing is reserved), and needs
 * `inventory.read`.
 */
export interface CrmProductInterestView {
  id: string;
  customer: CrmCustomerRef;
  product: CrmProductRef;
  opportunity: CrmOpportunityRef | null;
  kind: CrmInterestKind;
  status: CrmInterestStatus;
  quantity: string | null;
  variantNote: string | null;
  waitlistPosition: number | null;
  availableQuantity: string | null;
  notifiedAt: string | null;
  notifiedBy: CrmPersonRef | null;
  closedAt: string | null;
  closedBy: CrmPersonRef | null;
  createdBy: CrmPersonRef;
  createdAt: string;
  version: number;
}

export interface CrmInterestListQuery {
  customerId?: string;
  productId?: string;
  kind?: CrmInterestKind;
  status?: CrmInterestStatus;
  /** Only ACTIVE and NOTIFIED entries. */
  open?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CreateCrmInterestRequest {
  customerId: string;
  productId: string;
  kind: CrmInterestKind;
  /** Positive, up to four decimals. */
  quantity?: string | null;
  /** Size, color or model the customer asked for. */
  variantNote?: string | null;
  opportunityId?: string | null;
}

export interface TransitionCrmInterestRequest {
  expectedVersion: number;
}

/** One product with open waitlist entries, in FIFO order. */
export interface CrmWaitlistGroup {
  product: CrmProductRef;
  availableQuantity: string | null;
  waiting: number;
  notified: number;
  entries: readonly CrmProductInterestView[];
}

export interface CrmWaitlistBoard {
  groups: readonly CrmWaitlistGroup[];
  inventoryVisible: boolean;
  /** More products have open entries than the board returns. */
  truncated: boolean;
}

export interface CrmWaitlistQuery {
  productId?: string;
  q?: string;
}

// ---------------------------------------------------------------------------
// CRM-4: saved segments, export and commercial analytics.
// ---------------------------------------------------------------------------

/** `ownerUserId` value for records nobody is responsible for. */
export const crmUnassignedOwner = 'UNASSIGNED';

/**
 * The closed list of segment filters (version 1). Every filter narrows the
 * set ("and"); archived records never belong to a segment. Days count back
 * from now; purchases are active links to sales that are not cancelled.
 */
export interface CrmSegmentFilters {
  relationship?: CrmRelationship;
  channelIds?: readonly string[];
  /** A user id, or `UNASSIGNED`. */
  ownerUserId?: string;
  locality?: string;
  hasOpenOpportunity?: boolean;
  /** Only with `hasOpenOpportunity: true`: an open opportunity in this stage. */
  stageId?: string;
  minPurchases?: number;
  purchasedWithinDays?: number;
  /** Customers whose last purchase is older than this many days. */
  noPurchaseForDays?: number;
  /** An open interest or waitlist place for this product. */
  interestProductId?: string;
  /** Only with `interestProductId`: waitlist places only. */
  waitlistOnly?: boolean;
  noInteractionForDays?: number;
  createdWithinDays?: number;
}

/** Saving these needs `sales.read`: they reveal when sales happened. */
export const crmSegmentPurchaseFilters = [
  'minPurchases',
  'purchasedWithinDays',
  'noPurchaseForDays',
] as const;

/** Names for the ids a segment's filters mention, so it reads in words. */
export interface CrmSegmentReferences {
  channels: readonly CrmChannelView[];
  owner: CrmPersonRef | null;
  stage: { id: string; name: string } | null;
  product: CrmProductRef | null;
}

export interface CrmSegmentView {
  id: string;
  name: string;
  description: string | null;
  filters: CrmSegmentFilters;
  references: CrmSegmentReferences;
  memberCount: number;
  archived: boolean;
  version: number;
  createdBy: CrmPersonRef;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archivedBy: CrmPersonRef | null;
}

export interface CrmSegmentListQuery {
  includeArchived?: boolean;
}

export interface CreateCrmSegmentRequest {
  name: string;
  description?: string | null;
  filters: CrmSegmentFilters;
}

/** Omitted fields keep their value; `filters`, when sent, replaces them all. */
export interface UpdateCrmSegmentRequest {
  expectedVersion: number;
  name?: string;
  description?: string | null;
  filters?: CrmSegmentFilters;
}

export interface ArchiveCrmSegmentRequest {
  expectedVersion: number;
}

export interface CrmAnalyticsQuery {
  /** `YYYY-MM-DD`, Managua business dates, both inclusive. */
  from: string;
  to: string;
  segmentId?: string;
}

export interface CrmChannelCount {
  /** Null for records with no source channel. */
  channel: CrmChannelView | null;
  records: number;
  customers: number;
  /** `customers / records`, `0`–`1`, four decimals; null without records. */
  conversion: string | null;
}

export interface CrmStageCount {
  stage: CrmPipelineStageView;
  open: number;
  /** Null unless the reader holds `finances.read`. */
  estimatedTotal: string | null;
}

/**
 * How much of the period's sales the CRM can see: completed operational sales
 * created since activation, and how many carry an active link. Always for all
 * sales, also when the rest is scoped to a segment.
 */
export interface CrmLinkCoverage {
  linkedSales: number;
  unlinkedSales: number;
  totalSales: number;
  /** `0`–`1`, four decimals; null when the period has no sales. */
  ratio: string | null;
}

export interface CrmChannelRevenue {
  channel: CrmChannelView | null;
  customers: number;
  /** Null unless the reader holds `finances.read`. */
  revenue: string | null;
}

/** Figures from linked, completed sales; visible only with `sales.read`. */
export interface CrmSalesAnalytics {
  coverage: CrmLinkCoverage;
  linkedSales: number;
  purchasingCustomers: number;
  /** Customers whose first linked purchase falls in the period. */
  newCustomers: number;
  /** Customers with at least two linked purchases in the period. */
  repeatCustomers: number;
  amountsVisible: boolean;
  linkedRevenue: string | null;
  averageRevenuePerCustomer: string | null;
  byChannel: readonly CrmChannelRevenue[];
}

export interface CrmDemandProduct {
  product: CrmProductRef;
  interests: number;
  waitlist: number;
}

/**
 * `salesState` says why `sales` is null: the reader lacks `sales.read`
 * (`HIDDEN`) or sale links were never activated (`NOT_ACTIVE`).
 */
export interface CrmAnalytics {
  from: string;
  to: string;
  segment: { id: string; name: string } | null;
  portfolio: {
    activeRecords: number;
    customers: number;
    prospects: number;
    newRecords: number;
    byChannel: readonly CrmChannelCount[];
  };
  pipeline: {
    created: number;
    won: number;
    lost: number;
    /** `won / (won + lost)` closed in the period; null when none closed. */
    winRate: string | null;
    /** Average days from creation to win, one decimal; null without wins. */
    averageDaysToWin: string | null;
    openByStage: readonly CrmStageCount[];
    amountsVisible: boolean;
  };
  activity: {
    interactions: number;
    byKind: readonly { kind: CrmInteractionKind; count: number }[];
    followUpsCompleted: number;
    followUpsOnTime: number;
    /** Completed by their due time, over completed; null when none. */
    onTimeRatio: string | null;
    followUpsOverdueNow: number;
  };
  salesState: 'HIDDEN' | 'NOT_ACTIVE' | 'VISIBLE';
  sales: CrmSalesAnalytics | null;
  demand: {
    openInterests: number;
    openWaitlist: number;
    topProducts: readonly CrmDemandProduct[];
  };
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
  | 'CRM_MONEY_PERMISSION_DENIED'
  | 'CRM_SALE_LINKS_NOT_ACTIVE'
  | 'CRM_SALE_NOT_FOUND'
  | 'CRM_SALE_NOT_LINKABLE'
  | 'CRM_SALE_ALREADY_LINKED'
  | 'CRM_SALE_LINK_NOT_FOUND'
  | 'CRM_PRODUCT_NOT_FOUND'
  | 'CRM_INTEREST_NOT_FOUND'
  | 'CRM_INTEREST_CLOSED'
  | 'CRM_INTEREST_DUPLICATE'
  | 'CRM_SEGMENT_NOT_FOUND'
  | 'CRM_SEGMENT_ARCHIVED'
  | 'CRM_SEGMENT_NAME_TAKEN'
  | 'CRM_SEGMENT_FILTER_FORBIDDEN'
  | 'CRM_EXPORT_TOO_LARGE'
  | 'CRM_RANGE_INVALID'
  | 'CRM_RANGE_TOO_WIDE';

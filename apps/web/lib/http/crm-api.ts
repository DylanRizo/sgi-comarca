import type {
  ArchiveCrmCustomerRequest,
  ArchiveCrmSegmentRequest,
  CreateCrmSegmentRequest,
  CrmAnalytics,
  CrmAnalyticsQuery,
  CrmSegmentListQuery,
  CrmSegmentView,
  UpdateCrmSegmentRequest,
  CreateCrmInterestRequest,
  CrmCustomerPurchases,
  CrmInterestListQuery,
  CrmProductInterestView,
  CrmProductRef,
  CrmSaleLinkSettings,
  CrmSaleLinkState,
  CrmWaitlistBoard,
  CrmWaitlistQuery,
  LinkCrmSaleRequest,
  RevokeCrmSaleLinkRequest,
  TransitionCrmInterestRequest,
  CloseCrmFollowUpRequest,
  CreateCrmCustomerRequest,
  CreateCrmFollowUpRequest,
  CreateCrmInteractionRequest,
  CreateCrmOpportunityRequest,
  CrmFollowUpListQuery,
  CrmFollowUpSummary,
  CrmFollowUpView,
  CrmInteractionListQuery,
  CrmInteractionView,
  CrmOpportunityCard,
  CrmOpportunityDetail,
  CrmOpportunityListQuery,
  CrmPipelineBoard,
  CrmPipelineBoardQuery,
  CrmPipelineStageView,
  LoseCrmOpportunityRequest,
  MoveCrmOpportunityRequest,
  UpdateCrmFollowUpRequest,
  UpdateCrmOpportunityRequest,
  WinCrmOpportunityRequest,
  CrmChannelView,
  CrmCustomerDetail,
  CrmCustomerListQuery,
  CrmCustomerSummary,
  CrmPersonRef,
  PaginatedData,
  RestoreCrmCustomerRequest,
  UpdateCrmCustomerRequest,
} from '@sgi/contracts';

import { publicApiUrl } from '@/lib/environment';

import { apiRequest } from './api-client';
import { inventoryQueryString } from '../inventory/query';

const base = '/api/v1/crm';

function signalOption(signal?: AbortSignal) {
  return signal ? { signal } : {};
}

/** ADR-027 CRM-1: customer directory. Mutations need CSRF and a key. */
export const crmApi = {
  assignableUsers: (signal?: AbortSignal) =>
    apiRequest<readonly CrmPersonRef[]>(
      `${base}/assignable-users`,
      signalOption(signal),
    ),
  channels: (signal?: AbortSignal) =>
    apiRequest<readonly CrmChannelView[]>(
      `${base}/channels`,
      signalOption(signal),
    ),
  customer: (id: string, signal?: AbortSignal) =>
    apiRequest<CrmCustomerDetail>(
      `${base}/customers/${encodeURIComponent(id)}`,
      signalOption(signal),
    ),
  customers: (query: CrmCustomerListQuery, signal?: AbortSignal) =>
    apiRequest<PaginatedData<CrmCustomerSummary>>(
      `${base}/customers${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  create: (
    input: CreateCrmCustomerRequest,
    csrfToken: string,
    idempotencyKey: string,
  ) =>
    apiRequest<CrmCustomerDetail>(`${base}/customers`, {
      body: input,
      csrfToken,
      idempotencyKey,
      method: 'POST',
    }),
  update: (
    id: string,
    input: UpdateCrmCustomerRequest,
    csrfToken: string,
    idempotencyKey: string,
  ) =>
    apiRequest<CrmCustomerDetail>(
      `${base}/customers/${encodeURIComponent(id)}`,
      { body: input, csrfToken, idempotencyKey, method: 'PATCH' },
    ),
  archive: (
    id: string,
    input: ArchiveCrmCustomerRequest,
    csrfToken: string,
    idempotencyKey: string,
  ) =>
    apiRequest<CrmCustomerDetail>(
      `${base}/customers/${encodeURIComponent(id)}/archive`,
      { body: input, csrfToken, idempotencyKey, method: 'POST' },
    ),
  restore: (
    id: string,
    input: RestoreCrmCustomerRequest,
    csrfToken: string,
    idempotencyKey: string,
  ) =>
    apiRequest<CrmCustomerDetail>(
      `${base}/customers/${encodeURIComponent(id)}/restore`,
      { body: input, csrfToken, idempotencyKey, method: 'POST' },
    ),
};

function post<T>(
  path: string,
  body: unknown,
  csrfToken: string,
  idempotencyKey: string,
  method: 'PATCH' | 'POST' = 'POST',
) {
  return apiRequest<T>(`${base}${path}`, {
    body,
    csrfToken,
    idempotencyKey,
    method,
  });
}

const segment = encodeURIComponent;

/** ADR-027 CRM-2: pipeline, interactions and follow-ups. */
export const crmPipelineApi = {
  stages: (signal?: AbortSignal) =>
    apiRequest<readonly CrmPipelineStageView[]>(
      `${base}/pipeline/stages`,
      signalOption(signal),
    ),
  board: (query: CrmPipelineBoardQuery, signal?: AbortSignal) =>
    apiRequest<CrmPipelineBoard>(
      `${base}/pipeline/board${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  opportunities: (query: CrmOpportunityListQuery, signal?: AbortSignal) =>
    apiRequest<PaginatedData<CrmOpportunityCard>>(
      `${base}/opportunities${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  createOpportunity: (
    input: CreateCrmOpportunityRequest,
    csrfToken: string,
    key: string,
  ) => post<CrmOpportunityDetail>('/opportunities', input, csrfToken, key),
  updateOpportunity: (
    id: string,
    input: UpdateCrmOpportunityRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmOpportunityDetail>(
      `/opportunities/${segment(id)}`,
      input,
      csrfToken,
      key,
      'PATCH',
    ),
  move: (
    id: string,
    input: MoveCrmOpportunityRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmOpportunityDetail>(
      `/opportunities/${segment(id)}/move`,
      input,
      csrfToken,
      key,
    ),
  win: (
    id: string,
    input: WinCrmOpportunityRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmOpportunityDetail>(
      `/opportunities/${segment(id)}/win`,
      input,
      csrfToken,
      key,
    ),
  lose: (
    id: string,
    input: LoseCrmOpportunityRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmOpportunityDetail>(
      `/opportunities/${segment(id)}/lose`,
      input,
      csrfToken,
      key,
    ),
  interactions: (
    customerId: string,
    query: CrmInteractionListQuery,
    signal?: AbortSignal,
  ) =>
    apiRequest<PaginatedData<CrmInteractionView>>(
      `${base}/customers/${segment(customerId)}/interactions${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  recordInteraction: (
    customerId: string,
    input: CreateCrmInteractionRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmInteractionView>(
      `/customers/${segment(customerId)}/interactions`,
      input,
      csrfToken,
      key,
    ),
  followUps: (query: CrmFollowUpListQuery, signal?: AbortSignal) =>
    apiRequest<PaginatedData<CrmFollowUpView>>(
      `${base}/follow-ups${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  followUpSummary: (signal?: AbortSignal) =>
    apiRequest<CrmFollowUpSummary>(
      `${base}/follow-ups/summary`,
      signalOption(signal),
    ),
  createFollowUp: (
    input: CreateCrmFollowUpRequest,
    csrfToken: string,
    key: string,
  ) => post<CrmFollowUpView>('/follow-ups', input, csrfToken, key),
  updateFollowUp: (
    id: string,
    input: UpdateCrmFollowUpRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmFollowUpView>(
      `/follow-ups/${segment(id)}`,
      input,
      csrfToken,
      key,
      'PATCH',
    ),
  completeFollowUp: (
    id: string,
    input: CloseCrmFollowUpRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmFollowUpView>(
      `/follow-ups/${segment(id)}/complete`,
      input,
      csrfToken,
      key,
    ),
  cancelFollowUp: (
    id: string,
    input: CloseCrmFollowUpRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmFollowUpView>(
      `/follow-ups/${segment(id)}/cancel`,
      input,
      csrfToken,
      key,
    ),
};

/** ADR-027 CRM-3: sale links, purchases, interests and waitlist. */
export const crmSalesApi = {
  settings: (signal?: AbortSignal) =>
    apiRequest<CrmSaleLinkSettings>(
      `${base}/sale-links/settings`,
      signalOption(signal),
    ),
  saleLink: (saleId: string, signal?: AbortSignal) =>
    apiRequest<CrmSaleLinkState>(
      `${base}/sales/${segment(saleId)}/link`,
      signalOption(signal),
    ),
  linkSale: (
    saleId: string,
    input: LinkCrmSaleRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmSaleLinkState>(
      `/sales/${segment(saleId)}/link`,
      input,
      csrfToken,
      key,
    ),
  revokeSaleLink: (
    saleId: string,
    input: RevokeCrmSaleLinkRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmSaleLinkState>(
      `/sales/${segment(saleId)}/link/revoke`,
      input,
      csrfToken,
      key,
    ),
  purchases: (
    customerId: string,
    query: { page?: number; pageSize?: number },
    signal?: AbortSignal,
  ) =>
    apiRequest<CrmCustomerPurchases>(
      `${base}/customers/${segment(customerId)}/sales${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  interests: (query: CrmInterestListQuery, signal?: AbortSignal) =>
    apiRequest<PaginatedData<CrmProductInterestView>>(
      `${base}/interests${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  createInterest: (
    input: CreateCrmInterestRequest,
    csrfToken: string,
    key: string,
  ) => post<CrmProductInterestView>('/interests', input, csrfToken, key),
  transitionInterest: (
    id: string,
    transition: 'cancel' | 'fulfill' | 'notify',
    input: TransitionCrmInterestRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmProductInterestView>(
      `/interests/${segment(id)}/${transition}`,
      input,
      csrfToken,
      key,
    ),
  waitlist: (query: CrmWaitlistQuery, signal?: AbortSignal) =>
    apiRequest<CrmWaitlistBoard>(
      `${base}/waitlist${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  products: (q: string, signal?: AbortSignal) =>
    apiRequest<readonly CrmProductRef[]>(
      `${base}/products${inventoryQueryString({ q })}`,
      signalOption(signal),
    ),
};

/** ADR-027 CRM-4: saved segments, their export and commercial analytics. */
export const crmInsightsApi = {
  segments: (query: CrmSegmentListQuery = {}, signal?: AbortSignal) =>
    apiRequest<readonly CrmSegmentView[]>(
      `${base}/segments${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
  createSegment: (
    input: CreateCrmSegmentRequest,
    csrfToken: string,
    key: string,
  ) => post<CrmSegmentView>('/segments', input, csrfToken, key),
  updateSegment: (
    id: string,
    input: UpdateCrmSegmentRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmSegmentView>(
      `/segments/${segment(id)}`,
      input,
      csrfToken,
      key,
      'PATCH',
    ),
  archiveSegment: (
    id: string,
    input: ArchiveCrmSegmentRequest,
    csrfToken: string,
    key: string,
  ) =>
    post<CrmSegmentView>(
      `/segments/${segment(id)}/archive`,
      input,
      csrfToken,
      key,
    ),
  /** A plain link: the browser downloads it with the session cookie. */
  exportHref: (id: string) =>
    `${publicApiUrl()}${base}/segments/${segment(id)}/export`,
  analytics: (query: CrmAnalyticsQuery, signal?: AbortSignal) =>
    apiRequest<CrmAnalytics>(
      `${base}/analytics${inventoryQueryString(query)}`,
      signalOption(signal),
    ),
};

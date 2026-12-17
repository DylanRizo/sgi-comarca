import type {
  ArchiveCrmCustomerRequest,
  CreateCrmCustomerRequest,
  CrmChannelView,
  CrmCustomerDetail,
  CrmCustomerListQuery,
  CrmCustomerSummary,
  CrmPersonRef,
  PaginatedData,
  RestoreCrmCustomerRequest,
  UpdateCrmCustomerRequest,
} from '@sgi/contracts';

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

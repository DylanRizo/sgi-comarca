import {
  chatGptResourcePath as path,
  type ChatGptStatus,
} from '@sgi/contracts';
import { catalogLab } from '@/lib/environment';
import { apiRequest } from './api-client';

export const chatGptApi = {
  status: () => apiRequest<ChatGptStatus>(path + '/status'),
  decide: (
    query: Record<string, string>,
    approved: boolean,
    csrfToken: string,
    availableCatalog: boolean,
  ) =>
    apiRequest<{ redirectUrl: string }>(path + '/authorize', {
      method: 'POST',
      body: {
        ...query,
        approved,
        ...(availableCatalog ? { availableCatalog: true } : {}),
      },
      csrfToken,
    }),
  revoke: (id: string, csrfToken: string) =>
    apiRequest<void>(path + '/' + encodeURIComponent(id) + '/revoke', {
      // Keep a definite body length through the temporary lab tunnel.
      body: catalogLab ? {} : undefined,
      method: 'POST',
      csrfToken,
    }),
};

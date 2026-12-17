import {
  chatGptResourcePath as path,
  type ChatGptStatus,
} from '@sgi/contracts';
import { apiRequest } from './api-client';

export const chatGptApi = {
  status: () => apiRequest<ChatGptStatus>(path + '/status'),
  decide: (
    query: Record<string, string>,
    approved: boolean,
    csrfToken: string,
  ) =>
    apiRequest<{ redirectUrl: string }>(path + '/authorize', {
      method: 'POST',
      body: { ...query, approved },
      csrfToken,
    }),
  revoke: (id: string, csrfToken: string) =>
    apiRequest<void>(path + '/' + encodeURIComponent(id) + '/revoke', {
      method: 'POST',
      csrfToken,
    }),
};

import type {
  ActivateAccountRequest,
  AuthenticationData,
  ChangePasswordRequest,
  CsrfData,
  CurrentSessionData,
  LoginRequest,
} from '@sgi/contracts';

import { catalogLab } from '@/lib/environment';
import { apiRequest } from './api-client';

export const authApi = {
  activate: (input: ActivateAccountRequest) =>
    apiRequest<AuthenticationData>('/api/v1/auth/activate', {
      body: input,
      method: 'POST',
    }),
  changePassword: (input: ChangePasswordRequest, csrfToken: string) =>
    apiRequest<void>('/api/v1/auth/change-password', {
      body: input,
      csrfToken,
      method: 'POST',
    }),
  csrf: () => apiRequest<CsrfData>('/api/v1/auth/csrf'),
  login: (input: LoginRequest) =>
    apiRequest<AuthenticationData>('/api/v1/auth/login', {
      body: input,
      method: 'POST',
    }),
  logout: (csrfToken: string) =>
    apiRequest<void>('/api/v1/auth/logout', {
      // Keep a definite body length through the temporary lab tunnel.
      body: catalogLab ? {} : undefined,
      csrfToken,
      method: 'POST',
    }),
  session: (signal?: AbortSignal) =>
    apiRequest<CurrentSessionData>(
      '/api/v1/auth/session',
      signal ? { signal } : {},
    ),
};

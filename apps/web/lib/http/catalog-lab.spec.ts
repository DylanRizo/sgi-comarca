import { afterEach, expect, it, vi } from 'vitest';

import { authApi } from './auth-api';
import { chatGptApi } from './chatgpt-api';

const environment = vi.hoisted(() => ({
  catalogLab: false,
  publicApiUrl: () => 'https://catalog.example',
}));
vi.mock('@/lib/environment', () => environment);

afterEach(() => {
  vi.unstubAllGlobals();
  environment.catalogLab = false;
});

it.each([true, false])(
  'preserves CSRF and sends JSON for revoke and logout only in the lab (lab=%s)',
  async (lab) => {
    environment.catalogLab = lab;
    const send = vi.fn<typeof fetch>(
      async () => new Response(null, { status: 204 }),
    );
    vi.stubGlobal('fetch', send);

    await chatGptApi.revoke('trial', 'test-csrf');
    await authApi.logout('test-csrf');

    expect(send.mock.calls.map(([url]) => url)).toEqual([
      'https://catalog.example/api/v1/mcp/chatgpt/trial/revoke',
      'https://catalog.example/api/v1/auth/logout',
    ]);
    for (const [, options] of send.mock.calls) {
      const headers = new Headers(options?.headers);
      expect(options?.method).toBe('POST');
      expect(options?.credentials).toBe('include');
      expect(headers.get('X-CSRF-Token')).toBe('test-csrf');
      expect(headers.get('Content-Type')).toBe(lab ? 'application/json' : null);
      expect(options?.body).toBe(lab ? '{}' : undefined);
    }
  },
);

import { chatGptClientId, chatGptCallback } from '@sgi/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { appConfig } from '../../config/app.config.js';
import { chatGptEndpoints, verifyChatGptClient } from './protocol.js';

describe('ChatGPT pilot boundary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requires explicit opt-in, a single secure origin and a local non-production database', () => {
    const config = {
      ...appConfig(),
      nodeEnvironment: 'test',
      mcpChatGptEnabled: true,
      apiOrigin: 'https://api.example.test',
      webOrigins: ['https://web.example.test'],
      databaseUrl: 'postgresql://localhost/test',
    };
    const endpoints = chatGptEndpoints(config);
    expect(
      endpoints?.authorizationServer.token_endpoint_auth_methods_supported,
    ).toEqual(['none']);
    expect(endpoints?.authorizationServer.grant_types_supported).toEqual([
      'authorization_code',
    ]);
    expect(endpoints?.authorizationServer).not.toHaveProperty(
      'registration_endpoint',
    );
    for (const change of [
      { mcpChatGptEnabled: false },
      { nodeEnvironment: 'production' },
      { nodeEnvironment: 'staging' },
      { apiOrigin: 'http://localhost' },
      { webOrigins: ['http://localhost'] },
      { webOrigins: [] },
      {
        webOrigins: ['https://web.example.test', 'https://other.example.test'],
      },
      { databaseUrl: 'postgresql://example.test/test' },
      { databaseUrl: 'postgresql://localhost/test?host=other.test' },
    ])
      expect(chatGptEndpoints({ ...config, ...change })).toBeNull();
  });

  it('validates the pinned metadata document and fails closed on network and identity errors', async () => {
    const document = {
      client_id: chatGptClientId,
      redirect_uris: [chatGptCallback],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'private_key_jwt',
      token_endpoint_auth_methods_supported: ['private_key_jwt', 'none'],
    };
    const get = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', get);
    get.mockResolvedValueOnce(Response.json(document));
    expect(await verifyChatGptClient()).toBe(true);
    expect(get).toHaveBeenCalledWith(
      chatGptClientId,
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    );
    for (const change of [
      { client_id: chatGptClientId + '?other' },
      { redirect_uris: [chatGptCallback + '/'] },
      { grant_types: ['refresh_token'] },
      { response_types: ['token'] },
      { token_endpoint_auth_methods_supported: ['private_key_jwt'] },
    ]) {
      get.mockResolvedValueOnce(Response.json({ ...document, ...change }));
      expect(await verifyChatGptClient()).toBe(false);
    }
    get.mockRejectedValueOnce(new Error('network unavailable'));
    expect(await verifyChatGptClient()).toBe(false);
    get.mockResolvedValueOnce(new Response(JSON.stringify(document)));
    expect(await verifyChatGptClient()).toBe(false);
  });
});

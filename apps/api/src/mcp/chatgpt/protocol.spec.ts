import { chatGptClientId, chatGptCallback } from '@sgi/contracts';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { appConfig } from '../../config/app.config.js';
import { chatGptProducts } from '../../config/chatgpt-products.js';
import { chatGptEndpoints, verifyChatGptClient } from './protocol.js';

describe('ChatGPT pilot boundary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requires explicit opt-in, a single secure origin and a local non-production database', () => {
    const config = {
      ...appConfig(),
      nodeEnvironment: 'test',
      mcpChatGptEnabled: true,
      mcpChatGptProducts: ['PRIVATE-CODE'],
      mcpChatGptReaderId: randomUUID(),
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
    expect(JSON.stringify(endpoints)).not.toContain(config.mcpChatGptReaderId);
    expect(JSON.stringify(endpoints)).not.toContain('PRIVATE-CODE');
    for (const change of [
      { mcpChatGptEnabled: false },
      { mcpChatGptProducts: null },
      {
        mcpChatGptProducts: 'synthetic-all' as const,
        nodeEnvironment: 'development',
      },
      { mcpChatGptReaderId: null },
      { mcpChatGptReaderId: 'piloto' },
      { mcpChatGptReaderId: randomUUID() + ',' + randomUUID() },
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

  it('pins a bounded staging window to the approved Render service, Neon target and five codes', () => {
    const databaseHost = 'ep-example.c-2.us-east-1.aws.neon.tech';
    const pilot = {
      databaseHost,
      startsAt: '2026-12-20T10:00:00.000Z',
      endsAt: '2026-12-20T11:00:00.000Z',
    };
    const databaseUrl = `postgresql://sgi_staging_owner@${databaseHost}/sgi_comarca_staging?sslmode=verify-full&channel_binding=require`;
    const config = {
      ...appConfig(),
      nodeEnvironment: 'production',
      apiOrigin: 'https://api-sgi.lacomarcanic.com',
      webOrigins: [
        'https://sgi.lacomarcanic.com',
        'https://sgi-comarca-web-staging.onrender.com',
      ],
      mcpChatGptStagingWindow: JSON.stringify(pilot),
      mcpChatGptRenderOrigin: 'https://sgi-comarca-api-staging.onrender.com',
      mcpLocalKeyId: null,
      mcpChatGptEnabled: true,
      mcpChatGptProducts: ['A', 'B', 'C', 'D', 'E'],
      mcpChatGptReaderId: randomUUID(),
      databaseUrl,
    };
    const endpoints = chatGptEndpoints(config);
    expect(endpoints?.window.endsAt).toBe(Date.parse(pilot.endsAt));
    expect(endpoints?.authorizationServer.authorization_endpoint).toMatch(
      /^https:\/\/sgi\.lacomarcanic\.com\//u,
    );
    expect(JSON.stringify(endpoints)).not.toContain(databaseHost);
    const expanded = {
      ...config,
      mcpChatGptProducts: chatGptProducts('staging-available'),
      mcpChatGptStagingWindow: JSON.stringify({
        ...pilot,
        catalog: 'available',
      }),
    };
    expect(chatGptEndpoints(expanded)?.window.endsAt).toBe(
      Date.parse(pilot.endsAt),
    );
    for (const change of [
      { mcpChatGptProducts: config.mcpChatGptProducts },
      { mcpChatGptProducts: null },
      { mcpChatGptProducts: 'synthetic-all' as const },
      { mcpChatGptStagingWindow: config.mcpChatGptStagingWindow },
      {
        mcpChatGptStagingWindow: JSON.stringify({
          ...pilot,
          catalog: 'available',
          endsAt: '2026-12-20T11:00:00.001Z',
        }),
      },
      {
        nodeEnvironment: 'test',
        mcpChatGptStagingWindow: undefined,
        databaseUrl: 'postgresql://localhost/test',
      },
    ])
      expect(chatGptEndpoints({ ...expanded, ...change })).toBeNull();
    for (const change of [
      { mcpChatGptEnabled: false },
      { mcpChatGptStagingWindow: undefined },
      { mcpChatGptStagingWindow: '' },
      { mcpChatGptStagingWindow: '{' },
      { nodeEnvironment: 'test' },
      { mcpChatGptRenderOrigin: 'https://production.onrender.com' },
      { mcpLocalKeyId: randomUUID() },
      { apiOrigin: 'https://api.example.test' },
      { webOrigins: [...config.webOrigins].reverse() },
      { webOrigins: [config.webOrigins[0]!, 'https://wrong.test'] },
      { mcpChatGptProducts: 'synthetic-all' as const },
      { mcpChatGptProducts: ['A', 'B', 'C', 'D'] },
      { mcpChatGptProducts: ['A', 'A', 'C', 'D', 'E'] },
      ...[
        { endsAt: pilot.startsAt },
        { endsAt: '2026-12-20T11:00:00.001Z' },
        { startsAt: '2026-12-20T10:00:00' },
        { databaseHost: 'ep-other.us-east-1.aws.neon.tech' },
        { extra: true },
      ].map((change) => ({
        mcpChatGptStagingWindow: JSON.stringify({ ...pilot, ...change }),
      })),
      ...[
        databaseUrl.replace('sgi_comarca_staging', 'production'),
        databaseUrl.replace('sgi_staging_owner', 'other'),
        databaseUrl.replace('verify-full', 'disable'),
        databaseUrl.replace(databaseHost, 'localhost'),
        databaseUrl + '&host=localhost',
        databaseUrl + '&sslmode=require',
        databaseUrl + '&options=other',
      ].map((databaseUrl) => ({ databaseUrl })),
    ])
      expect(chatGptEndpoints({ ...config, ...change })).toBeNull();
  });

  it('never widens an absent or invalid exact-code selection', () => {
    for (const raw of [
      undefined,
      '',
      '*',
      'all',
      'null',
      '{}',
      '[]',
      '[""]',
      '[" X"]',
      '["X","X"]',
      '["X",3]',
      '["A","B","C","D","E","F"]',
      JSON.stringify(['x'.repeat(65)]),
    ])
      expect(chatGptProducts(raw)).toBeNull();
    expect(chatGptProducts('["A","a"]')).toEqual(['A', 'a']);
    const five = ['A', 'B', 'C', 'D', 'E'];
    expect(chatGptProducts(JSON.stringify(five))).toEqual(five);
    expect(chatGptProducts('synthetic-all')).toBe('synthetic-all');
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

import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import {
  chatGptClientId,
  chatGptCallback,
  chatGptScope,
  chatGptResourcePath as path,
  type ChatGptStatus,
  type ApiSuccess,
} from '@sgi/contracts';
import type { DatabaseClient } from '@sgi/database';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { EffectivePermissionsService } from '../src/auth/application/effective-permissions.service.js';
import { SessionService } from '../src/auth/application/session.service.js';
import { CsrfTokenService } from '../src/auth/http/csrf-token.service.js';
import { createApplication } from '../src/bootstrap.js';
import { appConfig } from '../src/config/app.config.js';
import { ChatGptAccessService } from '../src/mcp/chatgpt/chatgpt-access.service.js';
import { createLabIngress } from '../src/mcp/lab/ingress.js';

const issuer = 'https://api.example.test';
const web = 'https://web.example.test';
const resource = issuer + path;
const client = {
  client_id: chatGptClientId,
  redirect_uri: chatGptCallback,
  resource,
};
const verifier = randomBytes(48).toString('base64url');
const decision = {
  ...client,
  approved: true,
  response_type: 'code',
  state: randomUUID(),
  scope: chatGptScope,
  code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
};
const metadataPath = '/.well-known/oauth-protected-resource' + path;
const serverPath = '/.well-known/oauth-authorization-server';
type App = Awaited<ReturnType<typeof createApplication>>;

async function createReader(db: DatabaseClient) {
  const { id } = await db.user.create({
    select: { id: true },
    data: {
      loginIdentifier: 'test-reader-' + randomUUID(),
      displayName: 'Lector de prueba',
      status: 'ACTIVE',
      activatedAt: new Date(),
      passwordCredential: { create: { passwordHash: 'synthetic' } },
      // A role grant lets a direct DENY take precedence without conflicting
      // with the unique active per-user permission in PostgreSQL.
      userRoles: {
        create: {
          role: {
            connectOrCreate: {
              where: { code: 'TEST_CATALOG_READER' },
              create: {
                code: 'TEST_CATALOG_READER',
                name: 'Lector de prueba',
                rolePermissions: {
                  create: {
                    permission: { connect: { code: 'inventory.read' } },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  return id;
}

export function chatGptPilotTests(
  fixture: () => {
    db: DatabaseClient;
    owner: string;
    localApp: App;
    localUrl: URL;
    localKey: string;
  },
) {
  describe.sequential('ChatGPT OAuth with the isolated catalog', () => {
    let app: App;
    let url: URL;
    let sessions: SessionService;
    let readerId: string;
    let cookie: string;
    let browser: Record<string, string>;
    let restoreFetch: () => void;
    const http = () => request(app.getHttpServer());
    const decide = (changes: Record<string, unknown> = {}) =>
      http()
        .post(path + '/authorize')
        .set(browser)
        .send({ ...decision, ...changes });
    const rpc = (token?: string) =>
      http()
        .post(path)
        .set('Host', url.host)
        .set('Accept', 'application/json, text/event-stream')
        .set('Authorization', token ? 'Bearer ' + token : '')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const status = async () => {
      const result = await http()
        .get(path + '/status')
        .set(browser)
        .expect(200);
      return (result.body as ApiSuccess<ChatGptStatus>).data;
    };
    const approve = async () => {
      const response = await decide().expect(200);
      const redirect = new URL(
        (response.body as ApiSuccess<{ redirectUrl: string }>).data.redirectUrl,
      );
      expect(redirect.origin + redirect.pathname).toBe(chatGptCallback);
      expect(redirect.searchParams.get('state')).toBe(decision.state);
      expect(redirect.searchParams.get('iss')).toBe(issuer);
      const code = redirect.searchParams.get('code');
      if (!code) throw new Error('Missing authorization code.');
      return code;
    };
    const exchange = (code: string, changes: Record<string, unknown> = {}) =>
      http()
        .post(path + '/token')
        .set('Host', url.host)
        .type('form')
        .send({
          ...client,
          grant_type: 'authorization_code',
          code,
          code_verifier: verifier,
          ...changes,
        });
    const connect = async () => {
      const response = await exchange(await approve()).expect(200);
      return (response.body as { access_token: string }).access_token;
    };
    const startReaderApp = async () => {
      app = await createApplication();
      await app.listen(0, '127.0.0.1');
      url = new URL(path, await app.getUrl());
      const config = app.get<ReturnType<typeof appConfig>>(appConfig.KEY);
      config.expectedHost = url.host;
      cookie = (await sessions.create(readerId)).revealOnce();
      browser = {
        Host: url.host,
        Origin: web,
        Cookie: config.sessionCookieName + '=' + cookie,
        'X-CSRF-Token': app.get(CsrfTokenService).create(cookie),
      };
    };
    beforeAll(async () => {
      const { db } = fixture();
      readerId = await createReader(db);
      vi.stubEnv('MCP_CHATGPT_READER_ID', readerId);
      vi.stubEnv('MCP_CHATGPT_PRODUCT_CODES', 'synthetic-all');
      vi.stubEnv('MCP_CHATGPT_ENABLED', 'true');
      vi.stubEnv('API_PUBLIC_URL', issuer);
      vi.stubEnv('WEB_ORIGINS', web);
      sessions = new SessionService(db);
      await startReaderApp();
      const original = globalThis.fetch;
      const mock = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (input, init) => {
          if (input === chatGptClientId && init?.redirect === 'error')
            return Response.json({
              client_id: chatGptClientId,
              redirect_uris: [chatGptCallback],
              grant_types: ['authorization_code'],
              response_types: ['code'],
              token_endpoint_auth_methods_supported: [
                'none',
                'private_key_jwt',
              ],
              token_endpoint_auth_method: 'private_key_jwt',
            });
          const target = new URL(input instanceof Request ? input.url : input);
          if (
            target.origin !== url.origin &&
            target.origin !== fixture().localUrl.origin
          )
            throw new Error('Unexpected remote call.');
          return original(input, init);
        });
      restoreFetch = () => mock.mockRestore();
    }, 60_000);
    afterAll(async () => {
      restoreFetch?.();
      if (app) await app.close();
      vi.stubEnv('MCP_CHATGPT_ENABLED', 'false');
      vi.stubEnv('MCP_CHATGPT_READER_ID', undefined);
      vi.stubEnv('MCP_CHATGPT_PRODUCT_CODES', undefined);
      vi.stubEnv('API_PUBLIC_URL', 'http://127.0.0.1:3001');
    });

    it('leaves the opt-out app closed and advertises only the configured issuer and catalog', async () => {
      const { localApp, localUrl } = fixture();
      for (const p of [metadataPath, serverPath]) {
        await request(localApp.getHttpServer())
          .get(p)
          .set('Host', localUrl.host)
          .expect(404);
      }
      for (const p of [path, path + '/token']) {
        await request(localApp.getHttpServer())
          .post(p)
          .set('Host', localUrl.host)
          .expect(404);
      }
      await rpc()
        .expect(401)
        .expect(
          'WWW-Authenticate',
          'Bearer resource_metadata="' +
            issuer +
            metadataPath +
            '", scope="' +
            chatGptScope +
            '"',
        );
      const resourceInfo = await http()
        .get(metadataPath)
        .set('Host', url.host)
        .expect(200);
      expect(resourceInfo.body).toMatchObject({
        resource,
        authorization_servers: [issuer],
        scopes_supported: [chatGptScope],
      });
      const server = await http()
        .get(serverPath)
        .set('Host', url.host)
        .expect(200);
      expect(server.body).toMatchObject({
        issuer,
        authorization_endpoint: web + '/account/chatgpt',
        token_endpoint: resource + '/token',
        code_challenge_methods_supported: ['S256'],
        authorization_response_iss_parameter_supported: true,
      });
      await http().get(serverPath).set('Host', 'wrong.test').expect(403);
      await rpc(fixture().localKey).expect(401);
    });

    it('excludes another reader with the same permissions and the local key owner', async () => {
      const { db, owner } = fixture();
      const config = app.get<ReturnType<typeof appConfig>>(appConfig.KEY);
      for (const userId of [await createReader(db), owner]) {
        const other = (await sessions.create(userId)).revealOnce();
        const headers = {
          ...browser,
          Cookie: config.sessionCookieName + '=' + other,
          'X-CSRF-Token': app.get(CsrfTokenService).create(other),
        };
        const result = await http()
          .get(path + '/status')
          .set(headers)
          .expect(200);
        expect(result.body.data).toEqual({ enabled: false, connection: null });
        await http()
          .post(path + '/authorize')
          .set(headers)
          .send(decision)
          .expect(403);
        await sessions.logout(other);
      }
      expect(await status()).toEqual({ enabled: true, connection: null });
    });

    it('rejects elevated access before exchange and invalidates a previously issued token', async () => {
      const { db } = fixture();
      const elevate = () =>
        db.userPermission.create({
          data: {
            user: { connect: { id: readerId } },
            effect: 'GRANT',
            permission: { connect: { code: 'inventory.adjust' } },
          },
        });
      const restore = (id: string) =>
        db.userPermission.update({
          where: { id },
          data: { revokedAt: new Date() },
        });
      const code = await approve();
      const first = await elevate();
      try {
        await exchange(code).expect(400);
        await decide().expect(403);
        expect(await status()).toEqual({ enabled: false, connection: null });
      } finally {
        await restore(first.id);
      }
      const token = await connect();
      const second = await elevate();
      try {
        await rpc(token).expect(401);
      } finally {
        await restore(second.id);
      }
      await rpc(token).expect(401);
      expect((await status()).connection).toBeNull();
    });

    it('requires a real SGI session, CSRF, the approved resource, scope, callback and PKCE', async () => {
      await decide().unset('Cookie').expect(401);
      await decide().unset('X-CSRF-Token').expect(403);
      await decide().set('Origin', 'https://other.test').expect(403);
      for (const invalid of [
        { client_id: 'other' },
        { redirect_uri: chatGptCallback + '?x' },
        { resource: issuer },
        { scope: 'inventory.read' },
        { code_challenge_method: 'plain' },
        { approved: 'yes' },
        { scope: [chatGptScope] },
      ]) {
        await decide(invalid).expect(400);
      }
      const rejected = await decide({ approved: false }).expect(200);
      const redirect = new URL(
        (rejected.body as ApiSuccess<{ redirectUrl: string }>).data.redirectUrl,
      );
      expect(redirect.searchParams.get('error')).toBe('access_denied');
      expect(redirect.searchParams.get('iss')).toBe(issuer);
      expect(redirect.searchParams.has('code')).toBe(false);
      expect((await status()).connection).toBeNull();
    });

    it('exchanges once, reads via the official SDK, audits safely and revokes by owner', async () => {
      const { db } = fixture();
      const code = await approve();
      await rpc(code).expect(401);
      await exchange(code, { resource: issuer }).expect(400);
      await exchange(code, { code_verifier: 'z'.repeat(64) }).expect(400);
      await exchange(code, { scope: 'extra' }).expect(400);
      await exchange(code).set('Cookie', 'untrusted=1').expect(400);
      const results = await Promise.all([exchange(code), exchange(code)]);
      expect(results.map((result) => result.status).sort()).toEqual([200, 400]);
      const win = results.find((result) => result.status === 200)!;
      expect(win.body).toMatchObject({
        token_type: 'Bearer',
        expires_in: 600,
        scope: chatGptScope,
      });
      expect(win.body).not.toHaveProperty('refresh_token');
      const token = (win.body as { access_token: string }).access_token;
      await rpc(token).set('Origin', web).expect(403);
      const connection = (await status()).connection!;
      expect(connection.phase).toBe('connected');
      const sdk = new Client({ name: 'local-oauth-client', version: '1.0.0' });
      try {
        await sdk.connect(
          new StreamableHTTPClientTransport(url, {
            requestInit: { headers: { Authorization: 'Bearer ' + token } },
          }),
        );
        const { tools } = await sdk.listTools();
        expect(tools.map((tool) => tool.name).sort()).toEqual([
          'get_available_products',
          'get_stock',
          'search_products',
        ]);
        expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(
          true,
        );
        for (const tool of tools)
          expect(tool._meta?.securitySchemes).toEqual([
            { type: 'oauth2', scopes: [chatGptScope] },
          ]);
        const stock = await sdk.callTool({
          name: 'get_stock',
          arguments: { code: 'MCP-1' },
        });
        expect(stock.structuredContent).toEqual({
          items: [
            {
              code: 'MCP-1',
              name: 'Camiseta MCP-1',
              totalQuantity: '3.75',
              unitPrice: null,
              priceIssue: 'MIXED',
            },
          ],
          pagination: { page: 1, pageSize: 1, totalItems: 1, totalPages: 1 },
        });
      } finally {
        await sdk.close();
      }
      await app.get(ChatGptAccessService).revoke(randomUUID(), connection.id);
      await rpc(token).expect(200);
      const revoke = () =>
        http()
          .post(path + '/' + connection.id + '/revoke')
          .set(browser);
      await revoke().unset('X-CSRF-Token').expect(403);
      await revoke().expect(204);
      await revoke().expect(204);
      await rpc(token).expect(401);
      expect((await status()).connection).toBeNull();
      const events = await db.auditLog.findMany({
        where: { entityId: connection.id, actorUserId: readerId },
      });
      expect(events.map((e) => e.action).sort()).toEqual([
        'INTEGRATION_CHATGPT_APPROVED',
        'INTEGRATION_CHATGPT_CONNECTED',
        'INTEGRATION_CHATGPT_REVOKED',
        'INTEGRATION_MCP_CATALOG_READ',
      ]);
      for (const secret of [
        code,
        token,
        verifier,
        cookie,
        decision.state,
        'MCP-1',
      ])
        expect(JSON.stringify(events).includes(secret)).toBe(false);
    });

    it('keeps balances and the ledger intact for all three reads and rejects a write tool', async () => {
      const { db } = fixture();
      const inventory = async () => ({
        balances: await db.inventoryBalance.findMany({
          orderBy: { id: 'asc' },
        }),
        movements: await db.inventoryMovement.findMany({
          orderBy: { id: 'asc' },
        }),
      });
      const before = await inventory();
      expect(before.balances.length).toBeGreaterThan(0);
      expect(before.movements.length).toBeGreaterThan(0);
      const token = await connect();
      const sdk = new Client({ name: 'reader-test', version: '1' });
      try {
        await sdk.connect(
          new StreamableHTTPClientTransport(url, {
            requestInit: { headers: { Authorization: 'Bearer ' + token } },
          }),
        );
        for (const [name, args] of [
          ['get_available_products', {}],
          ['search_products', { query: 'MCP' }],
          ['get_stock', { code: 'MCP-10' }],
        ] as const) {
          const result = await sdk.callTool({ name, arguments: args });
          expect(result.isError).not.toBe(true);
          expect(result.structuredContent).toMatchObject({
            items: expect.arrayContaining([
              {
                code: 'MCP-10',
                name: 'Camiseta MCP-10',
                totalQuantity: '5',
                unitPrice: '300.00',
                priceIssue: null,
              },
            ]),
          });
        }
        await expect(
          sdk.callTool({
            name: 'adjust_stock',
            arguments: { code: 'MCP-10', quantity: 1 },
          }),
        ).rejects.toThrow(/Tool adjust_stock not found/u);
      } finally {
        await sdk.close();
      }
      expect(await inventory()).toEqual(before);
    });

    it('requires the MCP headers used by ChatGPT and rejects a fresh call after revocation', async ({
      onTestFinished,
    }) => {
      const token = await connect();
      const connection = (await status()).connection!;
      const version = '2026-07-28';
      const ingress = createLabIngress({
        expiresAt: Date.now() + 60000,
        origin: url.origin.replace('http:', 'https:'),
        apiPort: Number(url.port),
      });
      await new Promise<void>((resolve, reject) => {
        ingress.once('error', reject).listen(0, '127.0.0.1', resolve);
      });
      onTestFinished(
        () => new Promise<void>((resolve) => ingress.close(() => resolve())),
      );
      const lab = request(ingress);
      for (const endpoint of [serverPath, metadataPath]) {
        await lab.get(endpoint).set('Host', url.host).expect(200);
      }
      await lab
        .post(path)
        .set('Host', url.host)
        .expect(401)
        .expect('WWW-Authenticate', /resource_metadata/u);
      await lab
        .post(path + '/token')
        .set('Host', url.host)
        .expect(400);
      for (const endpoint of [
        'health',
        'finances',
        'inventory',
        'sales',
        'users',
        'integrations/catalog',
      ]) {
        await lab
          .get('/api/v1/' + endpoint)
          .set('Host', url.host)
          .expect(404);
      }
      await lab.post('/api/v1/mcp').set('Host', url.host).expect(404);
      const send = (method: 'tools/list' | 'tools/call') =>
        lab
          .post(path)
          .set('Host', url.host)
          .set('Authorization', 'Bearer ' + token)
          .set('Accept', 'application/json, text/event-stream')
          .set('MCP-Protocol-Version', version)
          .set('Mcp-Method', method)
          .send({
            jsonrpc: '2.0',
            id: 1,
            method,
            params: {
              _meta: {
                'io.modelcontextprotocol/protocolVersion': version,
                'io.modelcontextprotocol/clientCapabilities': {},
              },
              ...(method === 'tools/call'
                ? { name: 'get_stock', arguments: { code: 'MCP-10' } }
                : {}),
            },
          });
      const call = () => send('tools/call').set('Mcp-Name', 'get_stock');
      const reads = () =>
        fixture().db.auditLog.count({
          where: {
            entityId: connection.id,
            action: 'INTEGRATION_MCP_CATALOG_READ',
          },
        });
      await send('tools/list').unset('Mcp-Method').expect(400);
      await send('tools/list')
        .expect(200)
        .expect(/get_stock/u);
      await send('tools/call').expect(400);
      await send('tools/call').set('Mcp-Name', 'search_products').expect(400);
      expect(await reads()).toBe(0);
      await call()
        .expect(200)
        .expect(/MCP-10/u);
      expect(await reads()).toBe(1);
      await http()
        .post(path + '/' + connection.id + '/revoke')
        .set(browser)
        .expect(204);
      await call().expect(401);
      expect(await reads()).toBe(1);
    });

    it('expires the code at 60 seconds and access at 10 minutes without extending the session', async () => {
      const { db } = fixture();
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const code = await approve();
        vi.setSystemTime(Date.now() + 60000);
        await exchange(code).expect(400);
        const token = await connect();
        const expiry = async () =>
          db.session.findMany({
            where: { userId: readerId },
            select: { id: true, idleExpiresAt: true },
            orderBy: { id: 'asc' },
          });
        const original = await expiry();
        vi.setSystemTime(Date.now() + 599999);
        await rpc(token).expect(200);
        vi.setSystemTime(Date.now() + 1);
        await rpc(token).expect(401);
        expect(await expiry()).toEqual(original);
      } finally {
        vi.useRealTimers();
      }
    });

    it('closes staging at the absolute cutoff, including restarted and in-flight requests', async () => {
      // The database client is always the injected disposable local fixture.
      const { db } = fixture();
      const { id: sessionId } = await db.session.findFirstOrThrow({
        where: { userId: readerId, revokedAt: null },
        select: { id: true },
      });
      const actor = { userId: readerId, sessionId };
      const start = Date.now();
      const end = start + 125_000;
      let now = start - 1;
      const origin = 'https://sgi.lacomarcanic.com';
      const apiOrigin = 'https://api-sgi.lacomarcanic.com';
      const databaseHost = 'ep-example.us-east-1.aws.neon.tech';
      const config = {
        ...appConfig(),
        nodeEnvironment: 'production',
        apiOrigin,
        webOrigins: [origin],
        mcpChatGptReaderId: readerId,
        mcpChatGptProducts: ['A', 'B', 'C', 'D', 'E'],
        mcpLocalKeyId: null,
        mcpChatGptRenderOrigin: 'https://sgi-comarca-api-staging.onrender.com',
        mcpChatGptStagingWindow: JSON.stringify({
          databaseHost,
          startsAt: new Date(start).toISOString(),
          endsAt: new Date(end).toISOString(),
        }),
        databaseUrl: `postgresql://sgi_staging_owner@${databaseHost}/sgi_comarca_staging?sslmode=verify-full`,
      };
      const service = () =>
        new ChatGptAccessService(
          db,
          config,
          new EffectivePermissionsService(db),
          async () => true,
          { now: () => new Date(now) },
        );
      const access = service();
      const request = { ...decision, resource: apiOrigin + path };
      const form = async () => {
        const redirect = await access.decide(actor, request, origin);
        return {
          ...client,
          resource: request.resource,
          grant_type: 'authorization_code',
          code: new URL(redirect.redirectUrl).searchParams.get('code'),
          code_verifier: verifier,
        };
      };
      expect(await access.status(readerId)).toEqual({
        enabled: false,
        connection: null,
      });
      await expect(form()).rejects.toMatchObject({ status: 404 });
      now = start;
      const expanded = new ChatGptAccessService(
        db,
        {
          ...config,
          mcpChatGptProducts: 'staging-available',
          mcpChatGptStagingWindow: JSON.stringify({
            databaseHost,
            startsAt: new Date(start).toISOString(),
            endsAt: new Date(end).toISOString(),
            catalog: 'available',
          }),
        },
        new EffectivePermissionsService(db),
        async () => true,
        { now: () => new Date(now) },
      );
      expect(await expanded.status(readerId)).toEqual({
        enabled: true,
        availableCatalog: true,
        connection: null,
      });
      await expect(
        expanded.decide(actor, request, origin),
      ).rejects.toMatchObject({ status: 403 });
      const expandedRequest = { ...request, availableCatalog: true };
      await expect(
        access.decide(actor, expandedRequest, origin),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        expanded.decide(actor, expandedRequest, origin),
      ).resolves.toHaveProperty('redirectUrl');
      await expect(
        access.decide(
          actor,
          request,
          'https://sgi-comarca-web-staging.onrender.com',
        ),
      ).rejects.toMatchObject({ status: 403 });
      const first = await form();
      now = end - 30_000;
      expect(await access.exchange(first)).toEqual({ error: 'invalid_grant' });
      const current = await form();
      expect((await access.status(readerId)).connection?.expiresAt).toBe(
        new Date(end).toISOString(),
      );
      const token = await access.exchange(current);
      expect(token.expires_in).toBe(30);
      const header = 'Bearer ' + token.access_token;
      const { audit } = await access.authenticate(header);
      await expect(service().authenticate(header)).rejects.toMatchObject({
        status: 401,
      });
      now = end;
      await expect(audit('get_stock', 1, 1)).rejects.toMatchObject({
        status: 401,
      });
      await expect(access.authenticate(header)).rejects.toMatchObject({
        status: 404,
      });
      await expect(access.exchange(current)).rejects.toMatchObject({
        status: 404,
      });
      expect(await service().status(readerId)).toEqual({
        enabled: false,
        connection: null,
      });
    });

    it('invalidates the token on DENY, replacement and logout', async () => {
      const { db } = fixture();
      const first = await connect();
      const token = await connect();
      await rpc(first).expect(401);
      const { id: permissionId } = await db.permission.findUniqueOrThrow({
        where: { code: 'inventory.read' },
      });
      const deny = await db.userPermission.create({
        data: { userId: readerId, permissionId, effect: 'DENY' },
      });
      try {
        await rpc(token).expect(401);
        await decide().expect(403);
      } finally {
        await db.userPermission.update({
          where: { id: deny.id },
          data: { revokedAt: new Date() },
        });
      }
      await rpc(token).expect(401);
      const last = await connect();
      await sessions.logout(cookie);
      await rpc(last).expect(401);
    });

    it('restricts a separate OAuth listener to approved exact codes only', async () => {
      const original = { app, url, cookie, browser };
      vi.stubEnv('MCP_CHATGPT_PRODUCT_CODES', '["MCP-1"]');
      const sdk = new Client({ name: 'limited-reader', version: '1' });
      try {
        await startReaderApp();
        const token = await connect();
        await sdk.connect(
          new StreamableHTTPClientTransport(url, {
            requestInit: { headers: { Authorization: 'Bearer ' + token } },
          }),
        );
        const { tools } = await sdk.listTools();
        expect(tools.map((tool) => tool.name)).toEqual(['get_stock']);
        expect(JSON.stringify(tools)).not.toContain('MCP-1');
        for (const name of ['get_available_products', 'search_products']) {
          await expect(
            sdk.callTool({ name, arguments: { query: 'MCP' } }),
          ).rejects.toThrow(/not found/u);
        }
        const get = (code: string) =>
          sdk.callTool({ name: 'get_stock', arguments: { code } });
        const allowed = await get('MCP-1');
        expect(allowed.structuredContent).toMatchObject({
          items: [{ code: 'MCP-1', totalQuantity: '3.75' }],
        });
        for (const code of ['MCP-10', 'mcp-1', 'MCP', '%', 'UNKNOWN']) {
          const result = await get(code);
          expect(result.structuredContent).toEqual({
            items: [],
            pagination: { page: 1, pageSize: 1, totalItems: 0, totalPages: 0 },
          });
          expect(JSON.stringify(result.content)).not.toContain('Camiseta');
        }
        const { connection } = await status();
        const events = await fixture().db.auditLog.findMany({
          where: {
            entityId: connection!.id,
            actorUserId: readerId,
            action: 'INTEGRATION_MCP_CATALOG_READ',
          },
          select: { metadata: true },
        });
        expect(events).toHaveLength(6);
        expect(JSON.stringify(events)).not.toMatch(
          /MCP-1|UNKNOWN|Camiseta|3\.75/iu,
        );
      } finally {
        await sdk.close();
        if (app !== original.app) await app.close();
        ({ app, url, cookie, browser } = original);
        vi.stubEnv('MCP_CHATGPT_PRODUCT_CODES', 'synthetic-all');
      }
    }, 60_000);
  });
}

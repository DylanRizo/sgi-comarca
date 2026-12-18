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
    beforeAll(async () => {
      const { db, owner } = fixture();
      vi.stubEnv('MCP_CHATGPT_ENABLED', 'true');
      vi.stubEnv('API_PUBLIC_URL', issuer);
      vi.stubEnv('WEB_ORIGINS', web);
      app = await createApplication();
      await app.listen(0, '127.0.0.1');
      url = new URL(path, await app.getUrl());
      const config = app.get<ReturnType<typeof appConfig>>(appConfig.KEY);
      config.expectedHost = url.host;
      sessions = new SessionService(db);
      cookie = (await sessions.create(owner)).revealOnce();
      browser = {
        Host: url.host,
        Origin: web,
        Cookie: config.sessionCookieName + '=' + cookie,
        'X-CSRF-Token': app.get(CsrfTokenService).create(cookie),
      };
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
      const { db, owner } = fixture();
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
        expect(tools).toHaveLength(3);
        for (const tool of tools)
          expect(tool._meta?.securitySchemes).toEqual([
            { type: 'oauth2', scopes: [chatGptScope] },
          ]);
        const stock = await sdk.callTool({
          name: 'get_stock',
          arguments: { code: 'MCP-1' },
        });
        expect(stock.structuredContent).toMatchObject({
          items: [{ totalQuantity: '3.75', priceIssue: 'MIXED' }],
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
        where: { entityId: connection.id, actorUserId: owner },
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
      const { db, owner } = fixture();
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const code = await approve();
        vi.setSystemTime(Date.now() + 60000);
        await exchange(code).expect(400);
        const token = await connect();
        const expiry = async () =>
          db.session.findMany({
            where: { userId: owner },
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

    it('invalidates the token on DENY, replacement and logout', async () => {
      const { db, owner } = fixture();
      const first = await connect();
      const token = await connect();
      await rpc(first).expect(401);
      const { id: permissionId } = await db.permission.findUniqueOrThrow({
        where: { code: 'inventory.read' },
      });
      const deny = await db.userPermission.create({
        data: { userId: owner, permissionId, effect: 'DENY' },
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
  });
}

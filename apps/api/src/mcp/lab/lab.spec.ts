import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { expect, it, vi } from 'vitest';

import { Argon2PasswordHasher } from '../../auth/infrastructure/argon2-password-hasher.js';
import { labConfig } from './config.js';
import { labDeadline } from './deadline.js';
import { createLabIngress } from './ingress.js';

const host = 'sgi-comarca-mcp-lab.onrender.com';
const origin = 'https://' + host;
const resource = '/api/v1/mcp/chatgpt';

it('preserves the absolute cutoff across restarts and rejects invalid or expired windows', () => {
  const start = Date.parse('2026-12-18T03:54:08.000Z');
  const end = start + 3600000;
  const cutoff = new Date(end).toISOString();
  expect(labDeadline(cutoff, start)).toBe(end);
  expect(labDeadline(cutoff, end - 1)).toBe(end);
  for (const now of [start - 1, end, end + 1])
    expect(() => labDeadline(cutoff, now)).toThrow();
  for (const raw of [
    undefined,
    '',
    '3600',
    cutoff.slice(0, -1),
    cutoff.replace('Z', '+00:00'),
    cutoff + '\n',
  ])
    expect(() => labDeadline(raw, start)).toThrow();
});

it('accepts only the dedicated lab, SGI password encoding and the loopback test database', async () => {
  const hash = await new Argon2PasswordHasher().hash(
    randomBytes(32).toString('base64url'),
  );
  const url =
    'postgresql://mcp_lab:' +
    randomBytes(32).toString('hex') +
    '@127.0.0.1:55432/mcp_lab_catalog';
  const env = {
    MCP_LAB_MODE: 'synthetic-only',
    MCP_LAB_EXPIRES_AT: new Date(Date.now() + 60000).toISOString(),
    MCP_LAB_ORIGIN: origin,
    RENDER_EXTERNAL_URL: origin,
    RENDER: 'true',
    PORT: '10000',
    NODE_ENV: 'test',
    MCP_LAB_DATABASE_URL: url,
    MCP_LAB_READER_HASH: hash,
  };
  expect(labConfig(env).bind).toBe('0.0.0.0');
  const temporary = 'https://lab-catalog-test.trycloudflare.com';
  const tunnel = {
    ...env,
    RENDER: undefined,
    RENDER_EXTERNAL_URL: undefined,
    MCP_LAB_ORIGIN: temporary,
    MCP_LAB_TUNNEL_ORIGIN: temporary,
  };
  expect(labConfig(tunnel).bind).toBe('127.0.0.1');
  for (const change of [
    { MCP_LAB_TUNNEL_ORIGIN: undefined },
    { MCP_LAB_TUNNEL_ORIGIN: 'https://different.trycloudflare.com' },
    { RENDER: 'true' },
    { RENDER_EXTERNAL_URL: temporary },
    { MCP_LAB_ORIGIN: 'https://127.0.0.1:55321' },
    ...[
      'http://test.trycloudflare.com',
      temporary + '.example',
      temporary + '/login',
    ].map((value) => ({ MCP_LAB_ORIGIN: value, MCP_LAB_TUNNEL_ORIGIN: value })),
  ])
    expect(() => labConfig({ ...tunnel, ...change })).toThrow();
  expect(
    labConfig({
      ...env,
      RENDER: undefined,
      MCP_LAB_ORIGIN: 'https://127.0.0.1:55321',
    }).bind,
  ).toBe('127.0.0.1');
  for (const change of [
    { MCP_LAB_EXPIRES_AT: undefined },
    { MCP_LAB_EXPIRES_AT: new Date(Date.now()).toISOString() },
    { MCP_LAB_MODE: 'true' },
    { MCP_LAB_TUNNEL_ORIGIN: temporary },
    { NODE_ENV: 'production' },
    { NODE_ENV: 'staging' },
    { RENDER: undefined },
    { RENDER_EXTERNAL_URL: 'https://different.example' },
    { MCP_LAB_ORIGIN: origin + '/extra' },
    {
      MCP_LAB_ORIGIN: 'https://example.test',
      RENDER_EXTERNAL_URL: 'https://example.test',
    },
    { DATABASE_URL: url },
    { API_PUBLIC_URL: origin },
    { WEB_ORIGINS: origin },
    { MCP_LAB_READER_HASH: '' },
    { INTEGRATION_KEYS_ENABLED: 'true' },
    { MCP_LOCAL_CATALOG_KEY_ID: 'other' },
    { MCP_LAB_DATABASE_URL: url.replace('127.0.0.1', 'example.test') },
    { MCP_LAB_DATABASE_URL: url.replace('mcp_lab_catalog', 'postgres') },
    { MCP_LAB_DATABASE_URL: url + '?host=example.test' },
  ])
    expect(() => labConfig({ ...env, ...change })).toThrow();
});

it('isolates SGI cookies from bearer requests and drops all unapproved routes and headers', async ({
  onTestFinished,
}) => {
  const forwarded: string[] = [];
  const upstream = createServer((req, res) => {
    forwarded.push(req.url ?? '');
    res.setHeader('Set-Cookie', 'test=synthetic');
    res.setHeader('X-Private', 'hidden');
    res.end(JSON.stringify(Object.keys(req.headers)));
  });
  const start = async (server: ReturnType<typeof createServer>) => {
    await new Promise<void>((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve),
    );
    onTestFinished(
      () => new Promise<void>((resolve) => server.close(() => resolve())),
    );
  };
  await start(upstream);
  const proxy = createLabIngress({
    expiresAt: Date.now() + 60000,
    origin,
    apiPort: (upstream.address() as AddressInfo).port,
    hasSession: async (cookie) => cookie === 'test=active',
    site: (_url, res) => {
      res.end('test shell');
      return true;
    },
  });
  await start(proxy);
  const http = request(proxy);
  for (const path of ['/account', '/account/chatgpt']) {
    await http.get(path).set('Host', host).expect(401);
    await http
      .get(path)
      .set('Host', host)
      .set('Cookie', 'test=expired')
      .expect(401);
    await http
      .get(path)
      .set('Host', host)
      .set('Cookie', 'test=active')
      .expect(200, 'test shell');
  }
  await http
    .get('/account/chatgpt?ui_locales=es')
    .set('Host', host)
    .set('Sec-Fetch-Mode', 'navigate')
    .set('Accept', 'text/html')
    .expect(303)
    .expect('Location', '/login?next=%2Faccount%2Fchatgpt%3Fui_locales%3Des');
  const post = (path: string) => http.post(path).set('Host', host);
  for (const path of [
    resource + '?code=ignored',
    resource + '/',
    resource + '/token/',
    resource + '/other/revoke',
    '/api/v1/mcp',
    '/api/v1/auth/activate',
    '/api/v1/auth/change-password',
    '/api/v1/auth/sessions/revoke-all',
    '/api/v1/integrations/catalog',
    '/api/v1/sales',
  ])
    await post(path).expect(404);
  await post(resource).set('Host', 'other.test').expect(403);
  await post(resource).set('Origin', origin).expect(403);
  await post(resource).set('Cookie', 'test=synthetic').expect(403);
  await post(resource + '/token')
    .set('Authorization', 'Bearer synthetic')
    .expect(403);
  await post(resource + '/authorize').expect(403);
  await post(resource + '/authorize')
    .set('Origin', 'https://other.test')
    .expect(403);
  await post(resource + '/authorize')
    .set('Origin', origin)
    .set('Authorization', 'Bearer synthetic')
    .expect(403);
  await post(resource).send('a'.repeat(32769)).expect(413);
  expect(forwarded).toEqual([]);
  const machine = await post(resource)
    .set('Authorization', 'Bearer synthetic')
    .set('Mcp-Name', 'get_stock')
    .set('Mcp-Method', 'tools/call')
    .set('Mcp-Protocol-Version', '2026-07-28')
    .set('X-Forwarded-For', '192.0.2.1')
    .set('X-CSRF-Token', 'synthetic')
    .expect(200);
  expect(machine.headers['set-cookie']).toBeUndefined();
  expect(machine.headers['x-private']).toBeUndefined();
  expect(machine.headers['cache-control']).toContain('no-store');
  expect(machine.headers['referrer-policy']).toBe('no-referrer');
  expect(JSON.parse(machine.text)).toEqual(
    expect.arrayContaining([
      'authorization',
      'mcp-name',
      'mcp-method',
      'mcp-protocol-version',
    ]),
  );
  expect(machine.text).not.toMatch(/forwarded|csrf|cookie/iu);
  const decision = await post(resource + '/authorize')
    .set('Origin', origin)
    .set('Cookie', 'test=synthetic')
    .set('X-CSRF-Token', 'synthetic')
    .expect(200);
  expect(decision.headers['set-cookie']).toBeDefined();
  expect(JSON.parse(decision.text)).toEqual(
    expect.arrayContaining(['origin', 'cookie', 'x-csrf-token']),
  );
  expect(forwarded).toEqual([resource, resource + '/authorize']);
});

it('blocks every lab route at the cutoff including pending session and MCP responses', async ({
  onTestFinished,
}) => {
  const clock = vi.spyOn(Date, 'now');
  onTestFinished(() => {
    clock.mockRestore();
  });
  const expiresAt = Date.now() + 60000;
  const expire = () => clock.mockReturnValue(expiresAt);
  const page = vi.fn(() => false);
  const session = vi.fn(async () => {
    expire();
    return true;
  });
  const forwarded: string[] = [];
  const upstream = createServer((req, res) => {
    forwarded.push(req.url ?? '');
    expire();
    res.end('late response');
  });
  await new Promise<void>((resolve, reject) =>
    upstream.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  onTestFinished(
    () => new Promise<void>((resolve) => upstream.close(() => resolve())),
  );
  const options = {
    expiresAt,
    origin,
    apiPort: (upstream.address() as AddressInfo).port,
    hasSession: session,
    site: page,
  };
  const http = request(createLabIngress(options));
  const get = (path: string) => http.get(path).set('Host', host);
  const post = (path: string) => http.post(path).set('Host', host);
  await post(resource).expect(503, '');
  clock.mockReturnValue(expiresAt - 1);
  await get('/account').set('Cookie', 'test=active').expect(503, '');
  expect(() => createLabIngress(options)).toThrow();
  for (const path of [
    '/.well-known/oauth-authorization-server',
    '/account/chatgpt',
    '/login',
    '/_next/static/test/sample.js',
  ])
    await get(path).set('Cookie', 'test=active').expect(503, '');
  for (const path of [resource, resource + '/token', '/api/v1/auth/login'])
    await post(path).expect(503, '');
  expect(session).toHaveBeenCalledTimes(1);
  expect(page).not.toHaveBeenCalled();
  expect(forwarded).toEqual([resource]);
});

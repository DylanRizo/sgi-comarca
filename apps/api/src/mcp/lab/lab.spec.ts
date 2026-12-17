import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { expect, it } from 'vitest';

import { Argon2PasswordHasher } from '../../auth/infrastructure/argon2-password-hasher.js';
import { labConfig } from './config.js';
import { createLabIngress } from './ingress.js';

const host = 'sgi-comarca-mcp-lab.onrender.com';
const origin = 'https://' + host;
const resource = '/api/v1/mcp/chatgpt';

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
    MCP_LAB_ORIGIN: origin,
    RENDER_EXTERNAL_URL: origin,
    RENDER: 'true',
    PORT: '10000',
    NODE_ENV: 'test',
    MCP_LAB_DATABASE_URL: url,
    MCP_LAB_READER_HASH: hash,
  };
  expect(labConfig(env).bind).toBe('0.0.0.0');
  expect(
    labConfig({
      ...env,
      RENDER: undefined,
      MCP_LAB_ORIGIN: 'https://127.0.0.1:55321',
    }).bind,
  ).toBe('127.0.0.1');
  for (const change of [
    { MCP_LAB_MODE: 'true' },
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

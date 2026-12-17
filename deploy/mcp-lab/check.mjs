// Image build gate. BuildKit disables external networking and discards /tmp.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

import { Argon2PasswordHasher } from './apps/api/dist/auth/infrastructure/argon2-password-hasher.js';

const host = 'sgi-comarca-mcp-lab.onrender.com';
const origin = 'https://' + host;
const password = randomBytes(32).toString('base64url');
const lab = spawn('/bin/sh', ['/lab/start.sh'], {
  env: {
    PATH: process.env.PATH,
    HOME: '/tmp',
    PORT: '10000',
    RENDER: 'true',
    RENDER_EXTERNAL_URL: origin,
    MCP_LAB_MODE: 'synthetic-only',
    MCP_LAB_READER_HASH: await new Argon2PasswordHasher().hash(password),
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});
const done = once(lab, 'exit');

function probe(path, method = 'GET', body = undefined) {
  return new Promise((resolve, reject) => {
    const headers = { host };
    if (body) {
      headers.origin = origin;
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(Buffer.byteLength(body));
    }
    const req = request(
      {
        hostname: '127.0.0.1',
        port: 10000,
        path,
        method,
        headers,
        timeout: 7000,
      },
      (res) => {
        let content = '';
        res.setEncoding('utf8');
        res.on('data', (part) => {
          content += part;
        });
        res.on('end', () =>
          resolve({ status: res.statusCode, content, headers: res.headers }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', reject);
    req.end(body);
  });
}

try {
  let page;
  for (let i = 0; i < 90 && lab.exitCode === null; i++) {
    page = await probe('/login').catch(() => undefined);
    if (page) break;
    await wait(500);
  }
  assert.equal(page?.status, 200);
  assert.ok(page.content.includes('Ensayo de catálogo para ChatGPT'));
  const assets = [
    ...page.content.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/gu),
  ];
  assert.ok(assets.length > 0);
  for (const [, url] of assets) assert.equal((await probe(url)).status, 200);
  const metadata = await probe('/.well-known/oauth-authorization-server');
  assert.equal(metadata.status, 200);
  assert.equal(JSON.parse(metadata.content).issuer, origin);
  for (const path of [
    '/api/v1/health',
    '/api/v1/users',
    '/api/v1/finances',
    '/api/v1/inventory',
    '/api/v1/sales',
    '/app',
    '/account/change-password',
  ]) {
    assert.equal((await probe(path)).status, 404);
  }
  assert.equal((await probe('/api/v1/mcp', 'POST')).status, 404);
  assert.equal((await probe('/api/v1/mcp/chatgpt', 'POST')).status, 401);
  assert.equal((await probe('/account/chatgpt')).status, 401);
  assert.equal((await probe('/account')).status, 401);
  assert.equal((await probe('/api/v1/mcp/chatgpt/token', 'POST')).status, 400);
  const login = await probe(
    '/api/v1/auth/login',
    'POST',
    JSON.stringify({ identifier: 'piloto', password }),
  );
  assert.equal(login.status, 200);
  const cookie = login.headers['set-cookie']?.[0] ?? '';
  for (const flag of ['Secure', 'HttpOnly', 'SameSite=Lax'])
    assert.ok(cookie.includes(flag));
  console.log('Isolated lab image smoke test passed.');
} finally {
  if (lab.exitCode === null) lab.kill('SIGTERM');
  await done;
}

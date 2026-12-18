import { chatGptLinkPath, chatGptResourcePath } from '@sgi/contracts';
import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse,
} from 'node:http';

import {
  issuerMetadataPath,
  resourceMetadataPath,
} from '../chatgpt/protocol.js';
import type { LabSite } from './site.js';

const resource = chatGptResourcePath;
const machineRoutes = new Set([
  'GET /' + issuerMetadataPath,
  'GET /' + resourceMetadataPath,
  'POST ' + resource + '/token',
  'POST ' + resource,
]);
const sessionRoutes = new Set([
  'POST /api/v1/auth/login',
  'GET /api/v1/auth/session',
  'GET /api/v1/auth/csrf',
  'POST /api/v1/auth/logout',
  'GET ' + resource + '/status',
  'POST ' + resource + '/authorize',
]);
const revoke = /^\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/revoke$/u;

type Upstream = 'machine' | 'session';
type Options = {
  expiresAt: number;
  origin: string;
  apiPort: number;
  site?: LabSite;
  hasSession?: (cookies: string) => Promise<boolean>;
};

function route(method: string, url: string): Upstream | null {
  // Match the raw target before any URL parser can normalize slashes or dot segments.
  if (url.includes('?')) return null;
  const path = url;
  if (machineRoutes.has(method + ' ' + path)) return 'machine';
  if (
    sessionRoutes.has(method + ' ' + path) ||
    (method === 'POST' &&
      path.startsWith(resource) &&
      revoke.test(path.slice(resource.length)))
  )
    return 'session';
  return null;
}

const forwarded = {
  machine: [
    'accept',
    'content-type',
    'authorization',
    'mcp-protocol-version',
    'mcp-method',
    'mcp-name',
    'mcp-session-id',
  ],
  session: ['accept', 'content-type', 'cookie', 'origin', 'x-csrf-token'],
};

function headersFor(
  kind: Upstream,
  host: string,
  incoming: IncomingHttpHeaders,
): OutgoingHttpHeaders {
  const headers: OutgoingHttpHeaders = { host };
  for (const name of forwarded[kind]) {
    const value = incoming[name];
    if (typeof value === 'string') headers[name] = value;
  }
  return headers;
}

function finish(res: ServerResponse, status: number) {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, { 'Cache-Control': 'no-store' }).end();
}

// Dedicated entry point for a disposable synthetic lab. The normal API never starts this listener.
export function createLabIngress({
  expiresAt,
  origin,
  apiPort,
  site,
  hasSession,
}: Options) {
  const target = new URL(origin);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now())
    throw new Error('Invalid or expired lab deadline.');
  if (
    target.protocol !== 'https:' ||
    target.origin !== origin ||
    !Number.isInteger(apiPort) ||
    apiPort < 1 ||
    apiPort > 65535
  ) {
    throw new Error('Invalid isolated lab origin or ports.');
  }
  let starts = Date.now();
  let posts = 0;
  let loginPending = false;
  return createServer(
    { requestTimeout: 15000, headersTimeout: 10000 },
    (req, res) => {
      // The wall clock also guards the interval before a delayed timer runs.
      if (Date.now() >= expiresAt) return finish(res, 503);
      const { headers, method = '', url = '' } = req;
      res.setHeader('Cache-Control', 'no-store, no-transform');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Strict-Transport-Security', 'max-age=86400');
      if (headers.host !== target.host) return finish(res, 403);
      if (
        !url.startsWith('/') ||
        url.length > 8192 ||
        /[\\#\s\p{Cc}]/u.test(url)
      )
        return finish(res, 404);
      const kind = route(method, url);
      const path = url.split('?')[0];
      if (
        method === 'GET' &&
        (path === '/account' || path === chatGptLinkPath)
      ) {
        if (headers.authorization !== undefined) return finish(res, 403);
        const session =
          headers.cookie && hasSession
            ? hasSession(headers.cookie)
            : Promise.resolve(false);
        void session
          .then((allowed) => {
            if (Date.now() >= expiresAt) return finish(res, 503);
            if (allowed) {
              if (!site?.(url, res)) finish(res, 404);
              return;
            }
            if (
              headers['sec-fetch-mode'] === 'navigate' &&
              headers.accept?.includes('text/html')
            ) {
              const next = path === chatGptLinkPath ? url : '/account';
              res
                .writeHead(303, {
                  Location: '/login?next=' + encodeURIComponent(next),
                })
                .end();
            } else finish(res, 401);
          })
          .catch(() => finish(res, 503));
        return;
      }
      if (
        !kind &&
        method === 'GET' &&
        headers.authorization === undefined &&
        site?.(url, res)
      )
        return;
      if (!kind) return finish(res, 404);
      if (kind === 'machine') {
        if (
          headers.cookie !== undefined ||
          headers.origin !== undefined ||
          (url !== resource && headers.authorization !== undefined)
        )
          return finish(res, 403);
      } else if (
        headers.authorization !== undefined ||
        (method === 'POST' && headers.origin !== origin) ||
        (headers.origin !== undefined && headers.origin !== origin)
      )
        return finish(res, 403);
      if (method === 'POST') {
        if (Date.now() - starts >= 60000) {
          starts = Date.now();
          posts = 0;
        }
        if (++posts > 120) return finish(res, 429);
      }
      if (
        headers['content-encoding'] !== undefined ||
        headers['transfer-encoding'] !== undefined
      )
        return finish(res, 400);
      const size = Number(headers['content-length'] ?? 0);
      if (size > (method === 'POST' ? 32768 : 0)) return finish(res, 413);
      // Bound expensive Argon2 verification on the single disposable instance.
      if (url === '/api/v1/auth/login') {
        if (loginPending) return finish(res, 429);
        loginPending = true;
        res.once('close', () => {
          loginPending = false;
        });
      }
      forward(req, res, kind, apiPort, target.host, expiresAt);
    },
  );
}

function forward(
  req: IncomingMessage,
  res: ServerResponse,
  kind: Upstream,
  port: number,
  host: string,
  expiresAt: number,
) {
  const headers = headersFor(kind, host, req.headers);
  if (req.headers['content-length'])
    headers['content-length'] = req.headers['content-length'];
  const inner = request(
    {
      hostname: '127.0.0.1',
      port,
      path: req.url,
      method: req.method,
      headers,
      timeout: 15000,
    },
    (upstream) => {
      if (Date.now() >= expiresAt) {
        upstream.destroy();
        return finish(res, 503);
      }
      const output: OutgoingHttpHeaders = {};
      for (const name of [
        'content-type',
        'www-authenticate',
        'mcp-protocol-version',
        'mcp-session-id',
        'pragma',
      ]) {
        const value = upstream.headers[name];
        if (value !== undefined) output[name] = value;
      }
      if (kind === 'session' && upstream.headers['set-cookie'])
        output['set-cookie'] = upstream.headers['set-cookie'];
      res.writeHead(upstream.statusCode ?? 502, output);
      upstream.on('error', () => res.destroy());
      upstream.pipe(res);
    },
  );
  inner.on('timeout', () => inner.destroy());
  inner.on('error', () => finish(res, 502));
  res.on('close', () => inner.destroy());
  req.on('error', () => inner.destroy());
  req.pipe(inner);
}

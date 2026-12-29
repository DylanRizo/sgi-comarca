import { registerAs } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';

import { chatGptProducts } from './chatgpt-products.js';

const developmentDatabaseUrl =
  'postgresql://sgi_dev:sgi_dev_password@localhost:5433/sgi_comarca_dev?schema=public';
const developmentAlexaClientId = 'sgi-alexa-development';
const developmentAlexaClientSecret = Buffer.alloc(32, 0x61).toString(
  'base64url',
);
const approvedAlexaRedirectHosts = new Set([
  'alexa.amazon.co.jp',
  'layla.amazon.com',
  'pitangui.amazon.com',
]);

function parsePort(value: string | undefined): number {
  const port = Number(value ?? '3001');

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('API_PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function parseBoolean(value: string | undefined): boolean {
  return value?.toLowerCase() === 'true';
}

function parseNonNegativeInteger(
  value: string | undefined,
  name: string,
  fallback: number,
): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 16) {
    throw new Error(`${name} must be an integer between 0 and 16.`);
  }
  return parsed;
}

function parseOrigin(value: string, name: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must contain an absolute URL.`);
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      `${name} must be an HTTP(S) origin without credentials, path, query or fragment.`,
    );
  }

  return url.origin;
}

function parseWebOrigins(value: string | undefined): readonly string[] {
  const candidates = (value ?? 'http://localhost:3000')
    .split(',')
    .map((candidate) => candidate.trim())
    .filter(Boolean);
  if (candidates.length === 0) {
    throw new Error('WEB_ORIGINS must contain at least one origin.');
  }
  return Object.freeze([
    ...new Set(
      candidates.map((candidate, index) =>
        parseOrigin(candidate, `WEB_ORIGINS[${index}]`),
      ),
    ),
  ]);
}

function parseHmacSecret(
  encoded: string | undefined,
  nodeEnvironment: string,
  name: string,
  developmentFallback: () => Buffer,
): Buffer {
  if (!encoded) {
    if (nodeEnvironment === 'production') {
      throw new Error(`${name} is required in production.`);
    }
    return developmentFallback();
  }

  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      encoded,
    )
  ) {
    throw new Error(`${name} must be canonical Base64.`);
  }
  const secret = Buffer.from(encoded, 'base64');
  if (secret.length < 32 || secret.toString('base64') !== encoded) {
    throw new Error(`${name} must decode to at least 32 bytes.`);
  }
  return secret;
}

function sessionCookieName(nodeEnvironment: string): string {
  const configured = process.env.SESSION_COOKIE_NAME;
  if (nodeEnvironment === 'production') {
    if (configured && configured !== '__Host-sgi_session') {
      throw new Error(
        'SESSION_COOKIE_NAME must be __Host-sgi_session in production.',
      );
    }
    return '__Host-sgi_session';
  }

  const name = configured ?? 'sgi_session';
  if (
    name.startsWith('__Host-') ||
    !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(name)
  ) {
    throw new Error(
      'SESSION_COOKIE_NAME must be a valid non-__Host cookie name outside production.',
    );
  }
  return name;
}

function databaseUrl(nodeEnvironment: string): string {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  if (nodeEnvironment === 'production') {
    throw new Error('DATABASE_URL is required in production.');
  }

  return developmentDatabaseUrl;
}

function parseAlexaRedirectUris(
  value: string | undefined,
  enabled: boolean,
  nodeEnvironment: string,
): readonly string[] {
  const fallback =
    nodeEnvironment === 'production'
      ? ''
      : 'https://pitangui.amazon.com/api/skill/link/TESTVENDOR';
  const candidates = (value ?? fallback)
    .split(',')
    .map((candidate) => candidate.trim())
    .filter(Boolean);
  if (enabled && candidates.length === 0) {
    throw new Error(
      'ALEXA_OAUTH_REDIRECT_URIS is required when Alexa integration is enabled.',
    );
  }

  return Object.freeze(
    candidates.map((candidate, index) => {
      let url: URL;
      try {
        url = new URL(candidate);
      } catch {
        throw new Error(
          `ALEXA_OAUTH_REDIRECT_URIS[${index}] must be an absolute URL.`,
        );
      }
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !approvedAlexaRedirectHosts.has(url.hostname) ||
        !/^\/api\/skill\/link\/[A-Za-z0-9]+$/u.test(url.pathname)
      ) {
        throw new Error(
          `ALEXA_OAUTH_REDIRECT_URIS[${index}] must be an exact Alexa HTTPS redirect URI.`,
        );
      }
      return url.toString();
    }),
  );
}

function parseAlexaIntegration(nodeEnvironment: string) {
  const enabled = parseBoolean(process.env.ALEXA_INTEGRATION_ENABLED);
  const clientId = (
    process.env.ALEXA_OAUTH_CLIENT_ID ??
    (nodeEnvironment === 'production' ? '' : developmentAlexaClientId)
  ).trim();
  if (enabled && (!clientId || !/^[A-Za-z0-9._:-]{8,160}$/u.test(clientId))) {
    throw new Error(
      'ALEXA_OAUTH_CLIENT_ID must be 8-160 safe characters when Alexa integration is enabled.',
    );
  }

  const clientSecretHash = (
    process.env.ALEXA_OAUTH_CLIENT_SECRET_SHA256 ??
    (nodeEnvironment === 'production'
      ? ''
      : createHash('sha256')
          .update(developmentAlexaClientSecret, 'utf8')
          .digest('hex'))
  ).trim();
  if (enabled && !/^[a-f0-9]{64}$/u.test(clientSecretHash)) {
    throw new Error(
      'ALEXA_OAUTH_CLIENT_SECRET_SHA256 must be a lowercase SHA-256 hash when Alexa integration is enabled.',
    );
  }

  return Object.freeze({
    accessTokenLifetimeSeconds: 60 * 60,
    clientId,
    clientSecretHash,
    enabled,
    queryLimitPerMinute: 30,
    redirectUris: parseAlexaRedirectUris(
      process.env.ALEXA_OAUTH_REDIRECT_URIS,
      enabled,
      nodeEnvironment,
    ),
    refreshTokenLifetimeSeconds: 180 * 24 * 60 * 60,
    refreshTokenReuseGraceSeconds: 60,
    scopes: Object.freeze(['inventory.read', 'sales.read'] as const),
  });
}

/**
 * The daily closing tolerance (DEC-024) and the reopening window (DEC-025) are
 * configurable rather than hard-coded, so they can be adjusted without a code
 * change. Each closing stores the tolerance actually applied, which keeps an
 * old result interpretable after the configuration changes.
 */
function parseClosingTolerance(value: string | undefined): string {
  const candidate = value ?? '0.50';
  if (!/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/u.test(candidate)) {
    throw new Error('CLOSING_TOLERANCE must be a non-negative Decimal(18,2).');
  }
  return candidate;
}

/** Days after the business date during which a closing may still be reopened. */
function parseReopeningWindowDays(value: string | undefined): number {
  const candidate = value ?? '30';
  if (!/^\d{1,4}$/u.test(candidate)) {
    throw new Error('CLOSING_REOPENING_WINDOW_DAYS must be a whole number.');
  }
  return Number(candidate);
}

/**
 * Integration keys (ADR-017 and ADR-024). Disabled unless explicitly enabled per
 * environment; revoking and listing keep working while disabled.
 */
function parseIntegrationKeys() {
  return Object.freeze({
    enabled: parseBoolean(process.env.INTEGRATION_KEYS_ENABLED),
    maxLifetimeDays: 90,
    queryLimitPerMinute: 60,
    marketplaceBotControlEnabled: parseBoolean(
      process.env.MARKETPLACE_BOT_CONTROL_ENABLED,
    ),
  });
}

export const appConfig = registerAs('app', () => {
  const nodeEnvironment = process.env.NODE_ENV ?? 'development';
  const apiOrigin = parseOrigin(
    process.env.API_PUBLIC_URL ?? 'http://localhost:3001',
    'API_PUBLIC_URL',
  );
  const apiUrl = new URL(apiOrigin);
  const trustProxyHops = parseNonNegativeInteger(
    process.env.TRUST_PROXY_HOPS,
    'TRUST_PROXY_HOPS',
    0,
  );
  if (nodeEnvironment === 'production') {
    if (process.env.TRUST_PROXY_HOPS === undefined || trustProxyHops === 0) {
      throw new Error(
        'TRUST_PROXY_HOPS must be an explicit positive integer in production.',
      );
    }
    if (apiUrl.protocol !== 'https:') {
      throw new Error('API_PUBLIC_URL must use HTTPS in production.');
    }
  } else if (
    apiUrl.protocol === 'http:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(apiUrl.hostname)
  ) {
    throw new Error(
      'Insecure development cookies are allowed only on local HTTP.',
    );
  }

  return {
    alexa: parseAlexaIntegration(nodeEnvironment),
    apiPort: parsePort(process.env.API_PORT),
    apiOrigin,
    closingReopeningWindowDays: parseReopeningWindowDays(
      process.env.CLOSING_REOPENING_WINDOW_DAYS,
    ),
    closingTolerance: parseClosingTolerance(process.env.CLOSING_TOLERANCE),
    csrfHmacSecret: parseHmacSecret(
      process.env.AUTH_CSRF_HMAC_SECRET_BASE64,
      nodeEnvironment,
      'AUTH_CSRF_HMAC_SECRET_BASE64',
      () => randomBytes(32),
    ),
    databaseUrl: databaseUrl(nodeEnvironment),
    expectedHost: apiUrl.host.toLowerCase(),
    integrationKeys: parseIntegrationKeys(),
    // ADR-030: assistant keys. The flag alone does not open an unknown target.
    mcpKeysEnabled: parseBoolean(process.env.MCP_KEYS_ENABLED),
    mcpFinanceWriteEnabled: parseBoolean(process.env.MCP_FINANCE_WRITE_ENABLED),
    mcpChatGptEnabled: parseBoolean(process.env.MCP_CHATGPT_ENABLED),
    mcpChatGptStagingWindow: process.env.MCP_CHATGPT_STAGING_WINDOW,
    renderOrigin:
      process.env.RENDER === 'true'
        ? process.env.RENDER_EXTERNAL_URL
        : undefined,
    mcpChatGptProducts: chatGptProducts(process.env.MCP_CHATGPT_PRODUCT_CODES),
    mcpChatGptReaderId:
      process.env.MCP_CHATGPT_READER_ID?.trim().toLowerCase() || null,
    logLevel: process.env.LOG_LEVEL ?? 'info',
    nodeEnvironment,
    originHmacSecret: parseHmacSecret(
      process.env.AUTH_ORIGIN_HMAC_SECRET_BASE64,
      nodeEnvironment,
      'AUTH_ORIGIN_HMAC_SECRET_BASE64',
      () => Buffer.from('sgi-local-origin-hmac-development-only-v1', 'utf8'),
    ),
    secureCookies: apiUrl.protocol === 'https:',
    sessionCookieName: sessionCookieName(nodeEnvironment),
    // Swagger remains intentionally disabled until it has an authenticated gate.
    swaggerEnabled: false,
    swaggerRequested: parseBoolean(process.env.SWAGGER_ENABLED ?? 'false'),
    trustProxyHops,
    webOrigins: parseWebOrigins(
      process.env.WEB_ORIGINS ?? process.env.WEB_ORIGIN,
    ),
  };
});

import { assertLabTarget } from './catalog.js';
import { labDeadline } from './deadline.js';

export function labConfig(env: NodeJS.ProcessEnv) {
  const databaseUrl = env.MCP_LAB_DATABASE_URL ?? '';
  const passwordHash = env.MCP_LAB_READER_HASH ?? '';
  const origin = env.MCP_LAB_ORIGIN ?? '';
  const port = Number(env.PORT);
  const local = /^https:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/u.test(origin);
  // Only the local supervisor can opt in, after it receives the exact HTTPS
  // origin from the temporary tunnel. Never infer the issuer from headers.
  const tunnel =
    env.RENDER === undefined &&
    env.RENDER_EXTERNAL_URL === undefined &&
    env.MCP_LAB_TUNNEL_ORIGIN === origin &&
    /^https:\/\/[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.trycloudflare\.com$/u.test(
      origin,
    );
  const render =
    env.RENDER === 'true' &&
    env.RENDER_EXTERNAL_URL === origin &&
    /^https:\/\/sgi-comarca-mcp-lab(?:-[a-z0-9]{1,16})?\.onrender\.com$/u.test(
      origin,
    );
  if (
    env.MCP_LAB_MODE !== 'synthetic-only' ||
    env.NODE_ENV !== 'test' ||
    (env.MCP_LAB_TUNNEL_ORIGIN !== undefined ? !tunnel : !local && !render) ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    env.DATABASE_URL !== undefined ||
    env.API_PUBLIC_URL !== undefined ||
    env.WEB_ORIGINS !== undefined ||
    env.WEB_ORIGIN !== undefined ||
    env.MCP_LOCAL_CATALOG_KEY_ID !== undefined ||
    env.INTEGRATION_KEYS_ENABLED !== undefined ||
    env.MARKETPLACE_BOT_CONTROL_ENABLED !== undefined ||
    env.ALEXA_INTEGRATION_ENABLED !== undefined
  )
    throw new Error('Expected an isolated synthetic lab process.');
  if (new URL(origin).origin !== origin) throw new Error('Invalid lab origin.');
  assertLabTarget(databaseUrl, passwordHash);
  return {
    expiresAt: labDeadline(env.MCP_LAB_EXPIRES_AT),
    origin,
    databaseUrl,
    passwordHash,
    port,
    bind: render ? '0.0.0.0' : '127.0.0.1',
  };
}

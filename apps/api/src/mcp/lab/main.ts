import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

import { prepareSyntheticCatalog } from './catalog.js';
import { labConfig } from './config.js';
import { createLabIngress } from './ingress.js';
import { loadLabSite } from './site.js';

// Only the dedicated lab command imports this entry point. No imports from
// the operational bootstrap until the isolated environment has been set.
async function serve() {
  const config = labConfig(process.env);
  // This disposable process owns both HTTP listeners. Terminate even pending
  // requests at the cutoff. The container's EXIT trap then stops PostgreSQL.
  setTimeout(() => process.exit(0), config.expiresAt - Date.now()).unref();
  const site = loadLabSite(resolve('apps/web/.next'));
  delete process.env.MCP_LAB_READER_HASH;
  delete process.env.MCP_LAB_DATABASE_URL;
  Object.assign(process.env, {
    DATABASE_URL: config.databaseUrl,
    API_PUBLIC_URL: config.origin,
    WEB_ORIGINS: config.origin,
    AUTH_CSRF_HMAC_SECRET_BASE64: randomBytes(32).toString('base64'),
    AUTH_ORIGIN_HMAC_SECRET_BASE64: randomBytes(32).toString('base64'),
    SESSION_COOKIE_NAME: 'sgi_catalog_lab',
    MCP_CHATGPT_ENABLED: 'true',
    MCP_CHATGPT_PRODUCT_CODES: 'synthetic-all',
    MCP_LOCAL_CATALOG_KEY_ID: '',
    INTEGRATION_KEYS_ENABLED: 'false',
    ALEXA_INTEGRATION_ENABLED: 'false',
    MARKETPLACE_BOT_CONTROL_ENABLED: 'false',
    TRUST_PROXY_HOPS: '0',
    LOG_LEVEL: 'silent',
  });
  // Always bind to the synthetic account created in this process.
  process.env.MCP_CHATGPT_READER_ID = await prepareSyntheticCatalog(
    config.databaseUrl,
    config.passwordHash,
  );
  const { createApplication } = await import('../../bootstrap.js');
  const app = await createApplication();
  await app.listen(0, '127.0.0.1');
  const apiPort = Number(new URL(await app.getUrl()).port);
  const { SessionService } =
    await import('../../auth/application/session.service.js');
  const sessions = app.get(SessionService);
  const server = createLabIngress({
    expiresAt: config.expiresAt,
    origin: config.origin,
    apiPort,
    site,
    async hasSession(cookies) {
      const candidates = cookies
        .split(';')
        .map((pair) => pair.trim())
        .filter((pair) => pair.startsWith('sgi_catalog_lab='));
      if (candidates.length !== 1) return false;
      const token = candidates[0]!.slice('sgi_catalog_lab='.length);
      try {
        await sessions.validateAndRenew(token);
        return true;
      } catch {
        return false;
      }
    },
  });
  await new Promise<void>((ready, failed) => {
    server.once('error', failed).listen(config.port, config.bind, ready);
  });
  const close = () => server.close();
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
  process.stdout.write('Synthetic catalog ready.\n');
}

serve().catch(() => {
  process.stderr.write(
    'Synthetic catalog unavailable. Check the isolated lab configuration and empty schema.\n',
  );
  process.exit(1);
});

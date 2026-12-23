import type { appConfig } from '../config/app.config.js';

// Staging runs Node in production mode, so NODE_ENV cannot tell it apart from a
// future production service. MCP access requires every one of these to match.
const stagingRender = 'https://sgi-comarca-api-staging.onrender.com';
const stagingApi = 'https://api-sgi.lacomarcanic.com';
const neonHost =
  /^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.us-east-1\.aws\.neon\.tech$/u;

export function isNeonHost(host: string): boolean {
  return neonHost.test(host);
}

export function isStagingService(
  config: Pick<
    ReturnType<typeof appConfig>,
    'nodeEnvironment' | 'renderOrigin' | 'apiOrigin'
  >,
): boolean {
  return (
    config.nodeEnvironment === 'production' &&
    config.renderOrigin === stagingRender &&
    config.apiOrigin === stagingApi
  );
}

export function isStagingDatabase(db: URL): boolean {
  const params = db.searchParams;
  return (
    ['postgres:', 'postgresql:'].includes(db.protocol) &&
    isNeonHost(db.hostname) &&
    (!db.port || db.port === '5432') &&
    db.username === 'sgi_staging_owner' &&
    db.pathname === '/sgi_comarca_staging' &&
    !db.hash &&
    params.get('sslmode') === 'verify-full' &&
    [...params].every(
      ([key, value]) =>
        params.getAll(key).length === 1 &&
        (key === 'sslmode' ||
          (key === 'channel_binding' && value === 'require') ||
          (key === 'schema' && value === 'public')),
    )
  );
}

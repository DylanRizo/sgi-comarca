import { z } from 'zod';

import type { appConfig } from '../../config/app.config.js';

const staging = z.strictObject({
  databaseHost: z
    .string()
    .regex(/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.us-east-1\.aws\.neon\.tech$/u),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  catalog: z.literal('available').optional(),
});

// A staging deployment runs Node in production mode. Only the designated
// Render service, origins and pinned staging DB may opt in together.
export const stagingWeb = 'https://sgi.lacomarcanic.com';
const backupWeb = 'https://sgi-comarca-web-staging.onrender.com';

function stagingDatabase(db: URL, host: string) {
  const params = db.searchParams;
  return (
    ['postgres:', 'postgresql:'].includes(db.protocol) &&
    db.hostname === host &&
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

export function pilotWindow(config: ReturnType<typeof appConfig>) {
  const db = URL.parse(config.databaseUrl);
  if (!db) return null;
  const raw = config.mcpChatGptStagingWindow;
  if (raw === undefined) {
    if (
      config.mcpChatGptProducts === 'staging-available' ||
      !['development', 'test'].includes(config.nodeEnvironment) ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(db.hostname) ||
      db.searchParams.has('host') ||
      config.webOrigins.length !== 1
    )
      return null;
    return { startsAt: -Infinity, endsAt: Infinity, staging: false };
  }
  const web = config.webOrigins;
  if (
    config.nodeEnvironment !== 'production' ||
    config.mcpChatGptRenderOrigin !==
      'https://sgi-comarca-api-staging.onrender.com' ||
    config.apiOrigin !== 'https://api-sgi.lacomarcanic.com' ||
    web[0] !== stagingWeb ||
    !(web.length === 1 || (web.length === 2 && web[1] === backupWeb)) ||
    config.mcpLocalKeyId
  )
    return null;
  try {
    const input = staging.parse(JSON.parse(raw));
    const selection = config.mcpChatGptProducts;
    if (input.catalog === 'available') {
      if (selection !== 'staging-available') return null;
    } else if (
      !Array.isArray(selection) ||
      selection.length !== 5 ||
      new Set(selection).size !== 5
    ) {
      return null;
    }
    const startsAt = Date.parse(input.startsAt);
    const endsAt = Date.parse(input.endsAt);
    if (
      !(endsAt > startsAt && endsAt - startsAt <= 3_600_000) ||
      !stagingDatabase(db, input.databaseHost)
    )
      return null;
    return { startsAt, endsAt, staging: true };
  } catch {
    return null;
  }
}

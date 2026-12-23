import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { Request } from 'express';

import { appConfig } from '../config/app.config.js';
import { isStagingDatabase, isStagingService } from './staging-target.js';

const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const localPeers = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * ADR-030. Where assistant keys may be used: this machine with a local
 * database, or the designated staging service. Anything else stays closed.
 */
export function mcpKeyAccess(
  config: ConfigType<typeof appConfig>,
): 'local' | 'staging' | null {
  if (!config.mcpKeysEnabled || !config.integrationKeys.enabled) return null;
  const database = URL.parse(config.databaseUrl);
  if (!database) return null;
  if (isStagingService(config))
    return isStagingDatabase(database) ? 'staging' : null;
  return ['development', 'test'].includes(config.nodeEnvironment) &&
    config.trustProxyHops === 0 &&
    localHosts.has(new URL(config.apiOrigin).hostname) &&
    localHosts.has(database.hostname) &&
    !database.searchParams.has('host')
    ? 'local'
    : null;
}

@Injectable()
export class McpKeyAccessGuard implements CanActivate {
  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const access = mcpKeyAccess(this.config);
    if (
      !access ||
      (access === 'local' && !localPeers.has(req.socket.remoteAddress ?? ''))
    )
      throw new NotFoundException();
    // Terminal clients only: a browser sends Origin or cookies. A local API has
    // no proxy in front, while staging is always behind the Render proxy.
    if (
      req.headers.origin !== undefined ||
      req.headers.cookie !== undefined ||
      (access === 'local' &&
        (req.headers.forwarded !== undefined ||
          req.headers['x-forwarded-for'] !== undefined))
    )
      throw new ForbiddenException();
    return true;
  }
}

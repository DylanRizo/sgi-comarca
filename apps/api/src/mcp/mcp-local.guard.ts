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
import { isUUID } from 'class-validator';

import { appConfig } from '../config/app.config.js';

const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const localPeers = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function localPilotEnabled(
  config: ConfigType<typeof appConfig>,
): boolean {
  if (
    !config.integrationKeys.enabled ||
    !config.mcpLocalKeyId ||
    !isUUID(config.mcpLocalKeyId, '4') ||
    !['development', 'test'].includes(config.nodeEnvironment) ||
    config.trustProxyHops !== 0
  )
    return false;
  const database = URL.parse(config.databaseUrl);
  return (
    localHosts.has(new URL(config.apiOrigin).hostname) &&
    database !== null &&
    localHosts.has(database.hostname) &&
    !database.searchParams.has('host')
  );
}

@Injectable()
export class McpLocalGuard implements CanActivate {
  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (
      !localPilotEnabled(this.config) ||
      !localPeers.has(req.socket.remoteAddress ?? '')
    ) {
      throw new NotFoundException();
    }
    // Only local, non-browser clients. Host is checked by the global OriginGuard.
    if (
      req.headers.origin !== undefined ||
      req.headers.cookie !== undefined ||
      req.headers.forwarded !== undefined ||
      req.headers['x-forwarded-for'] !== undefined
    ) {
      throw new ForbiddenException();
    }
    return true;
  }
}

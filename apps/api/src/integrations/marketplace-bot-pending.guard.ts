import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

import { IntegrationKeyGuard, readBearerKey } from './integration-key.guard.js';
import { MarketplaceBotPulseMemory } from './marketplace-bot-pulse-memory.js';

/**
 * Lets a key through without touching PostgreSQL only when this process
 * authenticated it recently and has nothing new for it. Every other request
 * takes the regular `IntegrationKeyGuard` path.
 */
@Injectable()
export class MarketplaceBotPendingGuard implements CanActivate {
  constructor(
    @Inject(IntegrationKeyGuard)
    private readonly keys: IntegrationKeyGuard,
    @Inject(MarketplaceBotPulseMemory)
    private readonly pulses: MarketplaceBotPulseMemory,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rawKey = readBearerKey(context.switchToHttp().getRequest<Request>());
    if (rawKey && this.pulses.isQuiet(rawKey, new Date())) return true;
    return this.keys.canActivate(context);
  }
}

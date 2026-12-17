import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  chatGptCallback,
  chatGptScope,
  type ChatGptStatus,
} from '@sgi/contracts';
import type { DatabaseClient } from '@sgi/database';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

import type { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { SystemClock } from '../../auth/domain/authentication.ports.js';
import type { AuthenticatedRequestContext } from '../../auth/http/auth-http-context.js';
import { AuthTokenService } from '../../auth/infrastructure/auth-token.service.js';
import type { appConfig } from '../../config/app.config.js';
import {
  IntegrationAuditService,
  type IntegrationAuditAction,
} from '../../integrations/integration-audit.service.js';
import type { AuditRead } from '../catalog-server.js';
import {
  chatGptEndpoints,
  decisionSchema,
  exchangeSchema,
  verifyChatGptClient,
} from './protocol.js';

type Actor = Pick<AuthenticatedRequestContext, 'userId' | 'sessionId'>;
type Grant = Actor & {
  id: string;
  expires: number;
  codeHash: string;
  challenge: string;
  accessHash?: string;
  windowStart: number;
  requests: number;
};

const accessSeconds = 600;
const maxGrants = 100;

// Single-process, ephemeral pilot. A new approval supersedes the owner's previous
// grant. A process restart revokes every grant. Neither cookies nor raw tokens
// are retained. Codes and access tokens are matched against separate fields.
export class ChatGptAccessService {
  private readonly grants = new Map<string, Grant>();
  private readonly tokens = new AuthTokenService();
  private readonly audit = new IntegrationAuditService();
  private readonly endpoints;

  constructor(
    private readonly db: DatabaseClient,
    config: ReturnType<typeof appConfig>,
    private readonly permissions: Pick<
      EffectivePermissionsService,
      'hasPermission'
    >,
    private readonly verifyClient = verifyChatGptClient,
    private readonly clock = new SystemClock(),
  ) {
    this.endpoints = chatGptEndpoints(config);
  }

  discovery() {
    if (!this.endpoints) throw new NotFoundException();
    return this.endpoints;
  }

  private now() {
    return this.clock.now().getTime();
  }

  private active() {
    const now = this.now();
    for (const [owner, grant] of this.grants) {
      if (grant.expires <= now) this.grants.delete(owner);
    }
    return this.grants;
  }

  private async validActor(actor: Actor) {
    const now = this.clock.now();
    const session = await this.db.session.findFirst({
      where: {
        id: actor.sessionId,
        userId: actor.userId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
        user: { status: 'ACTIVE' },
      },
      select: { id: true },
    });
    return (
      Boolean(session) &&
      this.permissions.hasPermission(actor.userId, 'inventory.read')
    );
  }

  private async validGrant(grant: Grant) {
    const valid = await this.validActor(grant);
    if (this.active().get(grant.userId) !== grant) return false;
    if (!valid) this.grants.delete(grant.userId);
    return valid;
  }

  private record(
    grant: Pick<Grant, 'id' | 'userId'>,
    action: IntegrationAuditAction,
    metadata?: Record<string, string | number>,
  ) {
    return this.db.$transaction((transaction) =>
      this.audit.record(transaction, {
        action,
        actorUserId: grant.userId,
        entityId: grant.id,
        occurredAt: this.clock.now(),
        metadata: { client: 'ChatGPT', ...metadata },
      }),
    );
  }

  async status(userId: string): Promise<ChatGptStatus> {
    if (!this.endpoints) return { enabled: false, connection: null };
    const grant = this.active().get(userId);
    if (!grant || !(await this.validGrant(grant)))
      return { enabled: true, connection: null };
    return {
      enabled: true,
      connection: {
        id: grant.id,
        phase: grant.accessHash ? 'connected' : 'pending',
        expiresAt: new Date(grant.expires).toISOString(),
      },
    };
  }

  async decide(actor: Actor, input: unknown) {
    const endpoints = this.discovery();
    const parsed = decisionSchema.safeParse(input);
    if (!parsed.success || parsed.data.resource !== endpoints.resource)
      throw new BadRequestException();
    const decision = parsed.data;
    const redirect = new URL(chatGptCallback);
    redirect.searchParams.set('state', decision.state);
    redirect.searchParams.set('iss', endpoints.authorizationServer.issuer);
    const id = randomUUID();
    if (!decision.approved) {
      await this.record(
        { id, userId: actor.userId },
        'INTEGRATION_CHATGPT_DENIED',
      );
      redirect.searchParams.set('error', 'access_denied');
      return { redirectUrl: redirect.href };
    }
    if (!(await this.verifyClient())) throw new ServiceUnavailableException();
    if (!(await this.validActor(actor))) throw new ForbiddenException();
    if (this.active().size >= maxGrants && !this.grants.has(actor.userId))
      throw new ServiceUnavailableException();
    const code = this.tokens.generate();
    const grant: Grant = {
      id,
      userId: actor.userId,
      sessionId: actor.sessionId,
      codeHash: code.tokenHash,
      challenge: decision.code_challenge,
      expires: this.now() + 60_000,
      windowStart: this.now(),
      requests: 0,
    };
    await this.record(grant, 'INTEGRATION_CHATGPT_APPROVED');
    this.grants.set(actor.userId, grant);
    redirect.searchParams.set('code', code.secret.revealOnce());
    return { redirectUrl: redirect.href };
  }

  async revoke(userId: string, id: string) {
    this.discovery();
    const grant = this.active().get(userId);
    if (!grant || grant.id !== id) return;
    this.grants.delete(userId);
    await this.record(grant, 'INTEGRATION_CHATGPT_REVOKED');
  }

  async exchange(input: unknown) {
    const endpoints = this.discovery();
    const parsed = exchangeSchema.safeParse(input);
    if (!parsed.success) return { error: 'invalid_request' } as const;
    const form = parsed.data;
    if (form.resource !== endpoints.resource)
      return { error: 'invalid_target' } as const;
    const hash = this.tokens.hashValidatedToken(form.code);
    const grant = [...this.active().values()].find(
      (candidate) => candidate.codeHash === hash,
    );
    const challenge = createHash('sha256')
      .update(form.code_verifier, 'ascii')
      .digest();
    if (
      !grant ||
      !timingSafeEqual(challenge, Buffer.from(grant.challenge, 'base64url'))
    )
      return { error: 'invalid_grant' } as const;
    // Consume synchronously before the first await, even under concurrent exchanges.
    if (grant.accessHash || grant.codeHash === '')
      return { error: 'invalid_grant' } as const;
    grant.codeHash = '';
    if (!(await this.validGrant(grant)))
      return { error: 'invalid_grant' } as const;
    await this.record(grant, 'INTEGRATION_CHATGPT_CONNECTED');
    if (this.active().get(grant.userId) !== grant)
      return { error: 'invalid_grant' } as const;
    const access = this.tokens.generate();
    grant.accessHash = access.tokenHash;
    grant.expires = this.now() + accessSeconds * 1000;
    return {
      access_token: access.secret.revealOnce(),
      token_type: 'Bearer',
      expires_in: accessSeconds,
      scope: chatGptScope,
    } as const;
  }

  async authenticate(header: string | undefined): Promise<AuditRead> {
    this.discovery();
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/iu.exec(header ?? '')?.[1];
    const hash = token && this.tokens.hashValidatedToken(token);
    const grant =
      hash &&
      [...this.active().values()].find(
        (candidate) => candidate.accessHash === hash,
      );
    if (!grant) throw new UnauthorizedException();
    const now = this.now();
    if (now - grant.windowStart >= 60_000) {
      grant.windowStart = now;
      grant.requests = 0;
    }
    if (++grant.requests > 60)
      throw new HttpException('Rate limit exceeded.', 429);
    if (!(await this.validGrant(grant))) throw new UnauthorizedException();
    return async (tool, page, itemCount) => {
      if (!(await this.validGrant(grant))) throw new UnauthorizedException();
      await this.record(grant, 'INTEGRATION_MCP_CATALOG_READ', {
        tool,
        page,
        itemCount,
      });
      if (this.active().get(grant.userId) !== grant)
        throw new UnauthorizedException();
    };
  }
}

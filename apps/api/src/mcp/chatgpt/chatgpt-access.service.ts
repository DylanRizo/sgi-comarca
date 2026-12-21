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
import { stagingWeb } from './pilot-window.js';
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

// Single-process, ephemeral pilot. A new approval supersedes the owner's previous
// grant. A process restart revokes every grant. Neither cookies nor raw tokens
// are retained. Codes and access tokens are matched against separate fields.
export class ChatGptAccessService {
  private readonly grants = new Map<string, Grant>();
  private readonly tokens = new AuthTokenService();
  private readonly audit = new IntegrationAuditService();
  private readonly endpoints;
  private readonly readerId: string | null;
  private readonly products: ReturnType<typeof appConfig>['mcpChatGptProducts'];

  constructor(
    private readonly db: DatabaseClient,
    config: ReturnType<typeof appConfig>,
    private readonly permissions: Pick<
      EffectivePermissionsService,
      'listPermissions'
    >,
    private readonly verifyClient = verifyChatGptClient,
    private readonly clock = new SystemClock(),
  ) {
    this.endpoints = chatGptEndpoints(config);
    this.readerId = config.mcpChatGptReaderId;
    this.products = config.mcpChatGptProducts;
  }

  discovery() {
    if (!this.endpoints || !this.isOpen()) throw new NotFoundException();
    return this.endpoints;
  }

  private isOpen() {
    const window = this.endpoints?.window;
    const now = this.now();
    if (window && now >= window.startsAt && now < window.endsAt) return true;
    this.grants.clear();
    return false;
  }

  private now() {
    return this.clock.now().getTime();
  }

  private active() {
    if (!this.isOpen()) return this.grants;
    const now = this.now();
    for (const [owner, grant] of this.grants) {
      if (grant.expires <= now) this.grants.delete(owner);
    }
    return this.grants;
  }

  // The configured identity is a restriction, never a permission grant.
  // A broader role or direct grant disqualifies even the selected reader.
  private async eligibleReader(userId: string) {
    if (userId !== this.readerId) return false;
    const effective = await this.permissions.listPermissions(userId);
    return effective.length === 1 && effective[0] === 'inventory.read';
  }

  private async validActor(actor: Actor) {
    if (actor.userId !== this.readerId) return false;
    const now = this.clock.now();
    const session = await this.db.session.findFirst({
      where: {
        id: actor.sessionId,
        userId: actor.userId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
        user: {
          status: 'ACTIVE',
          passwordCredential: { is: { revokedAt: null } },
        },
      },
      select: { id: true },
    });
    return Boolean(session) && this.eligibleReader(actor.userId);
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
    if (!this.isOpen() || userId !== this.readerId)
      return { enabled: false, connection: null };
    const grant = this.active().get(userId);
    const scope =
      this.products === 'staging-available'
        ? { availableCatalog: true as const }
        : {};
    if (!grant || !(await this.validGrant(grant))) {
      if (!(await this.eligibleReader(userId)))
        return { enabled: false, connection: null };
      return { enabled: true, ...scope, connection: null };
    }
    return {
      enabled: true,
      ...scope,
      connection: {
        id: grant.id,
        phase: grant.accessHash ? 'connected' : 'pending',
        expiresAt: new Date(grant.expires).toISOString(),
      },
    };
  }

  async decide(actor: Actor, input: unknown, origin?: string) {
    const endpoints = this.discovery();
    if (endpoints.window.staging && origin !== stagingWeb)
      throw new ForbiddenException();
    if (actor.userId !== this.readerId) throw new ForbiddenException();
    const parsed = decisionSchema.safeParse(input);
    if (!parsed.success || parsed.data.resource !== endpoints.resource)
      throw new BadRequestException();
    const decision = parsed.data;
    if (
      decision.approved &&
      (decision.availableCatalog === true) !==
        (this.products === 'staging-available')
    )
      throw new ForbiddenException();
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
    if (!(await this.validActor(actor))) throw new ForbiddenException();
    if (!(await this.verifyClient())) throw new ServiceUnavailableException();
    const code = this.tokens.generate();
    const grant: Grant = {
      id,
      userId: actor.userId,
      sessionId: actor.sessionId,
      codeHash: code.tokenHash,
      challenge: decision.code_challenge,
      expires: Math.min(this.now() + 60_000, endpoints.window.endsAt),
      windowStart: this.now(),
      requests: 0,
    };
    await this.record(grant, 'INTEGRATION_CHATGPT_APPROVED');
    if (!this.isOpen() || this.now() >= grant.expires)
      throw new ForbiddenException();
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
    const now = this.now();
    const seconds = Math.min(
      accessSeconds,
      Math.floor((endpoints.window.endsAt - now) / 1000),
    );
    if (seconds < 1) {
      this.grants.delete(grant.userId);
      return { error: 'invalid_grant' } as const;
    }
    const access = this.tokens.generate();
    grant.accessHash = access.tokenHash;
    grant.expires = now + seconds * 1000;
    return {
      access_token: access.secret.revealOnce(),
      token_type: 'Bearer',
      expires_in: seconds,
      scope: chatGptScope,
    } as const;
  }

  async authenticate(header: string | undefined) {
    this.discovery();
    if (!this.products) throw new NotFoundException();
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
    const audit: AuditRead = async (tool, page, itemCount) => {
      if (!(await this.validGrant(grant))) throw new UnauthorizedException();
      await this.record(grant, 'INTEGRATION_MCP_CATALOG_READ', {
        tool,
        page,
        itemCount,
      });
      if (this.active().get(grant.userId) !== grant)
        throw new UnauthorizedException();
    };
    return { audit, products: this.products };
  }
}

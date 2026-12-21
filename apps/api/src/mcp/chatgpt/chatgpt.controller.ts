import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  VERSION_NEUTRAL,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { ExternalBearerRoute } from '../../auth/decorators/external-bearer-route.decorator.js';
import { PublicRoute } from '../../auth/decorators/public-route.decorator.js';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator.js';
import { ServerToServerRoute } from '../../auth/decorators/server-to-server-route.decorator.js';
import type { AuthenticatedRequestContext } from '../../auth/http/auth-http-context.js';
import { readSuccess } from '../../common/read-http.js';
import { IntegrationCatalogService } from '../../integrations/integration-catalog.service.js';
import { serveCatalog } from '../mcp.controller.js';
import { ChatGptAccessService } from './chatgpt-access.service.js';
import { issuerMetadataPath, resourceMetadataPath } from './protocol.js';

@Controller({ version: VERSION_NEUTRAL })
export class ChatGptDiscoveryController {
  constructor(
    @Inject(ChatGptAccessService) private readonly access: ChatGptAccessService,
  ) {}

  @PublicRoute()
  @Get(resourceMetadataPath)
  @Header('Cache-Control', 'no-store')
  resource() {
    return this.access.discovery().protectedResource;
  }

  @PublicRoute()
  @Get(issuerMetadataPath)
  @Header('Cache-Control', 'no-store')
  issuer() {
    return this.access.discovery().authorizationServer;
  }
}

@Controller({ path: 'mcp/chatgpt', version: '1' })
export class ChatGptController {
  constructor(
    @Inject(ChatGptAccessService) private readonly access: ChatGptAccessService,
    @Inject(IntegrationCatalogService)
    private readonly catalog: IntegrationCatalogService,
  ) {}

  @Get('status')
  async status(
    @CurrentUser() actor: AuthenticatedRequestContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return readSuccess(await this.access.status(actor.userId), req, res);
  }

  @Post('authorize')
  @HttpCode(200)
  @RequirePermission('inventory.read')
  async authorize(
    @CurrentUser() actor: AuthenticatedRequestContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return readSuccess(
      await this.access.decide(actor, req.body, req.headers.origin),
      req,
      res,
    );
  }

  @Post(':id/revoke')
  @HttpCode(204)
  async revoke(
    @CurrentUser() actor: AuthenticatedRequestContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    await this.access.revoke(actor.userId, id);
  }

  @Post('token')
  @PublicRoute()
  @ServerToServerRoute()
  async token(@Req() req: Request, @Res() res: Response) {
    this.access.discovery();
    res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
    if (
      !req.is('application/x-www-form-urlencoded') ||
      req.headers.authorization !== undefined ||
      req.headers.origin !== undefined ||
      req.headers.cookie !== undefined ||
      req.originalUrl.includes('?')
    ) {
      res.status(400).json({ error: 'invalid_request' });
      return;
    }
    const result = await this.access.exchange(req.body);
    res.status('error' in result ? 400 : 200).json(result);
  }

  @Post()
  @ExternalBearerRoute()
  @ServerToServerRoute()
  async catalogRequest(@Req() req: Request, @Res() res: Response) {
    const { challenge } = this.access.discovery();
    res.set('Cache-Control', 'no-store');
    if (
      req.headers.origin !== undefined ||
      req.headers.cookie !== undefined ||
      req.originalUrl.includes('?')
    )
      throw new ForbiddenException();
    try {
      const { audit, products } = await this.access.authenticate(
        req.header('authorization'),
      );
      await serveCatalog(req, res, this.catalog, audit, { products });
    } catch (error) {
      if (error instanceof UnauthorizedException)
        res.set('WWW-Authenticate', challenge);
      throw error;
    }
  }
}

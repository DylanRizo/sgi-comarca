import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import {
  All,
  BadRequestException,
  Controller,
  Inject,
  MethodNotAllowedException,
  Post,
  Req,
  Res,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { ExternalBearerRoute } from '../auth/decorators/external-bearer-route.decorator.js';
import { ServerToServerRoute } from '../auth/decorators/server-to-server-route.decorator.js';
import { CurrentIntegrationKey } from '../integrations/current-integration-key.decorator.js';
import { IntegrationCatalogService } from '../integrations/integration-catalog.service.js';
import {
  IntegrationKeyGuard,
  RequireIntegrationKeyScope,
} from '../integrations/integration-key.guard.js';
import {
  IntegrationKeyService,
  type ValidIntegrationKey,
} from '../integrations/integration-key.service.js';
import {
  createCatalogServer,
  type AuditRead,
  type CatalogAccess,
} from './catalog-server.js';
import { McpKeyAccessGuard } from './mcp-key-access.guard.js';

@Controller({ path: 'mcp', version: '1' })
@ExternalBearerRoute()
@ServerToServerRoute()
@RequireIntegrationKeyScope('mcp.catalog.read')
@UseGuards(McpKeyAccessGuard, IntegrationKeyGuard)
export class McpController {
  constructor(
    @Inject(IntegrationCatalogService)
    private readonly catalog: IntegrationCatalogService,
    @Inject(IntegrationKeyService) private readonly keys: IntegrationKeyService,
  ) {}

  @Post()
  async dispatch(
    @CurrentIntegrationKey() key: ValidIntegrationKey,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    return serveCatalog(
      request,
      response,
      this.catalog,
      (tool, page, count) =>
        this.keys.recordCatalogRead(key, page, count, tool),
      'key',
    );
  }

  // The server is stateless. Streamable HTTP clients probe GET for an event
  // stream and read 405 as "not offered", while a 404 can fail the connection.
  @All()
  notOffered(@Res({ passthrough: true }) response: Response): never {
    response.set('Allow', 'POST');
    throw new MethodNotAllowedException();
  }
}

export async function serveCatalog(
  request: Request,
  response: Response,
  catalog: IntegrationCatalogService,
  audit: AuditRead,
  authorization: CatalogAccess,
) {
  if (!request.is('application/json'))
    throw new UnsupportedMediaTypeException();
  const body: unknown = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException();
  }
  // Never share an MCP server, pending result or identity across HTTP requests.
  const handler = createMcpHandler(() =>
    createCatalogServer(catalog, audit, authorization),
  );
  try {
    await toNodeHandler({
      async fetch(incoming, options) {
        const result = await handler.fetch(incoming, options);
        // Set this after the SDK chooses JSON or SSE, before Node writes headers.
        result.headers.set('Cache-Control', 'no-store, no-transform');
        return result;
      },
    })(request, response, body);
  } finally {
    await handler.close();
  }
}

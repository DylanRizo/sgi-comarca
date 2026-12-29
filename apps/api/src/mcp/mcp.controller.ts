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
import type { ConfigType } from '@nestjs/config';
import type { Request, Response } from 'express';

import { RestockReadService } from '../analytics/restock-read.service.js';
import { EffectivePermissionsService } from '../auth/application/effective-permissions.service.js';
import { ExternalBearerRoute } from '../auth/decorators/external-bearer-route.decorator.js';
import { ServerToServerRoute } from '../auth/decorators/server-to-server-route.decorator.js';
import { appConfig } from '../config/app.config.js';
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
import { McpFinanceLedger } from './finance-ledger.js';
import { McpFinanceReader, type FinanceReads } from './finance-reader.js';
import { McpKeyAccessGuard } from './mcp-key-access.guard.js';

@Controller({ path: 'mcp', version: '1' })
@ExternalBearerRoute()
@ServerToServerRoute()
@RequireIntegrationKeyScope(
  'mcp.catalog.read',
  'mcp.finance.read',
  'mcp.finance.write',
)
@UseGuards(McpKeyAccessGuard, IntegrationKeyGuard)
export class McpController {
  constructor(
    @Inject(IntegrationCatalogService)
    private readonly catalog: IntegrationCatalogService,
    @Inject(IntegrationKeyService) private readonly keys: IntegrationKeyService,
    @Inject(RestockReadService) private readonly restock: RestockReadService,
    @Inject(EffectivePermissionsService)
    private readonly permissions: EffectivePermissionsService,
    @Inject(McpFinanceReader) private readonly finance: McpFinanceReader,
    @Inject(McpFinanceLedger) private readonly ledger: McpFinanceLedger,
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  @Post()
  async dispatch(
    @CurrentIntegrationKey() key: ValidIntegrationKey,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const may = (permission: string) =>
      this.permissions.hasPermission(key.ownerUserId, permission);
    // Permissions are read again on every request, so a DENY removes a tool at once.
    let finance: FinanceReads | undefined;
    const records = key.scopes.includes('mcp.finance.write');
    if (records || key.scopes.includes('mcp.finance.read')) {
      const [sales, treasury, closings] = await Promise.all([
        may('sales.read'),
        may('treasury.read'),
        may('closings.read'),
      ]);
      finance = this.finance.forOwner({ sales, treasury, closings });
    }
    return serveCatalog(
      request,
      response,
      this.catalog,
      (tool, page, count, preview) =>
        this.keys.recordCatalogRead(key, page, count, tool, preview),
      'key',
      {
        // Units sold are sales data, so they also need the owner's permission.
        restock: async (input) =>
          this.restock.list(input, await may('sales.read')),
        finance,
        // The guard already required every permission of this key.
        ledger: records
          ? this.ledger.forKey(key, this.config.mcpFinanceWriteEnabled)
          : undefined,
      },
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
  extras?: Parameters<typeof createCatalogServer>[3],
) {
  if (!request.is('application/json'))
    throw new UnsupportedMediaTypeException();
  const body: unknown = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException();
  }
  // Never share an MCP server, pending result or identity across HTTP requests.
  const handler = createMcpHandler(() =>
    createCatalogServer(catalog, audit, authorization, extras),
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

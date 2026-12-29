import { Module } from '@nestjs/common';

import { AnalyticsModule } from '../analytics/analytics.module.js';
import { AnalyticsReadService } from '../analytics/analytics-read.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { EffectivePermissionsService } from '../auth/application/effective-permissions.service.js';
import { appConfig } from '../config/app.config.js';
import { DatabaseService } from '../database/database.service.js';
import { CreateFinancialEntryService } from '../finances/create-financial-entry.service.js';
import { FinanceReadService } from '../finances/finance-read.service.js';
import { FinancesModule } from '../finances/finances.module.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { TreasuryModule } from '../treasury/treasury.module.js';
import { TreasuryService } from '../treasury/treasury.service.js';
import { ChatGptAccessService } from './chatgpt/chatgpt-access.service.js';
import {
  ChatGptController,
  ChatGptDiscoveryController,
} from './chatgpt/chatgpt.controller.js';
import { McpFinanceLedger } from './finance-ledger.js';
import { McpFinanceReader } from './finance-reader.js';
import { McpController } from './mcp.controller.js';
import { McpOperationsReadService } from './operations-read.service.js';
import { McpKeyAccessGuard } from './mcp-key-access.guard.js';

@Module({
  imports: [
    AnalyticsModule,
    AuthModule,
    FinancesModule,
    IntegrationsModule,
    TreasuryModule,
  ],
  controllers: [McpController, ChatGptDiscoveryController, ChatGptController],
  providers: [
    McpKeyAccessGuard,
    {
      provide: McpOperationsReadService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        database.instantiateProvider(
          (client) => new McpOperationsReadService(client),
        ),
    },
    {
      provide: McpFinanceReader,
      inject: [
        FinanceReadService,
        AnalyticsReadService,
        TreasuryService,
        McpOperationsReadService,
      ],
      useFactory: (
        finances: FinanceReadService,
        analytics: AnalyticsReadService,
        treasury: TreasuryService,
        operations: McpOperationsReadService,
      ) => new McpFinanceReader(finances, analytics, treasury, operations),
    },
    {
      provide: McpFinanceLedger,
      inject: [
        DatabaseService,
        TreasuryService,
        CreateFinancialEntryService,
        FinanceReadService,
      ],
      useFactory: (
        database: DatabaseService,
        treasury: TreasuryService,
        entries: CreateFinancialEntryService,
        finances: FinanceReadService,
      ) =>
        database.instantiateProvider(
          (client) => new McpFinanceLedger(client, treasury, entries, finances),
        ),
    },
    {
      provide: ChatGptAccessService,
      inject: [DatabaseService, appConfig.KEY, EffectivePermissionsService],
      useFactory: (
        database: DatabaseService,
        config: ReturnType<typeof appConfig>,
        permissions: EffectivePermissionsService,
      ) =>
        database.instantiateProvider(
          (client) => new ChatGptAccessService(client, config, permissions),
        ),
    },
  ],
})
export class McpModule {}

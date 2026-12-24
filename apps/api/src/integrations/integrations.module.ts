import { Module } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';

import { AuthModule } from '../auth/auth.module.js';
import { EffectivePermissionsService } from '../auth/application/effective-permissions.service.js';
import { appConfig } from '../config/app.config.js';
import { DatabaseService } from '../database/database.service.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { InventoryReadService } from '../inventory/inventory-read.service.js';
import { IntegrationCatalogController } from './integration-catalog.controller.js';
import { IntegrationCatalogService } from './integration-catalog.service.js';
import { IntegrationKeyGuard } from './integration-key.guard.js';
import { IntegrationKeyService } from './integration-key.service.js';
import { IntegrationKeysController } from './integration-keys.controller.js';
import { MarketplaceBotController } from './marketplace-bot.controller.js';
import { MarketplaceBotPendingGuard } from './marketplace-bot-pending.guard.js';
import { MarketplaceBotPulseMemory } from './marketplace-bot-pulse-memory.js';
import { MarketplaceBotService } from './marketplace-bot.service.js';
import {
  MarketplaceBotPendingController,
  MarketplaceBotSyncController,
} from './marketplace-bot-sync.controller.js';

@Module({
  imports: [AuthModule, InventoryModule],
  controllers: [
    IntegrationCatalogController,
    IntegrationKeysController,
    MarketplaceBotSyncController,
    MarketplaceBotPendingController,
    MarketplaceBotController,
  ],
  providers: [
    {
      provide: MarketplaceBotPulseMemory,
      useFactory: () => new MarketplaceBotPulseMemory(),
    },
    {
      provide: IntegrationKeyService,
      inject: [DatabaseService, appConfig.KEY, EffectivePermissionsService],
      useFactory: (
        database: DatabaseService,
        configuration: ConfigType<typeof appConfig>,
        permissions: EffectivePermissionsService,
      ) =>
        database.instantiateProvider(
          (client) =>
            new IntegrationKeyService(client, configuration, permissions),
        ),
    },
    {
      provide: MarketplaceBotService,
      inject: [
        DatabaseService,
        EffectivePermissionsService,
        appConfig.KEY,
        MarketplaceBotPulseMemory,
      ],
      useFactory: (
        database: DatabaseService,
        permissions: EffectivePermissionsService,
        configuration: ConfigType<typeof appConfig>,
        pulses: MarketplaceBotPulseMemory,
      ) =>
        database.instantiateProvider(
          (client) =>
            new MarketplaceBotService(
              client,
              permissions,
              configuration.integrationKeys.enabled &&
                configuration.integrationKeys.marketplaceBotControlEnabled,
              pulses,
            ),
        ),
    },
    {
      provide: IntegrationCatalogService,
      inject: [InventoryReadService],
      useFactory: (inventory: InventoryReadService) =>
        new IntegrationCatalogService(inventory),
    },
    IntegrationKeyGuard,
    MarketplaceBotPendingGuard,
  ],
  exports: [
    IntegrationKeyService,
    IntegrationCatalogService,
    IntegrationKeyGuard,
  ],
})
export class IntegrationsModule {}

import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { EffectivePermissionsService } from '../auth/application/effective-permissions.service.js';
import { appConfig } from '../config/app.config.js';
import { DatabaseService } from '../database/database.service.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { ChatGptAccessService } from './chatgpt/chatgpt-access.service.js';
import {
  ChatGptController,
  ChatGptDiscoveryController,
} from './chatgpt/chatgpt.controller.js';
import { McpController } from './mcp.controller.js';
import { McpLocalGuard } from './mcp-local.guard.js';

@Module({
  imports: [AuthModule, IntegrationsModule],
  controllers: [McpController, ChatGptDiscoveryController, ChatGptController],
  providers: [
    McpLocalGuard,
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

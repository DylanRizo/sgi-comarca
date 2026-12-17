import { Module } from '@nestjs/common';

import { DatabaseService } from '../database/database.service.js';
import { CrmCustomerCommandService } from './application/crm-customer-command.service.js';
import { CrmCustomerReadService } from './application/crm-customer-read.service.js';
import { CrmController } from './http/crm.controller.js';

/**
 * ADR-027. The application services are exported so other modules (for
 * example the MCP server of ADR-026) reuse them with `CrmActor.via = 'MCP'`
 * instead of reading or writing `crm_*` tables.
 */
@Module({
  controllers: [CrmController],
  providers: [
    {
      provide: CrmCustomerReadService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        database.instantiateProvider(
          (client) => new CrmCustomerReadService(client),
        ),
    },
    {
      provide: CrmCustomerCommandService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        database.instantiateProvider(
          (client) => new CrmCustomerCommandService(client),
        ),
    },
  ],
  exports: [CrmCustomerCommandService, CrmCustomerReadService],
})
export class CrmModule {}

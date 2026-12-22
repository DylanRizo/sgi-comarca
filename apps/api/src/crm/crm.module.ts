import { Module } from '@nestjs/common';

import { DatabaseService } from '../database/database.service.js';
import { CrmAnalyticsService } from './application/crm-analytics.service.js';
import { CrmCustomerCommandService } from './application/crm-customer-command.service.js';
import { CrmCustomerReadService } from './application/crm-customer-read.service.js';
import { CrmFollowUpService } from './application/crm-follow-up.service.js';
import { CrmInteractionService } from './application/crm-interaction.service.js';
import { CrmInterestService } from './application/crm-interest.service.js';
import { CrmOpportunityCommandService } from './application/crm-opportunity-command.service.js';
import { CrmPipelineReadService } from './application/crm-pipeline-read.service.js';
import { CrmSaleLinkService } from './application/crm-sale-link.service.js';
import { CrmSegmentService } from './application/crm-segment.service.js';
import { CrmController } from './http/crm.controller.js';
import { CrmInsightsController } from './http/crm-insights.controller.js';
import { CrmPipelineController } from './http/crm-pipeline.controller.js';
import { CrmSalesController } from './http/crm-sales.controller.js';

/**
 * ADR-027. The application services are exported so other modules (for
 * example the MCP server of ADR-026) reuse them with `CrmActor.via = 'MCP'`
 * instead of reading or writing `crm_*` tables.
 */
@Module({
  controllers: [
    CrmController,
    CrmPipelineController,
    CrmSalesController,
    CrmInsightsController,
  ],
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
    ...[
      CrmPipelineReadService,
      CrmOpportunityCommandService,
      CrmInteractionService,
      CrmFollowUpService,
      CrmSaleLinkService,
      CrmInterestService,
      CrmSegmentService,
      CrmAnalyticsService,
    ].map((service) => ({
      provide: service,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        database.instantiateProvider((client) => new service(client)),
    })),
  ],
  exports: [
    CrmCustomerCommandService,
    CrmCustomerReadService,
    CrmPipelineReadService,
    CrmOpportunityCommandService,
    CrmInteractionService,
    CrmFollowUpService,
    CrmSaleLinkService,
    CrmInterestService,
    CrmSegmentService,
    CrmAnalyticsService,
  ],
})
export class CrmModule {}

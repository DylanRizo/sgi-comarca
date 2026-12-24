import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { DatabaseService } from '../database/database.service.js';
import { AnalyticsReadService } from './analytics-read.service.js';
import { AnalyticsController } from './analytics.controller.js';
import { RestockReadService } from './restock-read.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AnalyticsController],
  providers: [
    {
      provide: AnalyticsReadService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        database.instantiateProvider(
          (client) => new AnalyticsReadService(client),
        ),
    },
    {
      provide: RestockReadService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        database.instantiateProvider(
          (client) => new RestockReadService(client),
        ),
    },
  ],
  exports: [AnalyticsReadService, RestockReadService],
})
export class AnalyticsModule {}

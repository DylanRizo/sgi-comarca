import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  ValidationPipe,
} from '@nestjs/common';
import type {
  ApiSuccess,
  CrmActor,
  CrmAnalytics,
  CrmSegmentFilters,
  CrmSegmentView,
} from '@sgi/contracts';
import type { Request, Response } from 'express';

import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator.js';
import type { AuthenticatedRequestContext } from '../../auth/http/auth-http-context.js';
import { readSuccess } from '../../common/read-http.js';
import { CrmAnalyticsService } from '../application/crm-analytics.service.js';
import { CrmSegmentService } from '../application/crm-segment.service.js';
import { mapCrmError } from './crm-http.exception.js';
// DTO values must remain runtime imports so Nest emits validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  ArchiveCrmSegmentDto,
  CreateCrmSegmentDto,
  CrmAnalyticsQueryDto,
  CrmSegmentQueryDto,
  UpdateCrmSegmentDto,
} from './crm-insights.dto.js';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CrmIdParamDto } from './crm-pipeline.dto.js';

function queryPipe(expectedType: new () => object): ValidationPipe {
  return new ValidationPipe({
    expectedType,
    forbidNonWhitelisted: true,
    transform: true,
    whitelist: true,
  });
}

function webActor(current: AuthenticatedRequestContext): CrmActor {
  return { userId: current.userId, via: 'WEB' };
}

/**
 * Thin HTTP adapter for ADR-027 CRM-4: saved segments, their CSV export and
 * commercial analytics. The services revalidate every permission.
 */
@Controller({ path: 'crm', version: '1' })
@RequirePermission('crm.read')
export class CrmInsightsController {
  constructor(
    @Inject(CrmSegmentService)
    private readonly segments: CrmSegmentService,
    @Inject(CrmAnalyticsService)
    private readonly analytics: CrmAnalyticsService,
  ) {}

  private async respond<T>(
    work: () => Promise<T>,
    request: Request,
    response: Response,
  ): Promise<ApiSuccess<T>> {
    try {
      return readSuccess(await work(), request, response);
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Get('segments')
  listSegments(
    @Query(queryPipe(CrmSegmentQueryDto)) query: CrmSegmentQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSegmentView[]>> {
    return this.respond(
      () => this.segments.list(webActor(current), query),
      request,
      response,
    );
  }

  @Get('segments/:id')
  segment(
    @Param() params: CrmIdParamDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSegmentView>> {
    return this.respond(
      () => this.segments.get(webActor(current), params.id),
      request,
      response,
    );
  }

  @Post('segments')
  @RequirePermission('crm.manage')
  createSegment(
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateCrmSegmentDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSegmentView>> {
    return this.respond(
      () =>
        this.segments.create(webActor(current), key, {
          ...input,
          filters: input.filters as CrmSegmentFilters,
        }),
      request,
      response,
    );
  }

  @Patch('segments/:id')
  @RequirePermission('crm.manage')
  updateSegment(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: UpdateCrmSegmentDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSegmentView>> {
    return this.respond(
      () =>
        this.segments.update(webActor(current), key, params.id, {
          ...input,
          ...(input.filters
            ? { filters: input.filters as CrmSegmentFilters }
            : {}),
        }),
      request,
      response,
    );
  }

  @Post('segments/:id/archive')
  @RequirePermission('crm.manage')
  archiveSegment(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: ArchiveCrmSegmentDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSegmentView>> {
    return this.respond(
      () => this.segments.archive(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  /** A download, never cached; the service audits it before it is sent. */
  @Get('segments/:id/export')
  @RequirePermission('crm.export')
  async exportSegment(
    @Param() params: CrmIdParamDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<undefined> {
    try {
      const exported = await this.segments.exportCsv(
        webActor(current),
        params.id,
      );
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader(
        'Content-Disposition',
        `attachment; filename="${exported.filename}"`,
      );
      response.send(exported.document);
      return undefined;
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Get('analytics')
  summary(
    @Query(queryPipe(CrmAnalyticsQueryDto)) query: CrmAnalyticsQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmAnalytics>> {
    return this.respond(
      () => this.analytics.summary(webActor(current), query),
      request,
      response,
    );
  }
}

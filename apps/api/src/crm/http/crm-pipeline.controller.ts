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
  CrmFollowUpSummary,
  CrmFollowUpView,
  CrmInteractionView,
  CrmOpportunityCard,
  CrmOpportunityDetail,
  CrmPipelineBoard,
  CrmPipelineStageView,
  PaginatedData,
} from '@sgi/contracts';
import type { Request, Response } from 'express';

import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator.js';
import type { AuthenticatedRequestContext } from '../../auth/http/auth-http-context.js';
import { readSuccess } from '../../common/read-http.js';
import { CrmFollowUpService } from '../application/crm-follow-up.service.js';
import { CrmInteractionService } from '../application/crm-interaction.service.js';
import { CrmOpportunityCommandService } from '../application/crm-opportunity-command.service.js';
import { CrmPipelineReadService } from '../application/crm-pipeline-read.service.js';
import { mapCrmError } from './crm-http.exception.js';
// DTO values must remain runtime imports so Nest emits validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CloseCrmFollowUpDto,
  CreateCrmFollowUpDto,
  CreateCrmInteractionDto,
  CreateCrmOpportunityDto,
  CrmBoardQueryDto,
  CrmFollowUpQueryDto,
  CrmIdParamDto,
  CrmInteractionQueryDto,
  CrmOpportunityQueryDto,
  LoseCrmOpportunityDto,
  MoveCrmOpportunityDto,
  UpdateCrmFollowUpDto,
  UpdateCrmOpportunityDto,
  WinCrmOpportunityDto,
} from './crm-pipeline.dto.js';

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

/** Thin HTTP adapter for ADR-027 CRM-2: pipeline, activity, follow-ups. */
@Controller({ path: 'crm', version: '1' })
@RequirePermission('crm.read')
export class CrmPipelineController {
  constructor(
    @Inject(CrmPipelineReadService)
    private readonly pipeline: CrmPipelineReadService,
    @Inject(CrmOpportunityCommandService)
    private readonly opportunities: CrmOpportunityCommandService,
    @Inject(CrmInteractionService)
    private readonly interactions: CrmInteractionService,
    @Inject(CrmFollowUpService)
    private readonly followUps: CrmFollowUpService,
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

  @Get('pipeline/stages')
  stages(
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<readonly CrmPipelineStageView[]>> {
    return this.respond(
      () => this.pipeline.stages(webActor(current)),
      request,
      response,
    );
  }

  @Get('pipeline/board')
  board(
    @Query(queryPipe(CrmBoardQueryDto)) query: CrmBoardQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmPipelineBoard>> {
    return this.respond(
      () => this.pipeline.board(webActor(current), query),
      request,
      response,
    );
  }

  @Get('opportunities')
  listOpportunities(
    @Query(queryPipe(CrmOpportunityQueryDto)) query: CrmOpportunityQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<PaginatedData<CrmOpportunityCard>>> {
    return this.respond(
      () => this.pipeline.list(webActor(current), query),
      request,
      response,
    );
  }

  @Get('opportunities/:id')
  opportunity(
    @Param() params: CrmIdParamDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmOpportunityDetail>> {
    return this.respond(
      () => this.pipeline.get(webActor(current), params.id),
      request,
      response,
    );
  }

  @Post('opportunities')
  @RequirePermission('crm.manage')
  createOpportunity(
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateCrmOpportunityDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmOpportunityDetail>> {
    return this.respond(
      () => this.opportunities.create(webActor(current), key, input),
      request,
      response,
    );
  }

  @Patch('opportunities/:id')
  @RequirePermission('crm.manage')
  updateOpportunity(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: UpdateCrmOpportunityDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmOpportunityDetail>> {
    return this.respond(
      () => this.opportunities.update(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('opportunities/:id/move')
  @RequirePermission('crm.manage')
  moveOpportunity(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: MoveCrmOpportunityDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmOpportunityDetail>> {
    return this.respond(
      () => this.opportunities.move(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('opportunities/:id/win')
  @RequirePermission('crm.manage')
  winOpportunity(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: WinCrmOpportunityDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmOpportunityDetail>> {
    return this.respond(
      () => this.opportunities.win(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('opportunities/:id/lose')
  @RequirePermission('crm.manage')
  loseOpportunity(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: LoseCrmOpportunityDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmOpportunityDetail>> {
    return this.respond(
      () => this.opportunities.lose(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Get('customers/:id/interactions')
  listInteractions(
    @Param() params: CrmIdParamDto,
    @Query(queryPipe(CrmInteractionQueryDto)) query: CrmInteractionQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<PaginatedData<CrmInteractionView>>> {
    return this.respond(
      () => this.interactions.list(webActor(current), params.id, query),
      request,
      response,
    );
  }

  @Post('customers/:id/interactions')
  @RequirePermission('crm.manage')
  recordInteraction(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: CreateCrmInteractionDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmInteractionView>> {
    return this.respond(
      () => this.interactions.record(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Get('follow-ups/summary')
  followUpSummary(
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmFollowUpSummary>> {
    return this.respond(
      () => this.followUps.summary(webActor(current)),
      request,
      response,
    );
  }

  @Get('follow-ups')
  listFollowUps(
    @Query(queryPipe(CrmFollowUpQueryDto)) query: CrmFollowUpQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<PaginatedData<CrmFollowUpView>>> {
    return this.respond(
      () => this.followUps.list(webActor(current), query),
      request,
      response,
    );
  }

  @Post('follow-ups')
  @RequirePermission('crm.manage')
  createFollowUp(
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateCrmFollowUpDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmFollowUpView>> {
    return this.respond(
      () => this.followUps.create(webActor(current), key, input),
      request,
      response,
    );
  }

  @Patch('follow-ups/:id')
  @RequirePermission('crm.manage')
  updateFollowUp(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: UpdateCrmFollowUpDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmFollowUpView>> {
    return this.respond(
      () => this.followUps.update(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('follow-ups/:id/complete')
  @RequirePermission('crm.manage')
  completeFollowUp(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: CloseCrmFollowUpDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmFollowUpView>> {
    return this.respond(
      () => this.followUps.complete(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('follow-ups/:id/cancel')
  @RequirePermission('crm.manage')
  cancelFollowUp(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: CloseCrmFollowUpDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmFollowUpView>> {
    return this.respond(
      () => this.followUps.cancel(webActor(current), key, params.id, input),
      request,
      response,
    );
  }
}

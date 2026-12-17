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
  CrmChannelView,
  CrmCustomerDetail,
  CrmCustomerSummary,
  CrmPersonRef,
  PaginatedData,
} from '@sgi/contracts';
import type { Request, Response } from 'express';

import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator.js';
import type { AuthenticatedRequestContext } from '../../auth/http/auth-http-context.js';
import { readSuccess } from '../../common/read-http.js';
import { CrmCustomerCommandService } from '../application/crm-customer-command.service.js';
import { CrmCustomerReadService } from '../application/crm-customer-read.service.js';
import { mapCrmError } from './crm-http.exception.js';
// DTO values must remain runtime imports so Nest emits validation metadata.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  ArchiveCrmCustomerDto,
  CreateCrmCustomerDto,
  CrmCustomerIdParamDto,
  CrmCustomerQueryDto,
  RestoreCrmCustomerDto,
  UpdateCrmCustomerDto,
} from './crm.dto.js';

const customerQueryPipe = new ValidationPipe({
  expectedType: CrmCustomerQueryDto,
  forbidNonWhitelisted: true,
  transform: true,
  whitelist: true,
});

function webActor(current: AuthenticatedRequestContext): CrmActor {
  return { userId: current.userId, via: 'WEB' };
}

/** Thin HTTP adapter over the CRM application services (ADR-027). */
@Controller({ path: 'crm', version: '1' })
@RequirePermission('crm.read')
export class CrmController {
  constructor(
    @Inject(CrmCustomerReadService)
    private readonly reads: CrmCustomerReadService,
    @Inject(CrmCustomerCommandService)
    private readonly commands: CrmCustomerCommandService,
  ) {}

  @Get('customers')
  async list(
    @Query(customerQueryPipe) query: CrmCustomerQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<PaginatedData<CrmCustomerSummary>>> {
    try {
      return readSuccess(
        await this.reads.list(webActor(current), query),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Get('customers/:id')
  async detail(
    @Param() params: CrmCustomerIdParamDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmCustomerDetail>> {
    try {
      return readSuccess(
        await this.reads.get(webActor(current), params.id),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Post('customers')
  @RequirePermission('crm.manage')
  async create(
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateCrmCustomerDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmCustomerDetail>> {
    try {
      return readSuccess(
        await this.commands.create(webActor(current), key, input),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Patch('customers/:id')
  @RequirePermission('crm.manage')
  async update(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmCustomerIdParamDto,
    @Body() input: UpdateCrmCustomerDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmCustomerDetail>> {
    try {
      return readSuccess(
        await this.commands.update(webActor(current), key, params.id, input),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Post('customers/:id/archive')
  @RequirePermission('crm.manage')
  async archive(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmCustomerIdParamDto,
    @Body() input: ArchiveCrmCustomerDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmCustomerDetail>> {
    try {
      return readSuccess(
        await this.commands.archive(webActor(current), key, params.id, input),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Post('customers/:id/restore')
  @RequirePermission('crm.manage')
  async restore(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmCustomerIdParamDto,
    @Body() input: RestoreCrmCustomerDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmCustomerDetail>> {
    try {
      return readSuccess(
        await this.commands.restore(webActor(current), key, params.id, input),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Get('channels')
  async channels(
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<readonly CrmChannelView[]>> {
    try {
      return readSuccess(
        await this.reads.channels(webActor(current)),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }

  @Get('assignable-users')
  @RequirePermission('crm.manage')
  async assignableUsers(
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<readonly CrmPersonRef[]>> {
    try {
      return readSuccess(
        await this.reads.assignableUsers(webActor(current)),
        request,
        response,
      );
    } catch (error) {
      mapCrmError(error);
    }
  }
}

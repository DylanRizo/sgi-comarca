import { Body, Controller, Get, Headers, Inject, Module, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';

import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../auth/decorators/require-permission.decorator.js';
import type { AuthenticatedRequestContext } from '../auth/http/auth-http-context.js';
import { readSuccess } from '../common/read-http.js';
import { DatabaseService } from '../database/database.service.js';
// DTO values are required for the global Nest validation pipe.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { TreasuryAccountDto, TreasuryIdDto, TreasuryMovementDto, TreasuryOpeningDto, TreasuryReasonDto } from './treasury-dto.js';
import { TreasuryService } from './treasury.service.js';

@Controller({ path: 'treasury', version: '1' })
@RequirePermission('treasury.read')
class TreasuryController {
  constructor(@Inject(TreasuryService) private readonly service: TreasuryService) {}

  @Get()
  async overview(
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.overview(current.userId), request, response);
  }

  @Get('choices')
  @RequirePermission('treasury.manage')
  async choices(
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.choices(current.userId), request, response);
  }

  @Post('accounts')
  @RequirePermission('treasury.manage')
  async account(
    @Body() input: TreasuryAccountDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.createAccount(current.userId, key, input), request, response);
  }

  @Post('opening')
  @RequirePermission('treasury.manage')
  async open(
    @Body() input: TreasuryOpeningDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.open(current.userId, key, input), request, response);
  }

  @Post('movements')
  @RequirePermission('treasury.manage')
  async movement(
    @Body() input: TreasuryMovementDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.record(current.userId, key, input), request, response);
  }

  @Post('adjustments/:id/approve')
  @RequirePermission('treasury.adjustments.approve')
  async approve(
    @Param() input: TreasuryIdDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.approve(current.userId, key, input.id), request, response);
  }

  @Post('adjustments/:id/reject')
  @RequirePermission('treasury.adjustments.approve')
  async reject(
    @Param() input: TreasuryIdDto,
    @Body() { reason }: TreasuryReasonDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.reject(current.userId, key, input.id, reason), request, response);
  }

  @Post('adjustments/:id/withdraw')
  @RequirePermission('treasury.manage')
  async withdraw(
    @Param() input: TreasuryIdDto,
    @Body() { reason }: TreasuryReasonDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return readSuccess(await this.service.withdraw(current.userId, key, input.id, reason), request, response);
  }
}

@Module({
  controllers: [TreasuryController],
  providers: [{
    provide: TreasuryService,
    inject: [DatabaseService],
    useFactory: (database: DatabaseService) => database.instantiateProvider((client) => new TreasuryService(client)),
  }],
  exports: [TreasuryService],
})
export class TreasuryModule {}

import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  ValidationPipe,
} from '@nestjs/common';
import type {
  ApiSuccess,
  CrmActor,
  CrmCustomerPurchases,
  CrmProductInterestView,
  CrmProductRef,
  CrmSaleLinkSettings,
  CrmSaleLinkState,
  CrmWaitlistBoard,
  PaginatedData,
} from '@sgi/contracts';
import type { Request, Response } from 'express';

import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator.js';
import type { AuthenticatedRequestContext } from '../../auth/http/auth-http-context.js';
// DTO values must remain runtime imports so Nest emits validation metadata.
import { PaginationQueryDto } from '../../common/dto/read-query.dto.js';
import { readSuccess } from '../../common/read-http.js';
import { CrmInterestService } from '../application/crm-interest.service.js';
import { CrmSaleLinkService } from '../application/crm-sale-link.service.js';
import { mapCrmError } from './crm-http.exception.js';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CrmIdParamDto } from './crm-pipeline.dto.js';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CreateCrmInterestDto,
  CrmInterestQueryDto,
  CrmProductQueryDto,
  CrmWaitlistQueryDto,
  LinkCrmSaleDto,
  RevokeCrmSaleLinkDto,
  TransitionCrmInterestDto,
} from './crm-sales.dto.js';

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
 * Thin HTTP adapter for ADR-027 CRM-3: sale links, purchases, product
 * interests and waitlist. Reads that show sales also need `sales.read`, and
 * the services check it themselves.
 */
@Controller({ path: 'crm', version: '1' })
@RequirePermission('crm.read')
export class CrmSalesController {
  constructor(
    @Inject(CrmSaleLinkService)
    private readonly links: CrmSaleLinkService,
    @Inject(CrmInterestService)
    private readonly interests: CrmInterestService,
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

  @Get('sale-links/settings')
  settings(
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSaleLinkSettings>> {
    return this.respond(
      () => this.links.settings(webActor(current)),
      request,
      response,
    );
  }

  @Get('sales/:id/link')
  saleLink(
    @Param() params: CrmIdParamDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSaleLinkState>> {
    return this.respond(
      () => this.links.saleState(webActor(current), params.id),
      request,
      response,
    );
  }

  @Post('sales/:id/link')
  @RequirePermission('crm.sales.link')
  linkSale(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: LinkCrmSaleDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSaleLinkState>> {
    return this.respond(
      () => this.links.link(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('sales/:id/link/revoke')
  @RequirePermission('crm.sales.link')
  revokeSaleLink(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: RevokeCrmSaleLinkDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmSaleLinkState>> {
    return this.respond(
      () => this.links.revoke(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Get('customers/:id/sales')
  purchases(
    @Param() params: CrmIdParamDto,
    @Query(queryPipe(PaginationQueryDto)) query: PaginationQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmCustomerPurchases>> {
    return this.respond(
      () => this.links.purchases(webActor(current), params.id, query),
      request,
      response,
    );
  }

  @Get('interests')
  listInterests(
    @Query(queryPipe(CrmInterestQueryDto)) query: CrmInterestQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<PaginatedData<CrmProductInterestView>>> {
    return this.respond(
      () => this.interests.list(webActor(current), query),
      request,
      response,
    );
  }

  @Post('interests')
  @RequirePermission('crm.manage')
  createInterest(
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateCrmInterestDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmProductInterestView>> {
    return this.respond(
      () => this.interests.create(webActor(current), key, input),
      request,
      response,
    );
  }

  @Post('interests/:id/notify')
  @RequirePermission('crm.manage')
  notifyInterest(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: TransitionCrmInterestDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmProductInterestView>> {
    return this.respond(
      () => this.interests.notify(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('interests/:id/fulfill')
  @RequirePermission('crm.manage')
  fulfillInterest(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: TransitionCrmInterestDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmProductInterestView>> {
    return this.respond(
      () => this.interests.fulfill(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Post('interests/:id/cancel')
  @RequirePermission('crm.manage')
  cancelInterest(
    @Headers('idempotency-key') key: string | undefined,
    @Param() params: CrmIdParamDto,
    @Body() input: TransitionCrmInterestDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmProductInterestView>> {
    return this.respond(
      () => this.interests.cancel(webActor(current), key, params.id, input),
      request,
      response,
    );
  }

  @Get('waitlist')
  waitlist(
    @Query(queryPipe(CrmWaitlistQueryDto)) query: CrmWaitlistQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<CrmWaitlistBoard>> {
    return this.respond(
      () => this.interests.waitlist(webActor(current), query),
      request,
      response,
    );
  }

  @Get('products')
  @RequirePermission('crm.manage')
  products(
    @Query(queryPipe(CrmProductQueryDto)) query: CrmProductQueryDto,
    @CurrentUser() current: AuthenticatedRequestContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccess<readonly CrmProductRef[]>> {
    return this.respond(
      () => this.interests.products(webActor(current), query.q),
      request,
      response,
    );
  }
}

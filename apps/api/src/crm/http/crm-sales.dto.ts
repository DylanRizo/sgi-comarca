import {
  crmInterestKinds,
  crmInterestStatuses,
  crmLimits,
  type CrmInterestKind,
  type CrmInterestStatus,
} from '@sgi/contracts';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

import { PaginationQueryDto } from '../../common/dto/read-query.dto.js';

// HTTP shape checks only; the application services validate again because
// they are also called without this layer.

const positiveQuantity = /^(?:0|[1-9]\d{0,13})(?:\.\d{1,4})?$/u;

function parseBoolean(value: unknown): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export class LinkCrmSaleDto {
  @IsUUID()
  customerId!: string;

  @IsOptional()
  @IsUUID()
  opportunityId?: string | null;

  @IsString()
  @MaxLength(crmLimits.saleLinkNote)
  note!: string;
}

export class RevokeCrmSaleLinkDto {
  @IsString()
  @MaxLength(crmLimits.revokeReason)
  reason!: string;
}

export class CrmInterestQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsIn(crmInterestKinds)
  kind?: CrmInterestKind;

  @IsOptional()
  @IsIn(crmInterestStatuses)
  status?: CrmInterestStatus;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => parseBoolean(value))
  open?: boolean;
}

export class CrmWaitlistQueryDto {
  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.search)
  q?: string;
}

export class CrmProductQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.search)
  q?: string;
}

export class CreateCrmInterestDto {
  @IsUUID()
  customerId!: string;

  @IsUUID()
  productId!: string;

  @IsIn(crmInterestKinds)
  kind!: CrmInterestKind;

  @IsOptional()
  @IsString()
  @Matches(positiveQuantity)
  quantity?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.variantNote)
  variantNote?: string | null;

  @IsOptional()
  @IsUUID()
  opportunityId?: string | null;
}

export class TransitionCrmInterestDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

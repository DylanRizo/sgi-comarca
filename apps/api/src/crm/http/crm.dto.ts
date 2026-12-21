import {
  crmContactKinds,
  crmCustomerKinds,
  crmLimits,
  crmRelationships,
  type CrmContactKind,
  type CrmCustomerKind,
  type CrmRelationship,
} from '@sgi/contracts';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { PaginationQueryDto } from '../../common/dto/read-query.dto.js';

// HTTP shape checks only. The application services validate and normalize
// everything again, because they are also called without this layer.

export class CrmContactPointDto {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsIn(crmContactKinds)
  kind!: CrmContactKind;

  @IsString()
  @MaxLength(crmLimits.contactValue)
  value!: string;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.contactLabel)
  label?: string | null;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

class CrmCustomerFieldsDto {
  @IsOptional()
  @IsUUID()
  sourceChannelId?: string | null;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.locality)
  locality?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.notes)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(crmLimits.contactPoints)
  @ValidateNested({ each: true })
  @Type(() => CrmContactPointDto)
  contactPoints?: CrmContactPointDto[];

  @IsOptional()
  @IsBoolean()
  acknowledgeDuplicates?: boolean;
}

export class CreateCrmCustomerDto extends CrmCustomerFieldsDto {
  @IsIn(crmCustomerKinds)
  kind!: CrmCustomerKind;

  @IsString()
  @MaxLength(crmLimits.displayName)
  displayName!: string;
}

export class UpdateCrmCustomerDto extends CrmCustomerFieldsDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsIn(crmCustomerKinds)
  kind?: CrmCustomerKind;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.displayName)
  displayName?: string;
}

export class ArchiveCrmCustomerDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  @MaxLength(crmLimits.archiveReason)
  reason!: string;
}

export class RestoreCrmCustomerDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class CrmCustomerIdParamDto {
  @IsUUID()
  id!: string;
}

function parseBoolean(value: unknown): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export class CrmCustomerQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.search)
  q?: string;

  @IsOptional()
  @IsUUID()
  segmentId?: string;

  @IsOptional()
  @IsIn(crmRelationships)
  relationship?: CrmRelationship;

  @IsOptional()
  @IsUUID()
  channelId?: string;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.locality)
  locality?: string;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => parseBoolean(value))
  includeArchived?: boolean;
}

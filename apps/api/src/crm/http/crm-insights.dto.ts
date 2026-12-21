import { crmLimits } from '@sgi/contracts';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

// HTTP shape checks only. The filter object is validated against the closed
// list by the application service, which other callers also use.

const businessDate = /^\d{4}-\d{2}-\d{2}$/u;

function parseBoolean(value: unknown): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export class CrmSegmentQueryDto {
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => parseBoolean(value))
  includeArchived?: boolean;
}

export class CreateCrmSegmentDto {
  @IsString()
  @MaxLength(crmLimits.segmentName)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.segmentDescription)
  description?: string | null;

  @IsObject()
  filters!: Record<string, unknown>;
}

export class UpdateCrmSegmentDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.segmentName)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.segmentDescription)
  description?: string | null;

  @IsOptional()
  @IsObject()
  filters?: Record<string, unknown>;
}

export class ArchiveCrmSegmentDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class CrmAnalyticsQueryDto {
  @IsString()
  @Matches(businessDate)
  from!: string;

  @IsString()
  @Matches(businessDate)
  to!: string;

  @IsOptional()
  @IsUUID()
  segmentId?: string;
}

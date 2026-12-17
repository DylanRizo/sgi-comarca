import {
  crmFollowUpStatuses,
  crmInteractionDirections,
  crmInteractionKinds,
  crmLimits,
  crmPipelineOutcomes,
  type CrmFollowUpStatus,
  type CrmInteractionDirection,
  type CrmInteractionKind,
  type CrmPipelineOutcome,
} from '@sgi/contracts';
import {
  IsIn,
  IsInt,
  IsISO8601,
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

const money = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/u;
const businessDate = /^\d{4}-\d{2}-\d{2}$/u;

export class CrmIdParamDto {
  @IsUUID()
  id!: string;
}

export class CrmBoardQueryDto {
  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.search)
  q?: string;
}

export class CrmOpportunityQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsIn(crmPipelineOutcomes)
  status?: CrmPipelineOutcome;
}

export class CreateCrmOpportunityDto {
  @IsUUID()
  customerId!: string;

  @IsString()
  @MaxLength(crmLimits.opportunityTitle)
  title!: string;

  @IsOptional()
  @IsUUID()
  stageId?: string | null;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string | null;

  @IsOptional()
  @IsString()
  @Matches(money)
  estimatedAmount?: string | null;

  @IsOptional()
  @IsString()
  @Matches(businessDate)
  expectedCloseDate?: string | null;
}

export class UpdateCrmOpportunityDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.opportunityTitle)
  title?: string;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string | null;

  @IsOptional()
  @IsString()
  @Matches(money)
  estimatedAmount?: string | null;

  @IsOptional()
  @IsString()
  @Matches(businessDate)
  expectedCloseDate?: string | null;
}

export class MoveCrmOpportunityDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsUUID()
  stageId!: string;
}

export class WinCrmOpportunityDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class LoseCrmOpportunityDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  @MaxLength(crmLimits.lostReason)
  reason!: string;
}

export class CrmInteractionQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  opportunityId?: string;
}

export class CreateCrmInteractionDto {
  @IsIn(crmInteractionKinds)
  kind!: CrmInteractionKind;

  @IsIn(crmInteractionDirections)
  direction!: CrmInteractionDirection;

  @IsOptional()
  @IsISO8601({ strict: true })
  occurredAt?: string | null;

  @IsString()
  @MaxLength(crmLimits.interactionSummary)
  summary!: string;

  @IsOptional()
  @IsUUID()
  opportunityId?: string | null;

  @IsOptional()
  @IsUUID()
  correctsInteractionId?: string | null;
}

export class CrmFollowUpQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  assigneeUserId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  opportunityId?: string;

  @IsOptional()
  @IsIn(crmFollowUpStatuses)
  status?: CrmFollowUpStatus;
}

export class CreateCrmFollowUpDto {
  @IsUUID()
  customerId!: string;

  @IsOptional()
  @IsUUID()
  opportunityId?: string | null;

  @IsOptional()
  @IsUUID()
  assigneeUserId?: string | null;

  @IsString()
  @MaxLength(crmLimits.followUpTitle)
  title!: string;

  @IsISO8601({ strict: true })
  dueAt!: string;
}

export class UpdateCrmFollowUpDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.followUpTitle)
  title?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  dueAt?: string;

  @IsOptional()
  @IsUUID()
  assigneeUserId?: string;
}

export class CloseCrmFollowUpDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  @MaxLength(crmLimits.outcomeNote)
  outcomeNote?: string | null;
}

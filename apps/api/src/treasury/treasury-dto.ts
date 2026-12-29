import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { treasuryAccountKinds, treasuryCurrencies, treasuryMovementKinds } from '@sgi/contracts';
import type {
  TreasuryAccountInput,
  TreasuryAccountKind,
  TreasuryCurrency,
  TreasuryMovementInput,
  TreasuryMovementKind,
  TreasuryOpeningInput,
} from '@sgi/contracts';

const money = /^-?\d{1,16}(?:\.\d{1,2})?$/u;
const rate = /^\d{1,8}(?:\.\d{1,12})?$/u;

export class TreasuryIdDto {
  @IsUUID()
  id!: string;
}

export class TreasuryAccountDto implements TreasuryAccountInput {
  @IsString()
  @MaxLength(100)
  name!: string;

  @IsIn(treasuryAccountKinds)
  kind!: TreasuryAccountKind;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsIn(treasuryCurrencies, { each: true })
  currencies!: TreasuryCurrency[];

  @ValidateIf((input: TreasuryAccountInput) => input.holderUserId !== undefined)
  @IsUUID()
  holderUserId?: string;
}

export class TreasuryReasonDto {
  @IsString()
  @MaxLength(400)
  @Matches(/\S/u)
  reason!: string;
}

class OpeningBalanceDto {
  @IsUUID()
  pocketId!: string;

  @Matches(money)
  amount!: string;

  @ValidateIf((input: OpeningBalanceDto) => input.bookNio !== undefined)
  @Matches(money)
  bookNio?: string;
}

export class TreasuryOpeningDto implements TreasuryOpeningInput {
  @IsUUID()
  closingId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OpeningBalanceDto)
  balances!: OpeningBalanceDto[];
}

class ReceiptAllocationDto {
  @IsUUID()
  pocketId!: string;

  @IsInt()
  @Min(0)
  @Max(10)
  position!: number;
}

export class TreasuryMovementDto implements TreasuryMovementInput {
  @IsIn(treasuryMovementKinds)
  kind!: TreasuryMovementKind;

  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/(?:Z|[+-]\d\d:\d\d)$/u)
  occurredAt!: string;

  @IsString()
  @MaxLength(400)
  note!: string;

  @ValidateIf((input: TreasuryMovementInput) => input.pocketId !== undefined)
  @IsUUID()
  pocketId?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.targetPocketId !== undefined)
  @IsUUID()
  targetPocketId?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.sourceId !== undefined)
  @IsUUID()
  sourceId?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.categoryId !== undefined)
  @IsUUID()
  categoryId?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.amount !== undefined)
  @Matches(money)
  amount?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.targetAmount !== undefined)
  @Matches(money)
  targetAmount?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.fee !== undefined)
  @Matches(money)
  fee?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.rate !== undefined)
  @Matches(rate)
  rate?: string;

  @ValidateIf((input: TreasuryMovementInput) => input.allocations !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ReceiptAllocationDto)
  allocations?: ReceiptAllocationDto[];
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  campaignStates,
  categories,
  donationTypes,
  nisabModes,
  registryStatuses,
  risks,
  type CampaignState,
  type Category,
  type DonationType,
  type NisabMode,
  type RegistryStatus,
  type RiskLevel,
} from '@ehson/shared';

export const tiyinPattern = /^\d{1,16}$/;
const gramsPattern = /^\d{1,12}(?:[.,]\d{1,3})?$/;

export class FeedDto {
  @ApiPropertyOptional({ enum: [...categories] })
  @IsOptional()
  @IsIn([...categories])
  category?: Category;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 80)
  region?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  urgent?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  offset = 0;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 30;
}
export class QueueDto {
  @ApiPropertyOptional({ enum: [...campaignStates] })
  @IsOptional()
  @IsIn([...campaignStates])
  state?: CampaignState;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  offset = 0;
}
export class CampaignDto {
  @ApiProperty() @IsString() @Length(3, 150) title!: string;
  @ApiProperty() @IsString() @Length(5, 4000) purpose!: string;
  @ApiProperty() @IsString() @Length(1, 80) region!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 80)
  district?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 80)
  displayName?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() faceBlurred?: boolean;
  @ApiProperty({ enum: [...categories] })
  @IsIn([...categories])
  category!: Category;
  @ApiProperty({ enum: [...risks] }) @IsIn([...risks]) riskLevel!: RiskLevel;
  @ApiProperty() @Matches(tiyinPattern) targetTiyin!: string;
  @ApiProperty() @IsDateString({ strict: true }) deadline!: string;
  @ApiProperty() @IsUUID() fundId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() payeeId?: string;
}
export class TransitionDto {
  @ApiProperty({ enum: [...campaignStates] })
  @IsIn([...campaignStates])
  to!: CampaignState;
  @ApiPropertyOptional({ enum: [...registryStatuses] })
  @IsOptional()
  @IsIn([...registryStatuses])
  registryStatus?: RegistryStatus;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}
export class BallotDto {
  @ApiProperty() @IsBoolean() approved!: boolean;
}
export class PointDto {
  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;
  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;
}
export class StepDto {
  @ApiProperty() @IsInt() @Min(1) @Max(4) step!: number;
  @ApiProperty() @IsBoolean() result!: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  note?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;
}
const documentContentTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'];

export class UploadDto {
  @ApiProperty() @IsString() @Length(1, 80) type!: string;
  @ApiProperty({ enum: documentContentTypes })
  @IsIn(documentContentTypes)
  contentType!: string;
  @ApiProperty() @IsInt() @Min(1) @Max(15 * 1024 * 1024) contentLength!: number;
}
export class VerificationDto {
  @ApiProperty() @IsBoolean() verified!: boolean;
}
export class ZakatEligibilityDto {
  @ApiProperty() @IsBoolean() zakatEligible!: boolean;
}
export class DonationDto {
  @ApiProperty() @IsUUID() campaignId!: string;
  @ApiProperty({ enum: [...donationTypes] })
  @IsIn([...donationTypes])
  type!: DonationType;
  @ApiProperty() @Matches(tiyinPattern) amountTiyin!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() anonymous?: boolean;
  @ApiPropertyOptional({ enum: ['mock', 'click', 'payme', 'uzum'] })
  @IsOptional()
  @IsIn(['mock', 'click', 'payme', 'uzum'])
  provider?: 'mock' | 'click' | 'payme' | 'uzum';
}
export class AssignPayeeDto {
  @ApiProperty() @IsUUID() payeeId!: string;
}
export class PayoutDto {
  @ApiProperty() @IsUUID() campaignId!: string;
  @ApiProperty() @Matches(tiyinPattern) amountTiyin!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(tiyinPattern)
  zakatTiyin?: string;
}
export class ReportDto {
  @ApiProperty({ enum: ['RECEIPT', 'OUTCOME', 'PHOTO'] })
  @IsIn(['RECEIPT', 'OUTCOME', 'PHOTO'])
  type!: 'RECEIPT' | 'OUTCOME' | 'PHOTO';
  @ApiProperty() @IsString() @Length(1, 4000) text!: string;
  @ApiPropertyOptional({ enum: ['application/pdf', 'image/jpeg', 'image/png'] })
  @IsOptional()
  @IsIn(['application/pdf', 'image/jpeg', 'image/png'])
  contentType?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10 * 1024 * 1024)
  contentLength?: number;
}
export class ZakatDto {
  @ApiProperty() @Matches(tiyinPattern) cashTiyin!: string;
  @ApiProperty() @Matches(tiyinPattern) bankTiyin!: string;
  @ApiProperty() @Matches(gramsPattern) goldGrams!: string;
  @ApiProperty() @Matches(gramsPattern) silverGrams!: string;
  @ApiProperty() @Matches(tiyinPattern) tradeGoodsTiyin!: string;
  @ApiProperty() @Matches(tiyinPattern) receivablesTiyin!: string;
  @ApiProperty() @Matches(tiyinPattern) debtsDueTiyin!: string;
  @ApiPropertyOptional({ enum: [...nisabModes] })
  @IsOptional()
  @IsIn([...nisabModes])
  mode?: NisabMode;
}
export class NearbyDto extends PointDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  @Max(100)
  radiusKm = 5;
}
export class MosqueDto extends PointDto {
  @ApiProperty() @IsString() @Length(1, 150) name!: string;
  @ApiProperty() @IsString() @Length(1, 250) address!: string;
  @ApiProperty() @IsString() @Length(1, 80) region!: string;
  @ApiProperty() @IsString() @Length(1, 80) district!: string;
  @ApiProperty() @IsString() @Length(1, 250) source!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  jumaTime?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  imam?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() womenSection?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() wudu?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() parking?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() accessible?: boolean;
}
export class FundDto {
  @ApiProperty() @IsString() @Length(1, 150) name!: string;
  @ApiProperty() @Matches(/^\d{5,20}$/) legalId!: string;
  @ApiProperty() @Matches(/^\d{20}$/) bankAccount!: string;
  @ApiProperty() @IsString() @Length(1, 250) contacts!: string;
}
const payeeTypes = ['CLINIC', 'VENDOR', 'UNIVERSITY', 'BENEFICIARY'] as const;

export class PayeeDto {
  @ApiProperty({ enum: payeeTypes })
  @IsIn(payeeTypes)
  type!: (typeof payeeTypes)[number];
  @ApiProperty() @IsString() @Length(1, 150) name!: string;
  @ApiProperty() @Matches(/^\d{20}$/) bankAccount!: string;
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  contactUserId?: string | null;
}

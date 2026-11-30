import { Body, Controller, Header, Module, Post } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import {
  calculateHanafiInheritance,
  type InheritanceCounts,
} from '@ehson/shared';
import { IsBoolean, IsObject, Matches } from 'class-validator';
import { Public } from './auth';
import { jsonSafe } from './core';
import { tiyinPattern } from './dto';

class InheritanceDto {
  @ApiProperty() @Matches(tiyinPattern) netEstateTiyin!: string;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'integer' },
    example: { wives: 1, sons: 1, daughters: 1 },
  })
  @IsObject()
  heirs!: InheritanceCounts;
  @ApiProperty() @IsBoolean() otherHeirs!: boolean;
}

@ApiTags('inheritance')
@Controller('inheritance')
class InheritanceController {
  @Public()
  @Header('Cache-Control', 'no-store')
  @Post('calculate')
  calculate(@Body() dto: InheritanceDto) {
    return jsonSafe(
      calculateHanafiInheritance({
        ...dto,
        netEstateTiyin: BigInt(dto.netEstateTiyin),
      }),
    );
  }
}

@Module({ controllers: [InheritanceController] })
export class InheritanceModule {}

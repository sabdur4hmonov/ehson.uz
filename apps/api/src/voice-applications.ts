import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  Module,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CurrentActor, Roles } from './auth';
import { Actor, devOnly } from './core';

const maxBytes = 16000 * 2 * 60;

type PcmRecording = {
  bytes: Uint8Array;
  sampleRate: 16000;
  channels: 1;
  locale: 'uz-Latn';
};

type Transcription = { text: string; source: 'MOCK' | 'PROVIDER' };

abstract class UzbekSpeechToText {
  abstract transcribe(recording: PcmRecording): Promise<Transcription>;
}

@Injectable()
class MockUzbekSpeechToText implements UzbekSpeechToText {
  transcribe(): Promise<Transcription> {
    return Promise.resolve({
      text: 'Sinov matni. Arizangiz sababini o‘z so‘zlaringiz bilan yozing.',
      source: 'MOCK',
    });
  }
}

type Upload = { buffer: Buffer; mimetype: string };

@ApiTags('voice-applications')
@ApiBearerAuth()
@Roles('BENEFICIARY')
@Controller('voice-applications')
class VoiceApplicationsController {
  constructor(private readonly speech: UzbekSpeechToText) {}

  @Header('Cache-Control', 'private, no-store')
  @Get('config')
  config(@CurrentActor() actor: Actor) {
    return {
      enabled:
        actor.myidVerified === true && process.env.NODE_ENV !== 'production',
    };
  }

  @Header('Cache-Control', 'private, no-store')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['audio'],
      properties: { audio: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(
    FileInterceptor('audio', {
      limits: { files: 1, fileSize: maxBytes, fields: 0, parts: 2 },
    }),
  )
  @Post('transcriptions')
  async transcribe(
    @CurrentActor() actor: Actor,
    @UploadedFile() upload?: Upload,
  ) {
    try {
      devOnly();
      if (!actor.myidVerified)
        throw new ForbiddenException('IDENTITY_UNVERIFIED');
      if (
        upload?.mimetype !== 'audio/pcm' ||
        (upload.buffer.length & 1) !== 0 ||
        upload.buffer.length === 0
      )
        throw new BadRequestException('VOICE_AUDIO_INVALID');
      return await this.speech.transcribe({
        bytes: upload.buffer,
        sampleRate: 16000,
        channels: 1,
        locale: 'uz-Latn',
      });
    } finally {
      upload?.buffer.fill(0);
    }
  }
}

@Module({
  controllers: [VoiceApplicationsController],
  providers: [{ provide: UzbekSpeechToText, useClass: MockUzbekSpeechToText }],
})
export class VoiceApplicationsModule {}

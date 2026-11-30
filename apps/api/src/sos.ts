import { Module } from '@nestjs/common';
import { AuthModule } from './auth';
import { SosAlerts, SosAlertsController } from './sos-alerts';
import { SosParticipants, SosParticipantsController } from './sos-participants';
import { SosRealtime } from './sos-realtime';

@Module({
  imports: [AuthModule],
  controllers: [SosAlertsController, SosParticipantsController],
  providers: [SosAlerts, SosParticipants, SosRealtime],
  exports: [SosAlerts],
})
export class SosModule {}

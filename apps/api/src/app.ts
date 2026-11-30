import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdministrationModule } from './administration';
import { AuthGuard, AuthModule } from './auth';
import { BakeryModule } from './bakery';
import { BloodModule } from './blood';
import { CampaignsModule } from './campaigns';
import { CoreModule } from './core';
import { DonationGroupsModule } from './donation-groups';
import { DonationPlansModule } from './donation-plans';
import { DonationsModule } from './donations';
import { HasharModule } from './hashar';
import { HealthModule } from './health';
import { InheritanceModule } from './inheritance';
import { JobsModule } from './jobs';
import { KhatmsModule } from './khatms';
import { MosquesModule } from './mosques';
import { NaturaModule } from './natura';
import { OrphansModule } from './orphans';
import { PayoutsModule } from './payouts';
import { RamadanModule } from './ramadan';
import { ReportsModule } from './reports';
import { SosModule } from './sos';
import { StorageModule } from './storage';
import { TelegramModule } from './telegram';
import { TransparencyModule } from './transparency';
import { VerificationModule } from './verification';
import { VoiceApplicationsModule } from './voice-applications';
import { VolunteersModule } from './volunteers';
import { ZakatModule } from './zakat';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    CoreModule,
    AuthModule,
    StorageModule,
    AdministrationModule,
    CampaignsModule,
    VerificationModule,
    VoiceApplicationsModule,
    VolunteersModule,
    DonationsModule,
    DonationGroupsModule,
    DonationPlansModule,
    HasharModule,
    HealthModule,
    InheritanceModule,
    TelegramModule,
    PayoutsModule,
    BakeryModule,
    BloodModule,
    NaturaModule,
    RamadanModule,
    ReportsModule,
    SosModule,
    MosquesModule,
    OrphansModule,
    ZakatModule,
    TransparencyModule,
    JobsModule,
    KhatmsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
  ],
})
export class AppModule {}

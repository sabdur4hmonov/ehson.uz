import {
  Injectable,
  Logger,
  Module,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { CampaignService, CampaignsModule } from './campaigns';
import { Database } from './core';
import { DonationPlans, DonationPlansModule } from './donation-plans';
import { Khatms, KhatmsModule } from './khatms';
import { reportOperationalError } from './observability';
import { SosModule } from './sos';
import { SosAlerts } from './sos-alerts';

function redisOptions() {
  const url = new URL(process.env.REDIS_URL ?? 'redis://127.0.0.1:6380');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    db: Number(url.pathname.slice(1) || 0),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    username: url.username ? decodeURIComponent(url.username) : undefined,
    tls: url.protocol === 'rediss:' ? {} : undefined,
  };
}

@Injectable()
class CampaignJobs implements OnApplicationBootstrap, OnApplicationShutdown {
  private queue?: Queue;
  private worker?: Worker;
  private readonly logger = new Logger(CampaignJobs.name);

  constructor(
    private readonly db: Database,
    private readonly campaigns: CampaignService,
    private readonly khatms: Khatms,
    private readonly plans: DonationPlans,
    private readonly sos: SosAlerts,
  ) {}

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    const connection = redisOptions();
    this.queue = new Queue('campaigns', { connection });
    this.worker = new Worker(
      'campaigns',
      (job) => {
        switch (job.name) {
          case 'release-khatm-parts': return this.khatms.releaseOverdue();
          case 'monthly-donations': return this.plans.runDue();
          case 'sos-maintenance': return this.sos.maintain();
          default: return this.run(job.name === 'priority');
        }
      },
      { connection },
    );
    this.queue.on('error', () =>
      this.logger.warn({ event: 'campaign-queue-unavailable' }),
    );
    this.worker.on('error', () => {
      this.logger.error({ event: 'campaign-worker-unavailable' });
      reportOperationalError('campaign-job-failed');
    });
    this.worker.on('failed', () => {
      this.logger.error({ event: 'campaign-job-failed' });
      reportOperationalError('campaign-job-failed');
    });
    const opts = {
      removeOnComplete: 20,
      removeOnFail: 100,
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
    };
    await this.queue.upsertJobScheduler(
      'campaign-lifecycle',
      { every: 60_000 },
      { name: 'lifecycle', opts },
    );
    await this.queue.upsertJobScheduler(
      'campaign-priority',
      { every: 15 * 60_000 },
      { name: 'priority', opts },
    );
    await this.queue.upsertJobScheduler(
      'khatm-release',
      { every: 60_000 },
      { name: 'release-khatm-parts', opts },
    );
    await this.queue.upsertJobScheduler(
      'monthly-donations',
      { every: 15 * 60_000 },
      { name: 'monthly-donations', opts },
    );
    await this.queue.upsertJobScheduler(
      'sos-maintenance',
      { every: 60_000 },
      { name: 'sos-maintenance', opts },
    );
  }

  private async run(updatePriority: boolean) {
    let cursor: string | undefined;
    let failed = false;
    for (;;) {
      const batch: { id: string }[] = await this.db.campaign.findMany({
        where: {
          state: {
            in: ['ANNOUNCED', 'COLLECTING', 'FUNDED', 'EXPIRED', 'CLOSED'],
          },
        },
        select: { id: true },
        take: 100,
        orderBy: { id: 'asc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const { id } of batch) {
        try {
          await this.campaigns.process(id, updatePriority);
        } catch {
          failed = true;
        }
      }
      if (batch.length < 100) break;
      cursor = batch[batch.length - 1].id;
    }
    if (failed) throw new Error('CAMPAIGN_BATCH_INCOMPLETE');
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}

@Module({ imports: [CampaignsModule, KhatmsModule, DonationPlansModule, SosModule], providers: [CampaignJobs] })
export class JobsModule {}

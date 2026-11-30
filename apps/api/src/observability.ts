import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { collectDefaultMetrics, Histogram, Registry } from '@prometheus-io/client';
import * as Sentry from '@sentry/node';
import type { NextFunction, Request, Response } from 'express';

type Failure = 'api-startup-failed' | 'api-request-failed' | 'campaign-job-failed';
const events = new Set<string>(['api-startup-failed', 'api-request-failed', 'campaign-job-failed']);

export function operationalEvent(event: Sentry.Event): Sentry.ErrorEvent | null {
  if (!event.message || !events.has(event.message)) return null;
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    message: event.message,
    level: 'error',
    platform: 'node',
  };
}

export function monitorErrors() {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  if (new URL(dsn).protocol !== 'https:') throw new Error('SENTRY_DSN_REQUIRES_HTTPS');
  Sentry.init({
    dsn,
    defaultIntegrations: false,
    enableOpenTelemetrySetup: false,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    sendClientReports: false,
    beforeSend: operationalEvent,
  });
}

export function reportOperationalError(event: Failure) {
  Sentry.captureMessage(event, 'error');
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export function configureMetrics(app: INestApplication) {
  const tokenFile = process.env.METRICS_TOKEN_FILE;
  if (!tokenFile) return;
  const token = readFileSync(tokenFile, 'utf8').trim();
  if (!/^[A-Za-z0-9_-]{32,}$/.test(token)) throw new Error('INVALID_METRICS_TOKEN');
  const expected = digest(`Bearer ${token}`);
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, prefix: 'ehson_' });
  const duration = new Histogram({
    name: 'ehson_http_duration_seconds',
    help: 'Duration and count of API requests by matched route and status',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  app.getHttpAdapter().get('/metrics', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    if (!timingSafeEqual(digest(req.get('authorization') ?? ''), expected)) {
      res.sendStatus(401);
      return;
    }
    res.set('Content-Type', registry.contentType).send(await registry.metrics());
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const stop = duration.startTimer();
    res.once('finish', () => {
      const route: unknown = req.route?.path;
      stop({
        method: req.method,
        route: typeof route === 'string' ? route : 'unmatched',
        status: String(res.statusCode),
      });
    });
    next();
  });
}

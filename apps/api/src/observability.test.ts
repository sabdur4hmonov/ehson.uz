import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, Param } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureMetrics, operationalEvent } from './observability';

@Controller('example')
class MetricsFixture {
  @Get(':id')
  detail(@Param('id') id: string) {
    return { id };
  }
}

it('drops request details, user information and raw exceptions from monitoring', () => {
  expect(operationalEvent({
    event_id: 'fixture',
    timestamp: 1,
    message: 'api-request-failed',
    request: { url: 'https://example.invalid/private', data: 'fixture body' },
    user: { id: 'fixture user' },
    exception: { values: [{ value: 'fixture error' }] },
    extra: { input: 'fixture' },
  })).toEqual({
    event_id: 'fixture',
    timestamp: 1,
    message: 'api-request-failed',
    level: 'error',
    platform: 'node',
  });
  expect(operationalEvent({ message: 'arbitrary application text' })).toBeNull();
});

it('requires the scrape token and records only matched route patterns', async () => {
  const token = 'fixture-token-with-required-length';
  const directory = await mkdtemp(join(tmpdir(), 'ehson-metrics-'));
  const tokenFile = join(directory, 'token');
  const module = await Test.createTestingModule({ controllers: [MetricsFixture] }).compile();
  const app = module.createNestApplication({ logger: false });
  const original = process.env.METRICS_TOKEN_FILE;
  try {
    await writeFile(tokenFile, token);
    process.env.METRICS_TOKEN_FILE = tokenFile;
    configureMetrics(app);
    await app.listen(0, '127.0.0.1');
    const api = request(app.getHttpServer());
    await api.get('/example/fixture-id').query({ value: 'fixture-query' }).expect(200);
    await api.get('/missing-fixture-route').expect(404);
    await api.get('/metrics').expect(401);
    await api.get('/metrics').set('Authorization', 'Bearer incorrect').expect(401);
    const response = await api.get('/metrics').set('Authorization', `Bearer ${token}`).expect(200);
    expect(response.text).toMatch(/ehson_http_duration_seconds_count\{[^}]*route="\/example\/:id"/);
    expect(response.text).toContain('route="unmatched"');
    expect(response.text).not.toMatch(/fixture-(id|query|route|token)/);
  } finally {
    if (original === undefined) delete process.env.METRICS_TOKEN_FILE;
    else process.env.METRICS_TOKEN_FILE = original;
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

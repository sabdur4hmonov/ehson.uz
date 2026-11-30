import { execFileSync } from 'node:child_process';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { RequestMethod, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { DAY_MS, type Role } from '@ehson/shared';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { WebSocket } from 'ws';
import { AppModule } from './app';
import { accessPolicy } from './auth';
import { CampaignService } from './campaigns';
import { Clock, Database } from './core';
import * as companyReport from './company-report';
import { DonationPlans } from './donation-plans';
import { configure } from './main';
import { Khatms } from './khatms';
import { SosAlerts } from './sos-alerts';
import { Storage } from './storage';

const hasDatabase = Boolean(process.env.TEST_DATABASE_URL);
const testSecret = 'automated-test-key-with-required-length';
const telegramToken = '123:fixture-token';
const fakeId = randomUUID();

(hasDatabase ? describe : describe.skip)('charity and worship API', () => {
  let app: INestApplication;
  let db: Database;
  let jwt: JwtService;
  let clock = new Date(Math.floor(Date.now() / 1000) * 1000);

  beforeAll(async () => {
    const databaseUrl = new URL(process.env.TEST_DATABASE_URL ?? '');
    if (!databaseUrl.pathname.endsWith('_test'))
      throw new Error('TEST_DATABASE_MUST_END_WITH_TEST');
    process.env.DATABASE_URL = databaseUrl.toString();
    process.env.JWT_SECRET = testSecret;
    process.env.MOCK_PAYMENT_SECRET = testSecret;
    process.env.TELEGRAM_BOT_TOKEN = telegramToken;
    process.env.TELEGRAM_INTERNAL_SECRET = testSecret;
    process.env.SOS_ENABLED = 'true';
    process.env.SOS_PILOT_LAT = '41.3';
    process.env.SOS_PILOT_LNG = '69.2';
    process.env.SOS_PILOT_RADIUS_METERS = '10000';
    execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
      {
        stdio: 'inherit',
        env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
      },
    );
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Clock)
      .useValue({ now: () => clock })
      .compile();
    app = module.createNestApplication({ logger: false });
    jest.spyOn(app.get(Storage), 'put').mockResolvedValue({
      url: 'http://localhost/fixture',
      method: 'PUT',
      expiresIn: 300,
      headers: { 'Content-Type': 'application/pdf', 'If-None-Match': '*' },
    });
    jest.spyOn(app.get(Storage), 'check').mockResolvedValue(undefined);
    jest.spyOn(app.get(Storage), 'get').mockResolvedValue('http://localhost/fixture-read');
    jest.spyOn(app.get(Storage), 'delete').mockResolvedValue(undefined);
    configure(app);
    await app.listen(0, '127.0.0.1');
    db = app.get(Database);
    jwt = app.get(JwtService);
  }, 60_000);

  it('checks the access policy of every registered controller endpoint', async () => {
    const reflector = app.get(Reflector);
    const scanner = new MetadataScanner();
    const endpoints = [...app.get(ModulesContainer).values()].flatMap((module) =>
      [...module.controllers.values()].flatMap(({ metatype }) => {
        if (!metatype) return [];
        const prototype: Record<string, unknown> = metatype.prototype;
        return scanner.getAllMethodNames(prototype).flatMap((name) => {
          const handler = prototype[name];
          if (typeof handler !== 'function') return [];
          const method: RequestMethod | undefined = Reflect.getMetadata(METHOD_METADATA, handler);
          if (method === undefined) return [];
          const base: string | string[] = Reflect.getMetadata(PATH_METADATA, metatype);
          const subpath: string | string[] = Reflect.getMetadata(PATH_METADATA, handler);
          return [base].flat().flatMap((root) => [subpath].flat().map((path) => ({
            method: RequestMethod[method],
            path: '/' + [root, path].join('/').split('/').filter(Boolean).join('/'),
            ...accessPolicy(reflector, [handler, metatype]),
          })));
        });
      }),
    );

    expect(endpoints.length).toBeGreaterThan(90);
    expect(endpoints.filter(({ isPublic }) => isPublic).map(({ method, path }) => `${method} ${path}`).sort()).toEqual([
      'GET /bakery/offers', 'GET /campaigns', 'GET /campaigns/:id', 'GET /campaigns/announcements',
      'GET /donations/mock/:id', 'GET /hashar', 'GET /hashar/:id', 'GET /health', 'GET /health/live',
      'GET /health/ready', 'GET /khatms', 'GET /khatms/:id', 'GET /mosques/nearby', 'GET /natura/listings',
      'GET /orphans', 'GET /orphans/:id', 'GET /reports/:id/attachment', 'GET /reports/campaign/:campaignId',
      'GET /sos/config', 'GET /transparency', 'GET /worship/ramadan', 'POST /auth/login', 'POST /auth/otp',
      'POST /auth/refresh', 'POST /auth/revoke', 'POST /donations', 'POST /donations/mock/:id',
      'POST /donations/webhook/mock', 'POST /inheritance/calculate', 'POST /telegram/bot/contact',
      'POST /telegram/bot/language', 'POST /telegram/bot/preferences', 'POST /telegram/bot/publications/claim',
      'POST /telegram/bot/publications/finish', 'POST /telegram/donations', 'POST /telegram/session',
      'POST /zakat/calculate',
    ].sort());

    const api = request(app.getHttpServer());
    const unprivileged = await auth([]);
    const send = ({ method, path }: (typeof endpoints)[number]) => {
      const url = path.replace(/:[A-Za-z0-9_]+/g, fakeId);
      switch (method) {
        case 'GET': return api.get(url);
        case 'POST': return api.post(url);
        case 'PUT': return api.put(url);
        case 'PATCH': return api.patch(url);
        case 'DELETE': return api.delete(url);
        default: throw new Error(`Unhandled endpoint ${method} ${path}`);
      }
    };

    for (const endpoint of endpoints.filter(({ isPublic }) => !isPublic)) {
      const { method, path, roles } = endpoint;
      const anonymous = await send(endpoint);
      expect({ method, path, status: anonymous.status }).toEqual({ method, path, status: 401 });
      if (roles?.length) {
        const disallowed = await send(endpoint).set('Authorization', unprivileged.header);
        expect({ method, path, status: disallowed.status }).toEqual({ method, path, status: 403 });
      }
    }
  }, 60_000);

  it('protects private Khatm rooms, releases reserved parts and notifies participants once', async () => {
    const owner = await auth(['DONOR']);
    const participant = await auth(['DONOR']);
    const outsider = await auth(['DONOR']);
    const api = request(app.getHttpServer());
    const deadline = new Date(+clock + 14 * DAY_MS).toISOString();
    const title = 'Fixture Khatm';
    const created = await api.post('/khatms').set('Authorization', owner.header)
      .send({ title, intention: 'Fixture intention', deadline, visibility: 'INVITE' }).expect(201);
    const { id, inviteCode } = created.body as { id: string; inviteCode: string };
    await api.get('/khatms/' + id).expect(404);
    const visible = await api.get('/khatms/' + id).query({ invite: inviteCode }).expect(200);
    expect(visible.body.parts).toHaveLength(30);
    expect(visible.body).not.toHaveProperty('inviteCode');
    expect(visible.body.reviewStatus).toBe('PENDING_EXPERTISE');
    expect(visible.body.parts[0]).toEqual({ juz: 1, status: 'FREE', mine: false });

    const action = (juz: number, command: 'take' | 'done', header: string) =>
      api.post(`/khatms/${id}/parts/${juz}/${command}`)
        .set('Authorization', header).send({ invite: inviteCode });
    const race = await Promise.all([action(1, 'take', owner.header), action(1, 'take', participant.header)]);
    expect(race.map((response) => response.status).sort()).toEqual([201, 409]);
    await action(1, 'done', outsider.header).expect(403);
    clock = new Date(+clock + 4 * DAY_MS);
    await app.get(Khatms).releaseOverdue();
    expect(await db.khatmPart.findUnique({ where: { khatmId_juz: { khatmId: id, juz: 1 } } }))
      .toMatchObject({ status: 'FREE', assigneeId: null, takenAt: null });
    for (let juz = 1; juz <= 30; juz++) {
      const header = juz === 1 ? participant.header : owner.header;
      await action(juz, 'take', header).expect(201);
      await action(juz, 'done', header).expect(201);
    }
    await action(30, 'done', owner.header).expect(201);
    for (const actor of [owner, participant]) {
      const notices = await api.get('/khatms/notices').set('Authorization', actor.header).expect(200);
      expect(notices.body).toHaveLength(1);
      expect(notices.body[0]).toMatchObject({ khatmId: id, khatm: { title } });
    }
    await api.post(`/khatms/notices/${id}/read`).set('Authorization', participant.header).expect(201);
    const seen = await api.get('/khatms/notices').set('Authorization', participant.header).expect(200);
    expect(seen.body).toEqual([]);
    const next = () => api.post(`/khatms/${id}/rounds`).set('Authorization', owner.header).send({ deadline });
    const first = await next().expect(201);
    const repeated = await next().expect(201);
    expect(repeated.body).toEqual(first.body);
    expect(first.body.id).not.toBe(id);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  async function auth(roles: Role[]) {
    const id = randomUUID();
    const phone =
      '+998' +
      BigInt('0x' + id.replaceAll('-', ''))
        .toString()
        .slice(0, 9);
    await db.user.create({
      data: { id, name: 'Test', phone, roles, myidVerified: true },
    });
    return {
      id,
      phone,
      header: 'Bearer ' + (await jwt.signAsync({ sub: id, kind: 'access' })),
    };
  }

  it('limits SOS dispatch, precise location, photos, and abuse handling to authorized participants', async () => {
    const owner = await auth(['DONOR']);
    const contacts = await Promise.all(Array.from({ length: 3 }, () => auth(['DONOR'])));
    const [trusted] = contacts;
    const volunteer = await auth(['VOLUNTEER']);
    const other = await auth(['VOLUNTEER']);
    const distant = await auth(['VOLUNTEER']);
    const admin = await auth(['ADMIN']);
    const unverified = await auth(['DONOR']);
    await db.user.update({
      where: { id: unverified.id },
      data: { myidVerified: false },
    });
    await db.volunteerProfile.createMany({
      data: [volunteer, other, distant].map(({ id }) => ({
        userId: id,
        region: 'TOSHKENT',
        status: 'ACTIVE',
        skills: ['FIRST_AID'],
      })),
    });
    const server = app.getHttpServer();
    const api = request(server);
    const point = { lat: 41.3011, lng: 69.2013 };
    const create = (type: string, data: object = {}) =>
      api.post('/sos/alerts').set('Authorization', owner.header)
        .send({ ...point, type, womenOnly: false, ...data });
    const inbox = (header: string) => api.get('/sos/inbox').set('Authorization', header);
    const detail = (id: string, header: string) =>
      api.get('/sos/alerts/' + id).set('Authorization', header);
    const action = (id: string, path: string, header: string, data: object = {}) =>
      api.post('/sos/alerts/' + id + '/' + path).set('Authorization', header).send(data);
    const signedPhoto = (id: string, header: string) =>
      api.get('/sos/alerts/' + id + '/photo').set('Authorization', header);

    process.env.SOS_ENABLED = 'false';
    try {
      expect((await api.get('/sos/config').expect(200)).body).toEqual({ enabled: false });
      await inbox(owner.header).expect(404);
    } finally {
      process.env.SOS_ENABLED = 'true';
    }
    expect((await api.get('/sos/config').expect(200)).body).toEqual({ enabled: true });
    await api.get('/sos/inbox').expect(401);
    await inbox(unverified.header).expect(403);
    await create('MEDICAL').expect(409);
    await create('STRANDED').expect(409);
    await create('LOST', { lat: 43 }).expect(403);
    for (const [index, contact] of contacts.entries()) {
      const invitation = await api.post('/sos/contacts/invites')
        .set('Authorization', owner.header).send({ alias: 'Fixture ' + index }).expect(201);
      const code = invitation.body.code as string;
      const confirm = (header: string) => api.post('/sos/contacts/confirm')
        .set('Authorization', header).send({ code });
      await confirm(owner.header).expect(409);
      await confirm(contact.header).expect(201);
      await confirm(other.header).expect(404);
    }
    const people = await api.get('/sos/contacts').set('Authorization', owner.header).expect(200);
    expect(people.body.contacts).toHaveLength(3);
    const related = await api.get('/sos/contacts').set('Authorization', trusted.header).expect(200);
    expect(related.body.trustedBy).toEqual([{ ownerId: owner.id, name: 'Test' }]);

    for (const candidate of [volunteer, other, distant])
      await api.post('/sos/availability').set('Authorization', candidate.header)
        .send(candidate === distant ? { lat: 41.35, lng: 69.2 } : point).expect(201);
    await api.patch('/sos/volunteers/' + volunteer.id + '/women-eligibility')
      .set('Authorization', volunteer.header).send({ eligible: true }).expect(403);
    await api.patch('/sos/volunteers/' + volunteer.id + '/women-eligibility')
      .set('Authorization', admin.header).send({ eligible: true }).expect(200);
    await api.get('/sos/volunteers').set('Authorization', owner.header).expect(403);
    const eligible = await api.get('/sos/volunteers').set('Authorization', admin.header).expect(200);
    expect(eligible.body).toContainEqual(expect.objectContaining({ id: volunteer.id, womenEligible: true }));
    const token = await api.post('/sos/realtime-ticket').set('Authorization', trusted.header).expect(201);
    const socketUrl = 'ws://127.0.0.1:' + (server.address() as AddressInfo).port + '/sos/live';
    const protocols = ['ehson-sos-v1', String(token.body.ticket)];
    const client = new WebSocket(socketUrl, protocols, { handshakeTimeout: 3000 });
    try {
      const [ready] = await once(client, 'message', { signal: AbortSignal.timeout(5000) });
      expect(JSON.parse(String(ready))).toEqual({ type: 'ready' });
      const replay = new WebSocket(socketUrl, protocols, { handshakeTimeout: 3000 });
      try {
        await once(replay, 'error', { signal: AbortSignal.timeout(5000) });
      } finally {
        replay.terminate();
      }
      const signaled = once(client, 'message', { signal: AbortSignal.timeout(5000) });
      const danger = String((await create('DANGER').expect(201)).body.id);
      expect(JSON.parse(String((await signaled)[0])))
        .toEqual({ type: 'sos-update', alertId: danger, incoming: true });
      expect((await inbox(trusted.header).expect(200)).body)
        .toEqual([expect.objectContaining({ kind: 'TRUSTED', alert: expect.objectContaining({ id: danger }) })]);
      expect((await inbox(volunteer.header).expect(200)).body).toEqual([]);
      await detail(danger, volunteer.header).expect(404);
      const photo = { contentLength: 100, contentType: 'image/jpeg' };
      await action(danger, 'photo', owner.header, photo).expect(404);
      await action(danger, 'close', owner.header).expect(201);
      const alert = String((await create('STRANDED', { womenOnly: true }).expect(201)).body.id);
      await action(alert, 'photo', owner.header, photo).expect(201);
      await action(alert, 'photo/confirm', owner.header).expect(201);
      expect((await inbox(other.header).expect(200)).body).toEqual([]);
      expect((await inbox(distant.header).expect(200)).body).toEqual([]);
      expect((await inbox(volunteer.header).expect(200)).body).toHaveLength(1);
      const offer = (await detail(alert, volunteer.header).expect(200)).body;
      expect(offer).toMatchObject({ role: 'offer', photoAvailable: false, location: { accuracyMeters: 500 } });
      expect(offer.location.lat).not.toBe(point.lat);
      await signedPhoto(alert, volunteer.header).expect(404);
      await action(alert, 'accept', other.header).expect(404);
      await action(alert, 'accept', volunteer.header).expect(201);
      expect((await detail(alert, volunteer.header).expect(200)).body).toMatchObject({
        role: 'accepted',
        photoAvailable: true,
        location: { ...point, accuracyMeters: null },
      });
      expect((await detail(alert, trusted.header).expect(200)).body)
        .toMatchObject({ role: 'trusted', photoAvailable: false, location: { accuracyMeters: 500 } });
      await signedPhoto(alert, trusted.header).expect(404);
      await signedPhoto(alert, owner.header).expect(404);
      expect((await signedPhoto(alert, volunteer.header).expect(200)).headers['cache-control'])
        .toBe('private, no-store');
      const reported = await action(alert, 'abuse', volunteer.header, { reason: 'FALSE_ALERT' }).expect(201);
      const queue = await api.get('/sos/abuse').set('Authorization', admin.header).expect(200);
      const review = queue.body.find((item: { id: string }) => item.id === reported.body.id);
      expect(review).toMatchObject({ canResolve: true, alert: { id: alert }, targetId: owner.id });
      expect(review.alert).not.toHaveProperty('latitude');
      const resolve = '/sos/abuse/' + String(reported.body.id);
      await api.patch(resolve).set('Authorization', volunteer.header).send({ confirmed: true }).expect(403);
      await api.patch(resolve).set('Authorization', admin.header).send({ confirmed: true }).expect(200);
      expect(await db.sosAlert.findUnique({ where: { id: alert } }))
        .toMatchObject({ state: 'CLOSED', latitude: null, longitude: null, photoReady: false });
      expect(app.get(Storage).delete).toHaveBeenCalledWith(expect.stringMatching(/^sos-private\//));
      await signedPhoto(alert, volunteer.header).expect(404);
      await inbox(owner.header).expect(403);
      const previous = clock;
      try {
        clock = new Date(+clock + 2 * 3_600_000);
        await app.get(SosAlerts).maintain();
        const cleared = await db.sosAlert.findUnique({ where: { id: alert } });
        expect(cleared).toMatchObject({ photoKey: null });
        expect(await db.sosAvailability.findUnique({ where: { volunteerId: volunteer.id } }))
          .toMatchObject({ availableUntil: null });
      } finally {
        clock = previous;
      }
      await api.delete('/sos/contacts/trusted-by/' + owner.id).set('Authorization', trusted.header).expect(200);
      const afterRevocation = await api.get('/sos/contacts').set('Authorization', trusted.header).expect(200);
      expect(afterRevocation.body.trustedBy).toEqual([]);
    } finally {
      client.terminate();
    }
  }, 45_000);

  it('keeps child records private and processes sponsorships through fund staff', async () => {
    const admin = await auth(['ADMIN']);
    const first = await auth(['COMMISSION']);
    const second = await auth(['COMMISSION']);
    const advisor = await auth(['RELIGIOUS_ADVISOR']);
    const donor = await auth(['DONOR']);
    const outsider = await auth(['ADMIN']);
    const fund = await fixtureFund();
    const api = request(app.getHttpServer());
    for (const member of [admin, first, second, advisor]) {
      await api.patch('/orphans/staff/membership').set('Authorization', admin.header)
        .send({ fundId: fund.id, userId: member.id, assigned: true }).expect(200);
    }
    const draft = {
      fundId: fund.id, firstName: 'Fixture', ageRange: 'AGE_6_12', region: 'TOSHKENT', needs: ['FOOD'],
    };
    await api.post('/orphans').set('Authorization', outsider.header).send(draft).expect(403);
    const created = await api.post('/orphans').set('Authorization', admin.header).send(draft).expect(201);
    const id = String(created.body.id);
    const path = '/orphans/' + id;
    await api.get(path).expect(404);
    const staffDetail = '/orphans/staff/' + id;
    await api.get(staffDetail).set('Authorization', outsider.header).expect(403);
    await api.get(staffDetail).set('Authorization', first.header).expect(200);
    const step = (number: number, extra = {}) => api.post(path + '/steps').set('Authorization', admin.header)
      .send({ step: number, ...extra });
    const publish = () => api.post(path + '/publish').set('Authorization', admin.header);
    await step(2, { registryStatus: 'FOUND' }).expect(409);
    await step(1).expect(201);
    await step(2, { registryStatus: 'FOUND' }).expect(201);
    await step(3).expect(409, { code: 'GUARDIAN_CONSENT_REQUIRED' });
    const upload = await api.post(path + '/documents').set('Authorization', admin.header)
      .send({ type: 'GUARDIAN_CONSENT', contentType: 'application/pdf', contentLength: 5 }).expect(201);
    const docId = String(upload.body.id);
    const document = '/orphans/documents/' + docId;
    await api.get(document).set('Authorization', donor.header).expect(403);
    await api.get(document).set('Authorization', first.header).expect(200)
      .expect({ url: 'http://localhost/fixture-read', expiresIn: 300 });
    await api.patch(document + '/verify').set('Authorization', first.header).expect(200);
    await step(3).expect(201);
    await step(4).expect(201);
    for (const voter of [first, second]) {
      await api.post(path + '/votes').set('Authorization', voter.header).send({ approved: true }).expect(201);
    }
    await publish().expect(409, { code: 'COMMISSION_APPROVAL_REQUIRED' });
    await api.post(path + '/votes').set('Authorization', advisor.header).send({ approved: false }).expect(201);
    await publish().expect(201);
    await api.get(path).expect(200, {
      id, firstName: draft.firstName, ageRange: draft.ageRange, region: draft.region, needs: draft.needs,
    });
    expect(await db.auditLog.count({ where: { action: 'ORPHAN_PRIVATE_PROFILE_VIEWED', entityId: id } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: 'ORPHAN_DOCUMENT_VIEW', entityId: docId } })).toBe(1);

    const requestId = randomUUID();
    const start = (idempotencyId = requestId, authorization = donor.header) =>
      api.post(path + '/sponsorships').set('Authorization', authorization)
        .send({ requestId: idempotencyId, monthlyTiyin: '100000' });
    const [started, repeated] = await Promise.all([start().expect(201), start().expect(201)]);
    expect(repeated.body).toEqual(started.body);
    await start(requestId, outsider.header).expect(409);
    await start(randomUUID()).expect(409);
    expect(started.body).toMatchObject({ id: requestId, status: 'ACTIVE', monthlyTiyin: '100000' });
    expect(started.body).not.toHaveProperty('fundBankAccount');
    expect(await db.sponsorship.findUniqueOrThrow({ where: { id: requestId } })).toMatchObject({
      fundBankAccount: fund.bankAccount, providerSubscriptionId: 'mock_subscription_' + requestId,
    });
    const sponsorship = '/orphans/sponsorships/' + requestId;
    const report = { year: 2026, quarter: 4, spentTiyin: '100000', needsCovered: ['FOOD'] };
    await api.post(path + '/reports').set('Authorization', outsider.header).send(report).expect(403);
    const published = await api.post(path + '/reports').set('Authorization', admin.header).send(report).expect(201);
    await api.post(path + '/reports').set('Authorization', admin.header).send(report).expect(409);
    await api.get(sponsorship + '/reports').set('Authorization', outsider.header).expect(404);
    await api.get(sponsorship + '/reports').set('Authorization', donor.header).expect(200, [published.body]);
    await api.post(sponsorship + '/messages').set('Authorization', donor.header)
      .send({ topic: 'SUPPORT', text: 'forbidden free text' }).expect(400);
    const message = await api.post(sponsorship + '/messages').set('Authorization', donor.header)
      .send({ topic: 'SUPPORT' }).expect(201);
    const reply = '/orphans/staff/messages/' + message.body.id;
    await api.patch(reply).set('Authorization', outsider.header).send({ response: 'ACKNOWLEDGED' }).expect(403);
    const replied = await api.patch(reply).set('Authorization', admin.header).send({ response: 'ACKNOWLEDGED' }).expect(200);
    await api.get(sponsorship + '/messages').set('Authorization', donor.header).expect(200, [replied.body]);
    await api.post(sponsorship + '/cancel').set('Authorization', outsider.header).expect(404);
    await api.post(sponsorship + '/cancel').set('Authorization', donor.header).expect(201, { status: 'CANCELLED' });
    await start(randomUUID()).expect(201);
  }, 60_000);

  async function fixtureFund() {
    return db.fund.create({ data: {
      name: 'Fixture fund', legalId: randomUUID(), bankAccount: '00000000000000000002', contacts: 'example.test',
    } });
  }

  it('uses the configured annual fitr amount only for an open campaign in Ramadan', async () => {
    const api = request(app.getHttpServer());
    const donor = await auth(['BENEFICIARY']);
    const fund = await fixtureFund();
    const campaign = await db.campaign.create({ data: {
      beneficiaryId: donor.id, fundId: fund.id, title: 'Fixture fitr campaign', purpose: 'Fixture purpose',
      region: 'Test', category: 'FOOD', riskLevel: 'OTHER', targetTiyin: 3000000n,
      deadline: new Date(+clock + 10 * DAY_MS), state: 'COLLECTING',
    } });
    const keys = ['RAMADAN_START_ON', 'RAMADAN_DAYS', 'RAMADAN_FITR_CAMPAIGN_ID', 'RAMADAN_FITR_AMOUNT_TIYIN'] as const;
    const before = keys.map((key) => process.env[key]);
    try {
      process.env.RAMADAN_START_ON = '2026-02-30';
      process.env.RAMADAN_DAYS = '29';
      await api.get('/worship/ramadan').expect(200, { season: null });
      const startsOn = new Date(+clock + 5 * 60 * 60_000).toISOString().slice(0, 10);
      process.env.RAMADAN_START_ON = startsOn;
      process.env.RAMADAN_FITR_CAMPAIGN_ID = campaign.id;
      process.env.RAMADAN_FITR_AMOUNT_TIYIN = '500125';
      await api.get('/worship/ramadan').expect(200, {
        season: { startsOn, days: 29, fitr: { campaignId: campaign.id, amountTiyin: '500125' } },
      });
      await db.campaign.update({ where: { id: campaign.id }, data: { state: 'CLOSED' } });
      await api.get('/worship/ramadan').expect(200, { season: { startsOn, days: 29, fitr: null } });
    } finally {
      for (const [index, key] of keys.entries()) {
        const value = before[index];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('routes a monthly mock donation once to the highest priority campaign and keeps group totals private', async () => {
    const payer = await auth(['DONOR']);
    const member = await auth(['DONOR']);
    const outsider = await auth(['DONOR']);
    const beneficiary = await auth(['BENEFICIARY']);
    const api = request(app.getHttpServer());
    const previous = clock;
    clock = new Date('2027-01-31T12:00:00Z');
    try {
      const fund = await fixtureFund();
      const max = await db.campaign.aggregate({ _max: { priority: true } });
      const priority = (max._max.priority ?? 0) + 10;
      const campaignData = {
        fundId: fund.id, beneficiaryId: beneficiary.id, title: 'Fixture group campaign', purpose: 'Fixture purpose',
        region: 'Test', category: 'FOOD' as const, riskLevel: 'OTHER' as const, targetTiyin: 3000000n,
        deadline: new Date('2027-05-01T00:00:00Z'), state: 'COLLECTING' as const, zakatEligible: true,
      };
      const main = await db.campaign.create({ data: { ...campaignData, priority } });
      await db.campaign.create({ data: { ...campaignData, priority: priority - 1 } });
      await api.get('/donation-plans/me').expect(401);
      const enroll = () => api.post('/donation-plans/me').set('Authorization', payer.header).send({ amountTiyin: '123456' });
      const enrolled = await enroll().expect(201);
      expect(enrolled.body.nextDueAt).toBe('2027-02-27T19:00:00.000Z');
      await enroll().expect(201, enrolled.body);
      await app.get(DonationPlans).runDue();
      expect(await db.donation.count({ where: { planId: payer.id } })).toBe(0);
      clock = new Date(enrolled.body.nextDueAt);
      await Promise.all([app.get(DonationPlans).runDue(), app.get(DonationPlans).runDue()]);
      const payments = await db.donation.findMany({ where: { planId: payer.id } });
      expect(payments).toHaveLength(1);
      expect(payments[0]).toMatchObject({ amountTiyin: 123456n, campaignId: main.id, status: 'PAID', type: 'SADAQA', anonymous: true });
      const plan = await api.get('/donation-plans/me').set('Authorization', payer.header).expect(200);
      expect(plan.body.plan.nextDueAt).toBe('2027-03-30T19:00:00.000Z');
      await api.post('/donation-plans/cancel').set('Authorization', payer.header).expect(201, { active: false });
      clock = new Date(plan.body.plan.nextDueAt);
      await app.get(DonationPlans).runDue();
      expect(await db.donation.count({ where: { planId: payer.id } })).toBe(1);

      const group = await api.post('/donation-groups').set('Authorization', payer.header)
        .send({ campaignId: main.id, name: 'Fixture family', kind: 'FAMILY' }).expect(201);
      const path = '/donation-groups/' + group.body.id;
      await api.get(path).set('Authorization', outsider.header).expect(404);
      const gift = (header: string, type = 'ZAKAT') => api.post(path + '/donations').set('Authorization', header)
        .send({ type, amountTiyin: '102345' });
      await gift(outsider.header).expect(404);
      await api.post('/donation-groups/join').set('Authorization', member.header).send({ code: group.body.inviteCode }).expect(201);
      const detail = await api.get(path).set('Authorization', member.header).expect(200);
      expect(detail.body).not.toHaveProperty('inviteCode');
      expect(detail.body).not.toHaveProperty('ownerId');
      const payment = await gift(member.header).expect(201);
      const checkout = new URL(payment.body.paymentUrl);
      await api.post('/donations/webhook/mock').send({ providerTxId: payment.body.id, token: checkout.searchParams.get('token') }).expect(201);
      const summary = await api.get(path).set('Authorization', member.header).expect(200);
      expect(summary.body).toMatchObject({ paidTiyin: '102345', zakatTiyin: '102345' });
      expect(summary.body).not.toHaveProperty('donor');
      expect(await db.donation.findUniqueOrThrow({ where: { id: payment.body.id } })).toMatchObject({ anonymous: true, status: 'PAID' });
    } finally {
      clock = previous;
    }
  }, 60_000);

  it('settles concurrent callbacks once and stops allocation when the campaign is funded', async () => {
    const fund = await fixtureFund();
    const beneficiary = await auth(['BENEFICIARY']);
    const campaign = await db.campaign.create({ data: {
      fundId: fund.id, beneficiaryId: beneficiary.id, title: 'Fixture concurrent payments',
      purpose: 'Fixture purpose', region: 'Test', category: 'FOOD', riskLevel: 'OTHER',
      targetTiyin: 300_000n, deadline: new Date(+clock + DAY_MS),
      state: 'COLLECTING', announcedAt: new Date(+clock - DAY_MS),
    } });
    const api = request(app.getHttpServer());
    const payments: string[] = [];
    for (let index = 0; index < 4; index++) {
      const created = await api.post('/donations').send({
        campaignId: campaign.id, type: 'SADAQA', amountTiyin: '100000', provider: 'mock',
      }).expect(201);
      payments.push(String(created.body.id));
    }
    const confirm = (providerTxId: string) => {
      const token = createHmac('sha256', testSecret).update(providerTxId).digest('hex');
      return api.post('/donations/webhook/mock').send({ providerTxId, token }).expect(201);
    };
    const settled = await Promise.all(payments.map(confirm));
    expect(settled.map(({ body }) => body.status).sort()).toEqual([
      'PAID', 'PAID', 'PAID', 'PAID_UNALLOCATED',
    ]);
    const replays = await Promise.all(payments.map(confirm));
    expect(replays.map(({ body }) => body.status)).toEqual(settled.map(({ body }) => body.status));
    expect(await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).toMatchObject({
      state: 'FUNDED', collectedTiyin: 300_000n, zakatCollectedTiyin: 0n,
    });
  }, 60_000);

  it('reports only allocated company donations in the selected Tashkent year', async () => {
    const owner = await auth(['DONOR']);
    const member = await auth(['DONOR']);
    const outsider = await auth(['DONOR']);
    const beneficiary = await auth(['BENEFICIARY']);
    const api = request(app.getHttpServer());
    const fund = await fixtureFund();
    const details = {
      fundId: fund.id, beneficiaryId: beneficiary.id, purpose: 'Fixture purpose',
      region: 'Test', category: 'FOOD' as const, riskLevel: 'OTHER' as const, targetTiyin: 3000000n,
      deadline: new Date('2028-02-01T00:00:00Z'), state: 'COLLECTING' as const, zakatEligible: true,
    };
    const [first, second] = await Promise.all(['Fixture first campaign', 'Fixture second campaign']
      .map((title) => db.campaign.create({ data: { ...details, title } })));
    const previous = clock;
    const render = jest.spyOn(companyReport, 'renderCompanyReport');
    try {
      clock = new Date('2027-12-31T18:55:00Z');
      const create = (data: object) => api.post('/donation-groups').set('Authorization', owner.header)
        .send({ name: 'Fixture company', kind: 'COMPANY', ...data });
      await create({ campaignId: first.id }).expect(400);
      const group = await create({}).expect(201);
      const path = '/donation-groups/' + String(group.body.id);
      const gift = (header: string, data: object) =>
        api.post(path + '/donations').set('Authorization', header)
          .send({ type: 'SADAQA', amountTiyin: '100125', ...data });
      const confirm = async (result: request.Response) => {
        const token = new URL(result.body.paymentUrl).searchParams.get('token');
        await api.post('/donations/webhook/mock')
          .send({ providerTxId: result.body.id, token }).expect(201, { status: 'PAID' });
      };
      await gift(outsider.header, { campaignId: first.id }).expect(404);
      await api.post('/donation-groups/join').set('Authorization', member.header)
        .send({ code: group.body.inviteCode }).expect(201);
      await gift(member.header, {}).expect(400);
      await confirm(await gift(member.header, { campaignId: first.id }).expect(201));
      clock = new Date('2027-12-31T19:00:00Z');
      await confirm(await gift(owner.header, {
        campaignId: second.id, type: 'ZAKAT', amountTiyin: '200250',
      }).expect(201));
      await gift(member.header, { campaignId: second.id }).expect(201);
      const totals = await api.get(path).set('Authorization', member.header).expect(200);
      expect(totals.body).toMatchObject({ paidTiyin: '300375', zakatTiyin: '200250', campaignId: null });
      const report = (year: number, header: string) =>
        api.get(path + '/annual-report/' + year).set('Authorization', header).query({ locale: 'uz-Cyrl' });
      await report(2027, member.header).expect(404);
      await report(2027, outsider.header).expect(404);
      await report(2029, owner.header).expect(400);
      const file = await report(2027, owner.header).responseType('blob')
        .expect(200).expect('Cache-Control', 'private, no-store');
      expect(file.headers['content-type']).toMatch(/application\/pdf/);
      const contents = await PDFDocument.load(file.body as Buffer);
      expect(contents.getPageCount()).toBe(1);
      expect(contents.getTitle()).toBe('Йиллик эҳсон ҳисоботи 2027');
      expect(render).toHaveBeenLastCalledWith({
        name: 'Fixture company', year: 2027,
        campaigns: [{ name: first.title, sadaqa: 100125n, zakat: 0n }],
      }, 'uz-Cyrl');
      await report(2028, owner.header).expect(200);
      expect(render).toHaveBeenLastCalledWith({
        name: 'Fixture company', year: 2028,
        campaigns: [{ name: second.title, sadaqa: 0n, zakat: 200250n }],
      }, 'uz-Cyrl');
    } finally {
      clock = previous;
      render.mockRestore();
    }
  }, 60_000);

  it('redeems prepaid bread once and reserves a single monthly vendor payout', async () => {
    const admin = await auth(['ADMIN']);
    const secondAdmin = await auth(['ADMIN']);
    const partner = await auth(['DONOR']);
    const beneficiary = await auth(['BENEFICIARY']);
    const owners = await Promise.all([auth(['DONOR']), auth(['DONOR'])]);
    const fund = await fixtureFund();
    const payee = await db.payee.create({ data: {
      type: 'VENDOR', name: 'Fixture bakery', bankAccount: '20208000100000000001',
      contactUserId: partner.id,
    } });
    const campaign = await db.campaign.create({ data: {
      fundId: fund.id, payeeId: payee.id, beneficiaryId: beneficiary.id,
      title: 'Fixture prepaid goods', purpose: 'Fixture purpose', category: 'FOOD',
      riskLevel: 'OTHER', region: 'Test', state: 'APPROVED', targetTiyin: 3900000n,
      deadline: new Date('2027-01-01T00:00:00Z'),
    } });
    const api = request(app.getHttpServer());
    const previous = clock;
    try {
      clock = new Date('2026-11-30T18:00:00Z');
      const create = (header: string) => api.post('/bakery/staff/offers').set('Authorization', header)
        .send({ campaignId: campaign.id, itemName: 'Fixture bread', unitPriceTiyin: '300000' });
      await create(partner.header).expect(403);
      const offer = await create(admin.header).expect(201);
      const id = String(offer.body.id);
      const claim = (header: string) => api.post('/bakery/offers/' + id + '/claim').set('Authorization', header);
      await claim(owners[0].header).expect(409);
      await db.campaign.update({
        where: { id: campaign.id },
        data: { state: 'COLLECTING', announcedAt: new Date(+clock - 2 * DAY_MS) },
      });
      await api.post('/donations').set('Authorization', owners[0].header)
        .send({ campaignId: campaign.id, amountTiyin: '350000', type: 'SADAQA' }).expect(400);
      await api.post('/donations').set('Authorization', owners[0].header)
        .send({ campaignId: campaign.id, amountTiyin: '300000', type: 'VAQF' }).expect(400);
      const donation = await api.post('/donations').set('Authorization', owners[0].header)
        .send({ campaignId: campaign.id, amountTiyin: '300000', type: 'SADAQA' }).expect(201);
      const token = new URL(donation.body.paymentUrl).searchParams.get('token');
      await api.post('/donations/webhook/mock').send({ providerTxId: donation.body.id, token })
        .expect(201, { status: 'PAID' });
      await claim(owners[0].header).expect(409);
      await db.campaign.update({ where: { id: campaign.id }, data: { state: 'CLOSED', closedAt: clock } });
      const catalog = await api.get('/bakery/offers').expect(200);
      const available = catalog.body.find((entry: { id: string }) => entry.id === id);
      expect(available).toMatchObject({ remaining: '1', redeemable: true, bakery: 'Fixture bakery' });
      expect(available).not.toHaveProperty('contactUserId');
      const attempts = await Promise.all(owners.map(({ header }) => claim(header)));
      expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
      const winner = attempts.findIndex(({ status }) => status === 201);
      const firstCode = String(attempts[winner].body.code);
      const replacement = await claim(owners[winner].header).expect(201);
      const code = String(replacement.body.code);
      expect(code).not.toBe(firstCode);
      const redeem = (header: string, value: string) =>
        api.post('/bakery/redeem').set('Authorization', header).send({ code: value });
      await redeem(admin.header, code).expect(404);
      await redeem(partner.header, firstCode).expect(404);
      const redemptions = await Promise.all([redeem(partner.header, code), redeem(partner.header, code)]);
      expect(redemptions.map(({ status }) => status).sort()).toEqual([201, 409]);
      await claim(owners[winner].header).expect(409);
      await api.post('/payouts').set('Authorization', admin.header)
        .send({ campaignId: campaign.id, amountTiyin: '300000' }).expect(409);
      const settle = (header: string) => api.post('/bakery/staff/offers/' + id + '/settlements')
        .set('Authorization', header).send({ month: '2026-11' });
      await settle(partner.header).expect(403);
      await settle(admin.header).expect(409);
      clock = new Date('2026-11-30T19:00:00Z');
      const settlement = await settle(admin.header).expect(201);
      await settle(secondAdmin.header).expect(201, settlement.body);
      expect(settlement.body.redeemedCount).toBe(1);
      const payoutId = String(settlement.body.payoutId);
      expect(await db.payout.findUnique({ where: { id: payoutId } }))
        .toMatchObject({ payeeId: payee.id, amountTiyin: 300000n, zakatTiyin: 0n });
      const payout = (action: string, header: string) => api.post('/payouts/' + payoutId + '/' + action)
        .set('Authorization', header);
      await payout('sent', admin.header).expect(409);
      await payout('approve', admin.header).expect(201);
      await payout('approve', admin.header).expect(409);
      const approved = await payout('approve', secondAdmin.header).expect(201);
      expect(approved.body.status).toBe('APPROVED');
    } finally {
      clock = previous;
    }
  }, 60_000);

  it('restricts voice draft transcription to verified applicants in the mock environment', async () => {
    const applicant = await auth(['BENEFICIARY']);
    const pending = await auth(['BENEFICIARY']);
    const donor = await auth(['DONOR']);
    await db.user.update({ where: { id: pending.id }, data: { myidVerified: false } });
    const api = request(app.getHttpServer());
    const mode = '/voice-applications/config';
    const path = '/voice-applications/transcriptions';
    const upload = (header: string, bytes: Buffer, contentType = 'audio/pcm') =>
      api.post(path).set('Authorization', header).attach('audio', bytes, { filename: 'fixture.pcm', contentType });
    const sample = Buffer.from([0, 0, 1, 0, 2, 0, 3, 0]);
    await api.get(mode).expect(401);
    await api.get(mode).set('Authorization', donor.header).expect(403);
    await api.get(mode).set('Authorization', pending.header).expect(200, { enabled: false });
    await api.get(mode).set('Authorization', applicant.header).expect(200, { enabled: true });
    await upload(pending.header, sample).expect(403);
    await upload(applicant.header, sample, 'text/plain').expect(400);
    await upload(applicant.header, Buffer.alloc(1)).expect(400);
    await upload(applicant.header, Buffer.alloc(1_920_002)).expect(413);
    const response = await upload(applicant.header, sample).expect(201).expect('Cache-Control', 'private, no-store');
    expect(response.body).toEqual({ source: 'MOCK', text: expect.stringContaining('Sinov matni') });
    const existing = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await api.get(mode).set('Authorization', applicant.header).expect(200, { enabled: false });
      await upload(applicant.header, sample).expect(503);
    } finally {
      if (existing === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = existing;
    }
  });

  it('matches nearby blood requests from licensed facilities and checks the 60-day contact interval', async () => {
    const admin = await auth(['ADMIN']);
    const clinician = await auth(['DONOR']);
    const unrelated = await auth(['DONOR']);
    const donors = await Promise.all([auth(['DONOR']), auth(['DONOR'])]);
    const clinic = await db.payee.create({ data: {
      type: 'CLINIC', name: 'Fixture clinic', bankAccount: '20208000100000000004',
      contactUserId: clinician.id,
    } });
    const api = request(app.getHttpServer());
    const previous = clock;
    try {
      clock = new Date('2027-05-15T12:00:00Z');
      const point = { lat: 41.3, lng: 69.2 };
      const license = { payeeId: clinic.id, ...point, locationName: 'Fixture desk', licenseVerified: true };
      const enroll = (header: string, data: object) => api.post('/blood/staff/hospitals')
        .set('Authorization', header).send(data);
      await enroll(clinician.header, license).expect(403);
      await enroll(admin.header, { ...license, licenseVerified: false }).expect(400);
      const hospital = await enroll(admin.header, license).expect(201);
      const hospitalId = String(hospital.body.id);
      const requestBody = { hospitalId, bloodGroup: 'A_POS', needed: 1, expiresInHours: 48 };
      const publish = (header: string, data = requestBody) => api.post('/blood/requests')
        .set('Authorization', header).send(data);
      await publish(unrelated.header).expect(403);
      const opened = await publish(clinician.header).expect(201);
      const id = String(opened.body.id);
      const match = (header: string, data: object = {}) => api.post('/blood/matches').set('Authorization', header)
        .send({ ...point, bloodGroup: 'A_POS', ...data });
      await api.post('/blood/matches').send({ ...point, bloodGroup: 'A_POS' }).expect(401);
      const reportTooRecent = await match(donors[0].header, { lastDonatedOn: '2027-05-04' }).expect(201);
      expect(reportTooRecent.body).toMatchObject({ cooldownUntil: expect.any(String), requests: [] });
      await match(donors[0].header, { lastDonatedOn: '2027-02-30' }).expect(400);
      await match(donors[0].header, { bloodGroup: 'O_NEG' }).expect(201, { cooldownUntil: null, requests: [] });
      await match(donors[0].header, { lat: 43 }).expect(201, { cooldownUntil: null, requests: [] });
      const nearby = await match(donors[0].header).expect(201);
      expect(nearby.body.requests).toContainEqual(expect.objectContaining({ id, hospital: 'Fixture clinic' }));
      const matching = nearby.body.requests.find((entry: { id: string }) => entry.id === id);
      expect(matching).not.toHaveProperty('latitude');
      expect(matching).not.toHaveProperty('patient');
      const respond = (header: string) => api.post('/blood/requests/' + id + '/respond').set('Authorization', header)
        .send({ ...point, bloodGroup: 'A_POS' });
      const responses = await Promise.all(donors.map(({ header }) => respond(header)));
      expect(responses.map(({ status }) => status).sort()).toEqual([201, 404]);
      const winner = responses.findIndex(({ status }) => status === 201);
      const code = String(responses[winner].body.id);
      const complete = (header: string, screened = true) => api.post('/blood/responses/' + code + '/complete')
        .set('Authorization', header).send({ medicalScreeningCompleted: screened });
      await complete(unrelated.header).expect(404);
      await complete(clinician.header, false).expect(400);
      await complete(clinician.header).expect(201);
      const activity = await api.get('/blood/activity').set('Authorization', donors[winner].header).expect(200);
      expect(activity.body).toHaveLength(1);
      expect(activity.body[0]).toMatchObject({ id: code, completedAt: clock.toISOString() });
      expect(activity.body[0]).not.toHaveProperty('donorId');
      await api.get('/blood/activity').set('Authorization', unrelated.header).expect(200, []);
      const time = +clock;
      clock = new Date(time + 60 * DAY_MS - 1);
      const later = await publish(clinician.header).expect(201);
      const laterId = String(later.body.id);
      const blocked = await match(donors[winner].header).expect(201);
      expect(blocked.body).toEqual({ cooldownUntil: new Date(time + 60 * DAY_MS).toISOString(), requests: [] });
      clock = new Date(time + 60 * DAY_MS);
      const ready = await match(donors[winner].header).expect(201);
      expect(ready.body).toMatchObject({ cooldownUntil: null });
      expect(ready.body.requests).toContainEqual(expect.objectContaining({ id: laterId }));
      await api.patch('/blood/staff/hospitals/' + hospitalId).set('Authorization', admin.header)
        .send({ active: false }).expect(200);
      await publish(clinician.header).expect(403);
      const closed = await match(donors[winner].header).expect(201);
      expect(closed.body.requests).not.toContainEqual(expect.objectContaining({ id: laterId }));
    } finally {
      clock = previous;
    }
  }, 60_000);

  it('moderates in-kind listings and reserves inventory for a verified courier handover', async () => {
    const staff = await auth(['ADMIN']);
    const outsider = await auth(['ADMIN']);
    const donor = await auth(['DONOR', 'ADMIN']);
    const recipient = await auth(['BENEFICIARY']);
    const unverified = await auth(['BENEFICIARY']);
    const courier = await auth(['VOLUNTEER']);
    const replacement = await auth(['VOLUNTEER']);
    const fund = await fixtureFund();
    await db.user.update({ where: { id: unverified.id }, data: { myidVerified: false } });
    await db.fundStaff.createMany({
      data: [staff, donor].map(({ id }) => ({ fundId: fund.id, userId: id })),
    });
    await db.volunteerProfile.createMany({
      data: [courier, replacement].map(({ id }) => ({
        userId: id, region: 'TOSHKENT', skills: ['LOGISTICS'], status: 'ACTIVE',
      })),
    });
    const api = request(app.getHttpServer());
    const draft = {
      fundId: fund.id, itemName: 'Fixture books', category: 'BOOKS', unit: 'ITEM',
      quantity: 1, region: 'TOSHKENT',
    };
    const postListing = (direction: string, header: string) =>
      api.post('/natura/listings').set('Authorization', header).send({ ...draft, direction });
    await postListing('REQUEST', unverified.header).expect(403);
    const offer = await postListing('OFFER', donor.header).expect(201);
    const requestListing = await postListing('REQUEST', recipient.header).expect(201);
    const offerId = String(offer.body.id);
    const requestId = String(requestListing.body.id);
    const index = () => api.get('/natura/listings').expect(200);
    expect((await index()).body).not.toContainEqual(expect.objectContaining({ id: offerId }));
    const review = (id: string, header: string) =>
      api.patch('/natura/staff/listings/' + id).set('Authorization', header).send({ approved: true });
    await review(offerId, donor.header).expect(403);
    await review(offerId, outsider.header).expect(403);
    await review(offerId, staff.header).expect(200);
    await review(requestId, staff.header).expect(200);
    const listed = (await index()).body.find((entry: { id: string }) => entry.id === offerId);
    expect(listed).toMatchObject({ quantity: 1, reservedQuantity: 0 });
    expect(listed).not.toHaveProperty('ownerId');
    const payload = {
      offerId, requestId, quantity: 1, volunteerId: courier.id,
      pickupSite: 'Fixture depot A', deliverySite: 'Fixture depot B',
    };
    const assign = () => api.post('/natura/staff/deliveries').set('Authorization', staff.header).send(payload);
    const competing = await Promise.all([assign(), assign()]);
    expect(competing.map(({ status }) => status).sort()).toEqual([201, 409]);
    const first = String(competing.find(({ status }) => status === 201)!.body.id);
    const cancel = (id: string) => api.post('/natura/staff/deliveries/' + id + '/cancel').set('Authorization', staff.header);
    await cancel(first).expect(201, { state: 'CANCELLED' });
    expect((await index()).body).toContainEqual(expect.objectContaining({ id: offerId, reservedQuantity: 0 }));
    const assigned = await assign().expect(201);
    const id = String(assigned.body.id);
    const mine = async (header: string) => {
      const data = await api.get('/natura/deliveries').set('Authorization', header)
        .expect(200).expect('Cache-Control', 'private, no-store');
      return data.body.find((entry: { id: string }) => entry.id === id);
    };
    const from = await mine(donor.header);
    expect(from).toMatchObject({ role: 'OFFER', pickupSite: payload.pickupSite, handoverCode: expect.any(String) });
    expect(from).not.toHaveProperty('deliverySite');
    const to = await mine(recipient.header);
    expect(to).toMatchObject({ role: 'REQUEST', deliverySite: payload.deliverySite, handoverCode: expect.any(String) });
    expect(to).not.toHaveProperty('pickupSite');
    expect(await mine(courier.header)).toMatchObject({
      role: 'VOLUNTEER', pickupSite: payload.pickupSite, deliverySite: payload.deliverySite, handoverCode: null,
    });
    expect(await mine(outsider.header)).toBeUndefined();
    const handover = (step: string, code: string, header: string) =>
      api.post('/natura/deliveries/' + id + '/' + step).set('Authorization', header).send({ code });
    await handover('dropoff', to.handoverCode, courier.header).expect(409);
    await handover('pickup', to.handoverCode, courier.header).expect(403);
    await handover('pickup', from.handoverCode, courier.header).expect(201, { state: 'PICKED_UP' });
    await cancel(id).expect(409);
    await api.patch('/natura/staff/deliveries/' + id).set('Authorization', staff.header)
      .send({ volunteerId: replacement.id }).expect(200, { state: 'PICKED_UP' });
    expect(await mine(courier.header)).toBeUndefined();
    await handover('dropoff', to.handoverCode, courier.header).expect(404);
    await handover('dropoff', to.handoverCode, replacement.header).expect(201, { state: 'DELIVERED' });
    expect(await mine(recipient.header)).toMatchObject({ state: 'DELIVERED', handoverCode: null });
    expect((await index()).body).not.toContainEqual(expect.objectContaining({ id: offerId }));
  }, 60_000);

  it('publishes only provisional inheritance calculations with exact integer amounts', async () => {
    const api = request(app.getHttpServer());
    const inheritance = (body: object) => api.post('/inheritance/calculate').send(body);
    const value = { netEstateTiyin: '110011', heirs: { wives: 1, daughters: 1 }, otherHeirs: false };
    const sample = await inheritance(value).expect(201).expect('Cache-Control', 'no-store');
    expect(sample.body).toMatchObject({
      ok: true, reviewStatus: 'PENDING_EXPERTISE', adjustment: 'RADD', undistributedTiyin: '0',
      heirs: [
        { heir: 'wives', amountTiyin: '13751', share: { numerator: '1', denominator: '8' } },
        { heir: 'daughters', amountTiyin: '96260', share: { numerator: '7', denominator: '8' } },
      ],
    });
    await inheritance({ ...value, netEstateTiyin: '-1' }).expect(400);
    await inheritance({ ...value, heirs: ['wives'] }).expect(400);
    const unknown = await inheritance({ ...value, heirs: { nieces: 2 } }).expect(201);
    expect(unknown.body).toMatchObject({ ok: false, error: 'INHERITANCE_INVALID' });
    const expert = await inheritance({ ...value, otherHeirs: true }).expect(201);
    expect(expert.body).toMatchObject({ ok: false, error: 'INHERITANCE_REVIEW_REQUIRED' });
  });

  it('accepts GPS evidence from an assigned MyID volunteer and credits hours after independent approval', async () => {
    const applicant = await auth(['BENEFICIARY']);
    const volunteer = await auth(['DONOR', 'ADMIN']);
    const unverified = await auth(['DONOR']);
    const admin = await auth(['ADMIN']);
    await db.user.update({ where: { id: unverified.id }, data: { myidVerified: false } });
    const fund = await fixtureFund();
    const campaign = await db.campaign.create({ data: {
      fundId: fund.id, beneficiaryId: applicant.id, title: 'Fixture visit', purpose: 'Fixture purpose',
      deadline: new Date(+clock + 4 * DAY_MS), region: 'Test', category: 'OTHER', riskLevel: 'OTHER',
      targetTiyin: 100000n, state: 'DOCS_VERIFIED',
    } });
    const api = request(app.getHttpServer());
    const profile = { region: 'TOSHKENT', skills: ['FIELD_VISIT'] };
    const register = (header: string) => api.post('/volunteers/me').set('Authorization', header).send(profile);
    await register(unverified.header).expect(403);
    const registered = await register(volunteer.header).expect(201);
    expect(registered.body).toMatchObject({ status: 'PENDING', serviceMinutes: 0 });
    const assign = (volunteerId: string) => api.post('/volunteers/visits').set('Authorization', admin.header)
      .send({ campaignId: campaign.id, volunteerId });
    await assign(volunteer.id).expect(403);
    await assign(applicant.id).expect(403);
    await api.patch('/volunteers/staff/' + volunteer.id).set('Authorization', unverified.header)
      .send({ status: 'ACTIVE' }).expect(403);
    await api.patch('/volunteers/staff/' + volunteer.id).set('Authorization', admin.header)
      .send({ status: 'ACTIVE' }).expect(200);
    const assigned = await assign(volunteer.id).expect(201);
    await assign(volunteer.id).expect(409);
    const path = '/volunteers/visits/' + assigned.body.id;
    const evidence = { lat: 41.3, lng: 69.2, note: 'Fixture report', serviceMinutes: 75 };
    const review = (header: string) => api.post(path + '/review').set('Authorization', header)
      .send({ approved: true, rating: 5 });
    await review(admin.header).expect(409);
    await api.post(path + '/report').set('Authorization', applicant.header).send(evidence).expect(404);
    const submitted = await api.post(path + '/report').set('Authorization', volunteer.header).send(evidence).expect(201);
    expect(submitted.body).toMatchObject({ status: 'SUBMITTED', submittedAt: clock.toISOString() });
    expect(submitted.body).not.toHaveProperty('latitude');
    await api.get(path).set('Authorization', applicant.header).expect(404);
    const detail = await api.get(path).set('Authorization', admin.header).expect(200);
    expect(detail.body).toMatchObject({ latitude: evidence.lat, longitude: evidence.lng });
    await review(volunteer.header).expect(403);
    await api.post(`/verification/${campaign.id}/steps`).set('Authorization', admin.header)
      .send({ step: 4, result: true }).expect(409, { code: 'FIELD_VISIT_REVIEW_REQUIRED' });
    await review(admin.header).expect(201);
    await review(admin.header).expect(409);
    const me = await api.get('/volunteers/me').set('Authorization', volunteer.header).expect(200);
    expect(me.body.profile).toMatchObject({ serviceMinutes: 75, ratingTotal: 5, ratingCount: 1 });
    const gps = await db.$queryRaw<{ lat: number; lng: number }[]>`
      SELECT ST_Y(gps::geometry) AS lat, ST_X(gps::geometry) AS lng
      FROM "VerificationStep" WHERE "campaignId" = ${campaign.id} AND step = 4`;
    expect(gps).toEqual([{ lat: evidence.lat, lng: evidence.lng }]);
    await api.post(`/campaigns/${campaign.id}/transition`).set('Authorization', admin.header)
      .send({ to: 'FIELD_VERIFIED' }).expect(201);
  }, 60_000);

  it('moderates Hashar events, enforces capacity and geofence, and issues a private certificate', async () => {
    const organizer = await auth(['ADMIN']);
    const moderator = await auth(['ADMIN']);
    const first = await auth(['VOLUNTEER']);
    const second = await auth(['VOLUNTEER']);
    const missingSkill = await auth(['VOLUNTEER']);
    await db.volunteerProfile.createMany({ data: [first, second, missingSkill].map(({ id }) => ({
      userId: id, status: 'ACTIVE', region: 'TOSHKENT',
      skills: id === missingSkill.id ? ['LOGISTICS'] : ['EVENT_SUPPORT'],
    })) });
    const api = request(app.getHttpServer());
    const previousClock = clock;
    const starts = new Date(+clock + DAY_MS);
    const time = { startsAt: starts.toISOString(), endsAt: new Date(+starts + 60 * 60_000).toISOString() };
    const geo = { lat: 41.3, lng: 69.2 };
    const created = await api.post('/hashar').set('Authorization', organizer.header).send({
      title: 'Fixture event', description: 'Fixture Hashar', organizerName: 'Fixture group',
      locationName: 'Fixture location', slots: 1, requiredSkills: ['EVENT_SUPPORT'], ...geo, ...time,
    }).expect(201);
    const id = String(created.body.id);
    const path = '/hashar/' + id;
    await api.get(path).expect(404);
    const moderate = (header: string) => api.patch('/hashar/staff/' + id).set('Authorization', header).send({ status: 'PUBLISHED' });
    await moderate(organizer.header).expect(403);
    await moderate(moderator.header).expect(200);
    const published = await api.get(path).expect(200);
    expect(published.body).not.toHaveProperty('organizerId');
    const register = (header: string) => api.post(path + '/rsvp').set('Authorization', header);
    await register(missingSkill.header).expect(403, { code: 'HASHAR_SKILLS_REQUIRED' });
    const outcomes = await Promise.all([register(first.header), register(second.header)]);
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([201, 409]);
    const [participant, outsider] = outcomes[0].status === 201 ? [first, second] : [second, first];
    await register(participant.header).expect(201);
    await api.post(path + '/withdraw').set('Authorization', participant.header).expect(201);
    await register(participant.header).expect(201);
    const point = { ...geo, accuracy: 12 };
    const check = (action: 'check-in' | 'check-out', point: object, header = participant.header) =>
      api.post(path + '/' + action).set('Authorization', header).send(point);
    await check('check-in', point).expect(409);
    await api.get(path + '/certificate').set('Authorization', participant.header).expect(404);
    try {
      clock = starts;
      await check('check-in', point, outsider.header).expect(404);
      await check('check-in', { ...point, lat: 41.31 }).expect(403, { code: 'HASHAR_OUTSIDE_LOCATION' });
      await check('check-in', { ...point, accuracy: 200 }).expect(400);
      await check('check-in', point).expect(201);
      await check('check-out', point).expect(409);
      clock = new Date(+starts + 35 * 60_000);
      const done = await check('check-out', point).expect(201);
      expect(done.body).toMatchObject({ status: 'COMPLETED', serviceMinutes: 35 });
      await check('check-out', point).expect(201);
      const profile = await api.get('/volunteers/me').set('Authorization', participant.header).expect(200);
      expect(profile.body.profile.serviceMinutes).toBe(35);
      await api.get(path + '/certificate').set('Authorization', outsider.header).expect(404);
      const certificate = await api.get(path + '/certificate').set('Authorization', participant.header)
        .query({ locale: 'uz-Cyrl' }).responseType('blob').expect('Content-Type', /application\/pdf/).expect(200);
      expect(certificate.headers['cache-control']).toContain('no-store');
      const pdf = await PDFDocument.load(certificate.body as Buffer);
      expect(pdf.getPageCount()).toBe(1);
      expect(pdf.getTitle()).toBe('Иштирок сертификати');
    } finally {
      clock = previousClock;
    }
  }, 60_000);

  it('requires a verified university contract and reserves payouts for universities', async () => {
    const applicant = await auth(['BENEFICIARY']);
    const reviewer = await auth(['COMMISSION']);
    const admin = await auth(['ADMIN']);
    const secondAdmin = await auth(['ADMIN']);
    const fund = await fixtureFund();
    const university = await db.payee.create({ data: {
      name: 'Fixture university', type: 'UNIVERSITY', bankAccount: '00000000000000000003',
    } });
    const vendor = await db.payee.create({ data: {
      name: 'Fixture vendor', type: 'VENDOR', bankAccount: '00000000000000000004',
    } });
    const api = request(app.getHttpServer());
    const draft = {
      title: 'Fixture education', purpose: 'Fixture purpose', region: 'Test', category: 'STUDENT_CONTRACT',
      riskLevel: 'OTHER', targetTiyin: '100000', deadline: new Date(+clock + 4 * DAY_MS).toISOString(), fundId: fund.id,
    };
    await api.post('/campaigns').set('Authorization', applicant.header)
      .send({ ...draft, payeeId: vendor.id }).expect(409, { code: 'UNIVERSITY_PAYEE_REQUIRED' });
    const created = await api.post('/campaigns').set('Authorization', applicant.header).send(draft).expect(201);
    const id = String(created.body.id);
    const path = '/campaigns/' + id;
    const assign = (payeeId: string) => api.patch(path + '/payee').set('Authorization', admin.header).send({ payeeId });
    await assign(vendor.id).expect(409);
    await assign(university.id).expect(200);
    await api.put('/payees/' + university.id).set('Authorization', admin.header)
      .send({ type: 'VENDOR', name: university.name, bankAccount: university.bankAccount }).expect(409);
    const upload = (type: string) => api.post(path + '/documents').set('Authorization', applicant.header)
      .send({ type, contentType: 'application/pdf', contentLength: 5 }).expect(201);
    const generic = await upload('SUPPORTING_DOCUMENT');
    const contract = await upload('UNIVERSITY_CONTRACT');
    await api.post(path + '/submit').set('Authorization', applicant.header).expect(201);
    const verify = (docId: string, verified: boolean) => api.patch('/verification/documents/' + docId)
      .set('Authorization', reviewer.header).send({ verified }).expect(200);
    const step = (number: number) => api.post(`/verification/${id}/steps`).set('Authorization', reviewer.header)
      .send({ step: number, result: true });
    const move = (to: string, extra = {}) => api.post(path + '/transition').set('Authorization', reviewer.header)
      .send({ to, ...extra });
    await step(1).expect(201);
    await move('AUTO_CHECKED').expect(201);
    await verify(generic.body.id, true);
    await step(3).expect(409, { code: 'UNIVERSITY_CONTRACT_REQUIRED' });
    await verify(contract.body.id, true);
    await step(3).expect(201);
    await verify(contract.body.id, false);
    await move('DOCS_VERIFIED', { registryStatus: 'SKIPPED' }).expect(409);
    await verify(contract.body.id, true);
    await step(3).expect(201);
    await move('DOCS_VERIFIED', { registryStatus: 'SKIPPED' }).expect(201);

    const createPayout = () => api.post('/payouts').set('Authorization', admin.header)
      .send({ campaignId: id, amountTiyin: '100000' });
    await db.campaign.update({ where: { id }, data: { state: 'CLOSED', collectedTiyin: 100000n, payeeId: vendor.id } });
    await createPayout().expect(409, { code: 'UNIVERSITY_PAYEE_REQUIRED' });
    await db.campaign.update({ where: { id }, data: { payeeId: university.id } });
    const payout = await createPayout().expect(201);
    const payoutPath = '/payouts/' + payout.body.id;
    await api.post(payoutPath + '/approve').set('Authorization', admin.header).expect(201);
    await api.post(payoutPath + '/approve').set('Authorization', admin.header).expect(409);
    await api.post(payoutPath + '/approve').set('Authorization', secondAdmin.header).expect(201);
    await api.post(payoutPath + '/sent').set('Authorization', admin.header).expect(201);
    expect(payout.body.payeeId).toBe(university.id);
  }, 60_000);

  it('applies verification, announcement, idempotent payment, reporting, and payout rules', async () => {
    const beneficiary = await auth(['BENEFICIARY', 'COMMISSION', 'ADMIN']);
    const otherBeneficiary = await auth(['BENEFICIARY']);
    const first = await auth(['COMMISSION']);
    const second = await auth(['COMMISSION']);
    const advisor = await auth(['RELIGIOUS_ADVISOR']);
    const adminA = await auth(['ADMIN']);
    const adminB = await auth(['ADMIN']);
    const donor = await auth(['DONOR']);
    const telegramId = String(randomInt(1, 2 ** 46 - 1));
    const fund = await db.fund.create({
      data: {
        name: 'Test',
        legalId: fakeId,
        bankAccount: '00000000000000000000',
        contacts: 'example.test',
      },
    });
    const payee = await db.payee.create({
      data: {
        name: 'Test clinic',
        type: 'CLINIC',
        bankAccount: '00000000000000000001',
      },
    });
    const api = request(app.getHttpServer());

    const created = await api
      .post('/campaigns')
      .set('Authorization', beneficiary.header)
      .send({
        title: 'Test campaign',
        purpose: 'Test purpose',
        region: 'Test',
        category: 'MEDICAL',
        riskLevel: 'HEALTH',
        targetTiyin: '100000',
        deadline: new Date(+clock + 4 * DAY_MS).toISOString(),
        fundId: fund.id,
        payeeId: payee.id,
      })
      .expect(201);
    const id = String(created.body.id);
    const upload = (header: string, contentLength = 12 * 1024 * 1024) =>
      api.post('/campaigns/' + id + '/documents').set('Authorization', header)
        .send({ type: 'TEST', contentType: 'image/heic', contentLength });
    await upload(otherBeneficiary.header).expect(404);
    await upload(beneficiary.header, 16 * 1024 * 1024).expect(400);
    const doc = await upload(beneficiary.header).expect(201);
    await api.get('/campaigns/' + id + '/documents').set('Authorization', otherBeneficiary.header).expect(404);
    const documents = await api.get('/campaigns/' + id + '/documents').set('Authorization', beneficiary.header).expect(200);
    expect(documents.body).toEqual([{ id: doc.body.id, type: 'TEST', verified: false }]);
    await api.get('/verification/documents/' + doc.body.id).set('Authorization', otherBeneficiary.header).expect(403);
    await api.put('/payees/' + payee.id).set('Authorization', adminA.header)
      .send({ type: payee.type, name: payee.name, bankAccount: payee.bankAccount, contactUserId: beneficiary.id })
      .expect(403);
    await api.get('/campaigns/' + id).expect(404);
    await api
      .get('/verification/' + id)
      .set('Authorization', donor.header)
      .expect(403);
    await api
      .post('/campaigns/' + id + '/submit')
      .set('Authorization', beneficiary.header)
      .expect(201);
    const move = (to: string, authorization = first.header, extras = {}) =>
      api
        .post('/campaigns/' + id + '/transition')
        .set('Authorization', authorization)
        .send({ to, ...extras });
    const step = (step: number) =>
      api
        .post('/verification/' + id + '/steps')
        .set('Authorization', first.header)
        .send({ step, result: true });
    await move('AUTO_CHECKED').expect(409);
    await step(1).set('Authorization', beneficiary.header).expect(403);
    await step(1).expect(201);
    await move('AUTO_CHECKED').expect(201);
    await step(2).expect(201);
    await move('REGISTRY_CHECKED', first.header, {
      registryStatus: 'NOT_FOUND',
    }).expect(201);
    await api
      .patch('/verification/documents/' + doc.body.id)
      .set('Authorization', first.header)
      .send({ verified: true })
      .expect(200);
    await step(3).expect(201);
    await move('DOCS_VERIFIED').expect(201);
    await upload(beneficiary.header).expect(409);
    await step(4).expect(201);
    await move('FIELD_VERIFIED').expect(201);
    await move('APPROVED').expect(409);
    await api.post('/verification/' + id + '/votes').set('Authorization', beneficiary.header)
      .send({ approved: true }).expect(403);
    for (const voter of [first, second, advisor]) {
      await api
        .post('/verification/' + id + '/votes')
        .set('Authorization', voter.header)
        .send({ approved: true })
        .expect(201);
    }
    await api
      .patch('/verification/' + id + '/zakat')
      .set('Authorization', advisor.header)
      .send({ zakatEligible: true })
      .expect(200);
    await move('APPROVED').expect(201);
    await move('ANNOUNCED', adminA.header).expect(201);
    const published = await api.get('/campaigns/' + id).expect(200);
    expect(published.body).not.toHaveProperty('documents');
    expect(published.body.fund).toHaveProperty('bankAccount');
    const botRequest = (path: string, data?: object) =>
      api.post('/telegram/bot/' + path).set('x-ehson-telegram-key', testSecret).send(data ?? {});
    const delivery = (await botRequest('publications/claim').expect(201)).body.publication;
    expect(delivery.id).toEqual(expect.any(String));
    expect((await botRequest('publications/claim').expect(201)).body.publication).toBeNull();
    const finished = { id: delivery.id, attemptId: delivery.attemptId, outcome: 'SENT' };
    expect((await botRequest('publications/finish', finished).expect(201)).body.recorded).toBe(true);
    expect((await botRequest('publications/finish', finished).expect(201)).body.recorded).toBe(false);
    const donate = (amountTiyin = '100000') =>
      api
        .post('/donations')
        .set('Authorization', donor.header)
        .send({ campaignId: id, type: 'ZAKAT', amountTiyin });
    await donate().expect(400);
    const jobs = app.get(CampaignService);
    clock = new Date(+clock + DAY_MS - 1);
    await jobs.process(id, false);
    expect((await db.campaign.findUniqueOrThrow({ where: { id } })).state).toBe(
      'ANNOUNCED',
    );
    clock = new Date(+clock + 1);
    await jobs.process(id, false);
    const telegramFields = {
      auth_date: String(+clock / 1000),
      user: JSON.stringify({ id: Number(telegramId) }),
    };
    const telegramSecret = createHmac('sha256', 'WebAppData').update(telegramToken).digest();
    const hash = createHmac('sha256', telegramSecret)
      .update('auth_date=' + telegramFields.auth_date + '\nuser=' + telegramFields.user)
      .digest('hex');
    const initData = new URLSearchParams({ ...telegramFields, hash }).toString();
    expect((await api.post('/telegram/session').send({ initData }).expect(201)).body.linked).toBe(false);
    await api.post('/telegram/bot/contact').send({ telegramId, phone: donor.phone }).expect(401);
    await botRequest('contact', { telegramId, phone: donor.phone }).expect(201);
    expect((await api.post('/telegram/session').send({ initData }).expect(201)).body.linked).toBe(true);
    const telegramPayment = await api.post('/telegram/donations').send({
      initData, campaignId: id, type: 'ZAKAT', amountTiyin: '100000',
    }).expect(201);
    expect(await db.donation.findUnique({ where: { id: telegramPayment.body.id } }))
      .toMatchObject({ donorId: donor.id, anonymous: true });
    const donation = await donate('125000').expect(201);
    const late = await donate().expect(201);
    const refund = await donate().expect(201);
    const pay = (providerTxId: string) => {
      const token = createHmac('sha256', testSecret).update(providerTxId).digest('hex');
      return api
        .post('/donations/webhook/mock')
        .send({ providerTxId, token })
        .expect(201);
    };
    await Promise.all([pay(donation.body.id), pay(donation.body.id)]);
    for (const pending of [late, refund]) {
      const results = await Promise.all([pay(pending.body.id), pay(pending.body.id)]);
      expect(results.map((response) => response.body.status)).toEqual(['PAID_UNALLOCATED', 'PAID_UNALLOCATED']);
      expect(await db.auditLog.count({
        where: { entityId: pending.body.id, action: 'DONATION_UNALLOCATED' },
      })).toBe(1);
    }
    expect(
      await db.campaign.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      state: 'FUNDED',
      collectedTiyin: 125_000n,
      zakatCollectedTiyin: 125_000n,
    });
    await jobs.process(id, false);
    expect((await api.get('/campaigns/' + id)).body.closingSummary).toBeNull();
    await jobs.process(id, false);
    expect((await api.get('/campaigns/' + id)).body.closingSummary).toEqual({
      totalTiyin: '125000',
      zakatTiyin: '125000',
      donorCount: 1,
      overshootTiyin: '25000',
    });
    const publications = await db.telegramPublication.findMany({ where: { campaignId: id } });
    expect(publications.map((publication) => publication.kind).sort()).toEqual(['ANNOUNCED', 'REPORTED']);
    expect(publications.find((publication) => publication.kind === 'ANNOUNCED')?.text)
      .toContain(fund.bankAccount);
    const target = await db.campaign.create({
      data: {
        beneficiaryId: otherBeneficiary.id,
        fundId: fund.id,
        title: 'Another test campaign', purpose: 'Test purpose',
        region: 'Test', category: 'MEDICAL', riskLevel: 'HEALTH',
        targetTiyin: 200_000n, deadline: new Date(+clock + DAY_MS),
        state: 'COLLECTING', announcedAt: new Date(+clock - DAY_MS),
      },
    });
    const resolve = (id: string, header: string, action: string, targetCampaignId?: string) =>
      api.post('/donations/' + id + '/resolve').set('Authorization', header).send({ action, targetCampaignId });
    await api.get('/donations/unallocated').set('Authorization', donor.header).expect(403);
    const pending = await api.get('/donations/unallocated').set('Authorization', adminA.header).expect(200);
    expect(pending.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: late.body.id })]));
    await resolve(late.body.id, adminA.header, 'REALLOCATE', target.id).expect(409);
    await db.campaign.update({ where: { id: target.id }, data: { zakatEligible: true } });
    await resolve(late.body.id, adminA.header, 'REALLOCATE', target.id).expect(201);
    await resolve(late.body.id, adminA.header, 'REALLOCATE', target.id).expect(409);
    await resolve(late.body.id, adminB.header, 'REFUND').expect(409);
    await resolve(late.body.id, adminB.header, 'REALLOCATE', target.id).expect(201);
    expect((await pay(late.body.id)).body.status).toBe('PAID');
    expect(await db.campaign.findUnique({ where: { id: target.id } })).toMatchObject({
      collectedTiyin: 100_000n, zakatCollectedTiyin: 100_000n,
    });
    await resolve(refund.body.id, adminA.header, 'REFUND').expect(201);
    await resolve(refund.body.id, adminB.header, 'REFUND').expect(201);
    expect((await pay(refund.body.id)).body.status).toBe('REFUNDED');
    const payout = await api
      .post('/payouts')
      .set('Authorization', adminA.header)
      .send({ campaignId: id, amountTiyin: '100000', zakatTiyin: '100000' })
      .expect(201);
    const approve = (header: string) =>
      api
        .post('/payouts/' + payout.body.id + '/approve')
        .set('Authorization', header);
    await approve(beneficiary.header).expect(403);
    await approve(adminA.header).expect(201);
    await approve(adminA.header).expect(409);
    await approve(adminB.header).expect(201);
    await api
      .post('/payouts/' + payout.body.id + '/sent')
      .set('Authorization', adminB.header)
      .expect(201);
    expect(
      await db.auditLog.count({
        where: { entityId: id, action: 'CAMPAIGN_TRANSITION' },
      }),
    ).toBe(11);
  }, 60_000);
});

import { execFileSync } from 'node:child_process';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { DAY_MS, type Role } from '@ehson/shared';
import request from 'supertest';
import { AppModule } from './app';
import { CampaignService } from './campaigns';
import { Clock, Database } from './core';
import { configure } from './main';
import { Khatms } from './khatms';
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
    configure(app);
    await app.init();
    db = app.get(Database);
    jwt = app.get(JwtService);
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

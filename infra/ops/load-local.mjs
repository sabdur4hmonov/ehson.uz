import { performance } from 'node:perf_hooks';

const base = new URL(process.env.LOAD_API_URL ?? 'http://127.0.0.1:3101');
if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) ||
    base.pathname !== '/' || base.username || base.password || base.search || base.hash) {
  throw new Error('The load check requires a loopback HTTP API');
}
const campaignId = process.env.LOAD_CAMPAIGN_ID;
if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(campaignId ?? '')) {
  throw new Error('Set LOAD_CAMPAIGN_ID to a campaign in a disposable seed database');
}

const amountTiyin = 100_000n;
const campaignPath = `/campaigns/${campaignId}`;

async function json(path, status, body) {
  const response = await fetch(new URL(path, base), {
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (response.status !== status) {
    const { code } = await response.json().catch(() => ({}));
    const reason = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? ` ${code}` : '';
    throw new Error(`Unexpected response status ${response.status}${reason}`);
  }
  return response.json();
}

async function checkout() {
  const { id, paymentUrl } = await json('/donations', 201, {
    campaignId, amountTiyin: String(amountTiyin), type: 'SADAQA', provider: 'mock',
  });
  const url = new URL(paymentUrl);
  const token = url.searchParams.get('token');
  if (url.origin !== base.origin || url.pathname !== `/donations/mock/${id}` || !/^[0-9a-f]{64}$/.test(token ?? '')) {
    throw new Error('Expected a local mock payment URL');
  }
  return { providerTxId: id, token };
}

async function sample(name, count, concurrency, run) {
  const elapsed = [];
  const errors = {};
  let next = 0;
  const start = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < count) {
      const index = next++;
      const requestStart = performance.now();
      try {
        await run(index);
        elapsed.push(performance.now() - requestStart);
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Unknown failure';
        errors[reason] = (errors[reason] ?? 0) + 1;
      }
    }
  }));
  elapsed.sort((a, b) => a - b);
  const summary = {
    name, count, concurrency, successful: elapsed.length, errors,
    p95Ms: elapsed.length ? Math.round(elapsed[Math.ceil(elapsed.length * 0.95) - 1]) : null,
    requestsPerSecond: Math.round(count * 1_000 / (performance.now() - start)),
  };
  console.log(JSON.stringify(summary));
  if (elapsed.length !== count) throw new Error(`${name} did not pass`);
}

const before = await json(campaignPath, 200);
if (before.state !== 'COLLECTING') throw new Error('The fixture campaign must be collecting');
const callbacks = [];
for (let index = 0; index < 40; index++) callbacks.push(await checkout());

await sample('feed', 100, 8, async () => {
  const feed = await json('/campaigns', 200);
  if (!Array.isArray(feed) || !feed.some(({ id }) => id === campaignId)) throw new Error('Campaign missing from feed');
});
async function confirm(index) {
  const result = await json('/donations/webhook/mock', 201, callbacks[index]);
  if (result.status !== 'PAID') throw new Error('Mock payment was not allocated');
}
await sample('mock webhook new', callbacks.length, 3, confirm);
await sample('mock webhook replay', callbacks.length, 8, confirm);

const after = await json(campaignPath, 200);
if (BigInt(after.collectedTiyin) - BigInt(before.collectedTiyin) !== amountTiyin * BigInt(callbacks.length)) {
  throw new Error('Campaign total differs from the number of unique callbacks');
}

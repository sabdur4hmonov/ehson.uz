import { fileURLToPath } from 'node:url';

export default {
  output: process.env.NEXT_STANDALONE === '1' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  experimental: { serverActions: { bodySizeLimit: '12mb' } },
};

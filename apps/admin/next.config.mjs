import { fileURLToPath } from 'node:url';

export default {
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  experimental: { serverActions: { bodySizeLimit: '12mb' } },
};

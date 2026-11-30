import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const envFile = process.env.PRODUCTION_ENV_FILE ?? 'infra/.env.production';
const backupDir = resolve(repository, process.env.BACKUP_DIR ?? 'infra/backups');
const options = { cwd: repository, env: { ...process.env, BACKUP_DIR: backupDir } };
const [action, name, database, bucketPrefix] = process.argv.slice(2);

function compose(args, streams = 'inherit') {
  return spawn('docker', [
    'compose', '--env-file', envFile, '-f', 'infra/docker-compose.prod.yml', ...args,
  ], { ...options, stdio: streams });
}

async function finished(child) {
  const [code] = await once(child, 'close');
  if (code !== 0) throw new Error('Docker Compose operation failed');
}

async function files(directory, subdirectory = '') {
  const rows = [];
  const entries = await readdir(join(directory, subdirectory), { withFileTypes: true });
  for (const entry of entries) {
    const path = subdirectory ? subdirectory + '/' + entry.name : entry.name;
    if (entry.isDirectory()) rows.push(...await files(directory, path));
    else if (entry.isFile()) rows.push(path);
    else throw new Error('Snapshot contains an unsupported file type');
  }
  return rows;
}

async function manifest(directory) {
  const paths = (await files(directory)).filter((path) => path !== 'manifest.json').sort();
  if (!paths.includes('postgres.dump')) throw new Error('PostgreSQL archive is missing');
  const rows = [];
  for (const file of paths) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(join(directory, file))) hash.update(chunk);
    rows.push({ file, sha256: hash.digest('hex') });
  }
  return JSON.stringify(rows, null, 2) + '\n';
}

async function backup(directory) {
  await mkdir(backupDir, { recursive: true, mode: 0o700 });
  await mkdir(directory, { mode: 0o700 });
  const dump = compose([
    'exec', '-T', 'db', 'pg_dump', '--format=custom', '--no-owner', '--no-acl', '-U', 'ehson', '-d', 'ehson',
  ], ['ignore', 'pipe', 'inherit']);
  await Promise.all([
    finished(dump),
    pipeline(dump.stdout, createWriteStream(join(directory, 'postgres.dump'), { flags: 'wx', mode: 0o600 })),
  ]);
  await finished(compose(['run', '-T', '--rm', '--no-deps', 'storage-backup', 'backup', name]));
  await writeFile(join(directory, 'manifest.json'), await manifest(directory), { flag: 'wx', mode: 0o600 });
}

async function restoreTest(directory) {
  if (!/^[a-z][a-z0-9_]{1,46}_restore_test$/.test(database ?? '') ||
      !/^ehson-restore-[a-z0-9-]{1,40}$/.test(bucketPrefix ?? '')) {
    throw new Error('Provide an unused _restore_test database and ehson-restore- bucket prefix');
  }
  const expected = await readFile(join(directory, 'manifest.json'), 'utf8');
  if (expected !== await manifest(directory)) throw new Error('Snapshot checksum mismatch');
  await finished(compose(['exec', '-T', 'db', 'createdb', '-U', 'ehson', database]));
  const restore = compose([
    'exec', '-T', 'db', 'pg_restore', '--exit-on-error', '--no-owner', '--no-acl', '-U', 'ehson', '-d', database,
  ], ['pipe', 'inherit', 'inherit']);
  await Promise.all([
    finished(restore),
    pipeline(createReadStream(join(directory, 'postgres.dump')), restore.stdin),
  ]);
  await finished(compose(['run', '-T', '--rm', '--no-deps', 'storage-backup', 'restore-test', name, bucketPrefix]));
}

async function main() {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name ?? '') || !['backup', 'restore-test'].includes(action)) {
    throw new Error('Usage: node infra/ops/snapshot.mjs backup NAME | restore-test NAME DB BUCKET_PREFIX');
  }
  const directory = join(backupDir, name);
  if (action === 'backup') await backup(directory);
  else await restoreTest(directory);
  process.stdout.write(action === 'backup' ? 'Snapshot verified\n' : 'Restore completed into test targets\n');
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : 'Snapshot failed') + '\n');
  process.exitCode = 1;
});

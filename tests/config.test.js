import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { loadDotEnv, loadConfig } from '../src/config/env.js';

test('loadDotEnv parses basic .env values without overriding existing env vars', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'arena-config-'));
  const envPath = path.join(tempDir, '.env.test');

  await writeFile(
    envPath,
    [
      '# comment',
      'ARENA_MODE=http',
      'ARENA_BASE_URL=https://example.test',
      'ARENA_TEAM_ID=alpha',
      'ARENA_TIMEOUT_MS=1234'
    ].join('\n'),
    'utf8'
  );

  process.env.ARENA_TEAM_ID = 'existing-team';
  loadDotEnv(envPath);

  assert.equal(process.env.ARENA_MODE, 'http');
  assert.equal(process.env.ARENA_BASE_URL, 'https://example.test');
  assert.equal(process.env.ARENA_TEAM_ID, 'existing-team');
});

test('loadConfig emits warnings in http mode when required values are missing', () => {
  const oldMode = process.env.ARENA_MODE;
  const oldBaseUrl = process.env.ARENA_BASE_URL;
  const oldApiKey = process.env.ARENA_API_KEY;

  process.env.ARENA_MODE = 'http';
  process.env.ARENA_BASE_URL = '';
  process.env.ARENA_API_KEY = '';

  const config = loadConfig();

  assert.equal(config.mode, 'http');
  assert.ok(config.warnings.some((item) => item.includes('ARENA_BASE_URL')));
  assert.ok(config.warnings.some((item) => item.includes('ARENA_API_KEY')));

  process.env.ARENA_MODE = oldMode;
  process.env.ARENA_BASE_URL = oldBaseUrl;
  process.env.ARENA_API_KEY = oldApiKey;
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('CLI report command produces markdown output and exits cleanly', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'arena-cli-smoke-'));
  const dataDir = path.join(tempDir, 'data');
  const reportsDir = path.join(tempDir, 'reports');
  const newsDir = path.join(dataDir, 'news');

  await mkdir(newsDir, { recursive: true });
  await writeFile(
    path.join(newsDir, 'latest-news.json'),
    JSON.stringify({
      asOf: '2026-03-11T23:40:00+08:00',
      items: [
        {
          id: 'n1',
          headline: 'Alpha catalyst',
          source: 'test',
          heat: 5,
          sentiment: 'positive',
          stockImpacts: [{ symbol: 'ALP', impact: 2, sentiment: 'positive' }]
        }
      ]
    }),
    'utf8'
  );

  const env = {
    ...process.env,
    ARENA_MODE: 'mock',
    DATA_DIR: dataDir,
    REPORTS_DIR: reportsDir,
    NEWS_FILE: path.join(newsDir, 'latest-news.json'),
    STRATEGY_MODE: 'momentum'
  };

  const result = spawnSync(process.execPath, ['src/cli.js', 'report', '--date', '2026-03-11'], {
    cwd: path.resolve(process.cwd()),
    env,
    encoding: 'utf8'
  });

  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.day, '2026-03-11');

  const reportPath = path.join(reportsDir, 'daily', '2026-03-11.md');
  const reportContent = await readFile(reportPath, 'utf8');
  assert.ok(reportContent.includes('# InStreet Arena Daily Summary - 2026-03-11'));
  assert.ok(reportContent.includes('## News Catalysts'));
  assert.ok(reportContent.includes('Alpha catalyst'));
});

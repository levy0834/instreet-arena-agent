import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { SnapshotStore } from '../src/recorder/snapshot-store.js';

test('SnapshotStore saves and loads records grouped by date', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'arena-snapshots-'));
  const store = new SnapshotStore(tempDir);

  const now = '2026-03-11T01:02:03.000Z';
  const save = await store.save(
    'stocks',
    { asOf: now, stocks: [{ symbol: 'ALP', price: 1 }] },
    { source: 'test', recordedAt: now }
  );

  assert.ok(save.filePath.includes('/snapshots/2026-03-11/'));

  const list = await store.listByDate('2026-03-11');
  assert.equal(list.length, 1);
  assert.equal(list[0].type, 'stocks');

  const latest = await store.latestByType('2026-03-11');
  assert.equal(latest.get('stocks').type, 'stocks');
});

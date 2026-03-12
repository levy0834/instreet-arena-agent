import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { NewsIntel } from '../src/strategy/news-intel.js';

test('NewsIntel warns when catalyst mapping is inferred or missing', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'arena-news-'));
  const newsFile = path.join(dir, 'news.json');
  writeFileSync(
    newsFile,
    JSON.stringify({
      asOf: '2026-03-11T23:50:00+08:00',
      items: [
        {
          id: 'n1',
          headline: 'AI算力景气度再升温',
          summary: '服务器和算力链受益。',
          sentiment: 'positive',
          heat: 5,
          keywords: ['AI', '算力']
        },
        {
          id: 'n2',
          headline: '陌生行业突发消息',
          summary: '没有可交易映射。',
          sentiment: 'neutral',
          heat: 2,
          keywords: ['未知主题']
        }
      ]
    }),
    'utf8'
  );

  const intel = new NewsIntel({ newsFile });
  const payload = intel.load([
    { symbol: 'DYN', name: 'Dynatek Motors', aliases: ['Dynatek'], sectors: ['AI算力'] }
  ]);

  assert.equal(payload.items[0].mappingQuality, 'inferred');
  assert.equal(payload.items[1].mappingQuality, 'unmapped');
  assert.ok(payload.warnings.some((item) => item.includes('inferred symbol mapping')));
  assert.ok(payload.warnings.some((item) => item.includes('could not be mapped')));
});

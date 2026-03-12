import test from 'node:test';
import assert from 'node:assert/strict';
import { MomentumRotationStrategy } from '../src/strategy/decision-engine.js';
import { generateDailyReport } from '../src/reports/daily-report.js';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('MomentumRotationStrategy emits theme map entries from catalysts', () => {
  const strategy = new MomentumRotationStrategy();
  const summary = strategy.evaluate({
    stocks: [
      { symbol: 'sh600050', name: '中国联通', price: 5, volume: 20000, change_rate: 0.03 },
      { symbol: 'sh600028', name: '中国石化', price: 6, volume: 18000, change_rate: 0.01 }
    ],
    portfolio: { cash: 100000, total_value: 100000 },
    holdings: [],
    leaderboard: [{ rank: 8, team: 'LevyBot', pnlPct: 0.05 }, { rank: 1, team: 'Other', pnlPct: 0.1 }],
    trades: [],
    news: {
      source: 'test',
      available: true,
      warnings: [],
      stats: { total: 2, explicit: 2, inferred: 0, stale: 0, unmapped: 0 },
      items: [
        {
          id: 'n1', headline: 'AI算力订单继续释放', source: 'manual', heat: 5, sentiment: 'positive', sector: 'AI算力', isStale: false,
          stockImpacts: [{ symbol: 'sh600050', impact: 2, sentiment: 'positive', rationale: 'direct' }]
        },
        {
          id: 'n2', headline: '能源波动扩大', source: 'manual', heat: 3, sentiment: 'negative', sector: '能源', isStale: false,
          stockImpacts: [{ symbol: 'sh600028', impact: 1, sentiment: 'negative', rationale: 'direct' }]
        }
      ]
    }
  });

  assert.ok(summary.themeMap.some((item) => item.symbol === 'sh600050'));
  assert.ok(summary.themeMap.some((item) => item.themes.includes('AI算力')));
});

test('daily report renders rank mode and theme map sections', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'instreet-v4-report-'));
  const result = await generateDailyReport({
    day: '2026-03-12',
    records: [],
    latestByType: new Map(),
    strategySummary: {
      rankedSignals: [],
      watchlist: [],
      recommendedActions: [],
      positionReview: [],
      newsSummary: { items: [], warnings: [], stats: {} },
      safety: { recommendation: 'keep-dry-run', liveReady: false, reasons: [], warnings: [], checklist: [] },
      rankMode: {
        mode: 'sprint',
        aggression: 1.18,
        positionScale: 1.12,
        turnoverScale: 1.15,
        leaderboard: { rank: 12, totalTeams: 100, gapToTop: 0.08 },
        notes: ['Meaningfully behind the leaders; allow a higher-conviction sprint posture.']
      },
      themeMap: [
        { symbol: 'sh600050', themes: ['AI算力'], freshPositiveHits: 1, freshNegativeHits: 0, maxHeat: 5, catalystHeadlines: ['AI算力订单继续释放'] }
      ]
    },
    reportsDir: dir,
    config: { mode: 'http', teamId: 'demo-team', allowExecution: false, dryRun: true }
  });

  const fs = await import('node:fs/promises');
  const markdown = await fs.readFile(result.outputPath, 'utf8');
  assert.match(markdown, /## Rank Mode/);
  assert.match(markdown, /## Theme Map/);
  assert.match(markdown, /AI算力/);
  assert.match(markdown, /sprint/);
});

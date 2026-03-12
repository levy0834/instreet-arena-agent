import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { generateDailyReport } from '../src/reports/daily-report.js';

test('daily report falls back to latest run-cycle snapshots when standalone snapshot records are absent', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'instreet-report-'));
  const latestByType = new Map([
    ['run', {
      data: {
        source: 'dry-run',
        stockSnapshot: [
          { symbol: 'AAA', name: 'Alpha', price: 10.2, change_rate: 0.031, volume: 123456 },
          { symbol: 'BBB', name: 'Beta', price: 8.4, change_rate: -0.012, volume: 65432 }
        ],
        portfolioSnapshot: {
          totalValue: 100000,
          cash: 42000,
          pnlPct: 1.23,
          positions: [{ symbol: 'AAA', shares: 1000 }]
        },
        leaderboardSnapshot: [
          { rank: 1, team: 'LevyBot', value: 101000, pnlPct: 1.0 }
        ],
        tradeSnapshot: [
          { executedAt: '2026-03-12T09:35:00Z', symbol: 'AAA', side: 'BUY', quantity: 1000, price: 10.2, status: 'DRY_RUN' }
        ],
        strategySummary: {
          strategy: 'momentum-rotation-v1',
          mode: 'dry-run-momentum',
          recommendedActions: [],
          watchlist: []
        },
        plan: { orders: [] },
        guard: { executableOrders: [], blockedOrders: [] },
        executionResults: []
      }
    }]
  ]);

  const result = await generateDailyReport({
    day: '2026-03-12',
    records: [],
    latestByType,
    strategySummary: {
      strategy: 'momentum-rotation-v1',
      mode: 'dry-run-momentum',
      recommendedActions: [],
      newsSummary: { items: [], warnings: [], stats: {} },
      positionReview: [],
      safety: { recommendation: 'keep-dry-run', liveReady: false, reasons: [], warnings: [], checklist: [] }
    },
    reportsDir: dir,
    config: {
      mode: 'http',
      teamId: 'demo-team',
      enableSampleFallback: false,
      newsFile: '/tmp/news.json',
      allowExecution: false,
      dryRun: true
    }
  });

  const markdown = await readFile(result.outputPath, 'utf8');
  assert.match(markdown, /AAA/);
  assert.match(markdown, /LevyBot/);
  assert.match(markdown, /100,000\.00/);
  assert.match(markdown, /Planner split: sell=0, buy=0, ignored=0/);
  assert.match(markdown, /Snapshot payloads: stocks=2, holdings=0, leaderboard=1, trades=1/);
  assert.match(markdown, /Gate summary: blocked=0, warn=0, pass=0/);
  assert.match(markdown, /## Ranked Signals Breakdown/);
});

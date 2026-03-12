import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

test('SafetyEvaluator blocks cold-start buy-only rehearsals from being mistaken as pre-open ready', () => {
  const safety = new SafetyEvaluator().evaluate({
    config: {
      allowExecution: false,
      dryRun: true,
      preopenNewsMaxAgeHours: 12,
      minMappedSymbolsForPreopen: 6,
      minExplicitMappingRatioForPreopen: 0.7,
      minFreshnessRatioForPreopen: 0.6
    },
    news: {
      available: true,
      items: [{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }],
      warnings: [],
      stats: {
        total: 3,
        fresh: 3,
        stale: 0,
        explicit: 3,
        inferred: 0,
        unmapped: 0,
        mappedSymbols: 9,
        explicitRatio: 1,
        freshnessRatio: 1,
        avgConfidence: 1,
        newestHoursOld: 1.1,
        oldestHoursOld: 4.6
      }
    },
    strategySummary: {
      recommendedActions: [
        { type: 'BUY_CANDIDATE', symbol: 'AAA' },
        { type: 'BUY_CANDIDATE', symbol: 'BBB' }
      ]
    },
    plan: {
      orders: [
        { symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 },
        { symbol: 'BBB', side: 'BUY', quantity: 200, limitPrice: 8 }
      ],
      buyOrders: [
        { symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 },
        { symbol: 'BBB', side: 'BUY', quantity: 200, limitPrice: 8 }
      ],
      sellOrders: [],
      expectedSellProceeds: 0,
      ignored: []
    },
    guard: {
      blockedOrders: [],
      executableOrders: [
        { symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 },
        { symbol: 'BBB', side: 'BUY', quantity: 200, limitPrice: 8 }
      ]
    },
    executionResults: [
      { symbol: 'AAA', side: 'BUY', status: 'DRY_RUN' },
      { symbol: 'BBB', side: 'BUY', status: 'DRY_RUN' }
    ],
    portfolio: {
      cash: 100000,
      total_value: 100000,
      holdings: []
    }
  });

  assert.equal(safety.recommendation, 'keep-dry-run');
  assert.ok(safety.reasons.some((item) => item.includes('cold-start buy-only rehearsal')));
  assert.ok(safety.checklist.some((item) => item.item === 'Cold-start buy-only gate' && item.status === 'blocked'));
});

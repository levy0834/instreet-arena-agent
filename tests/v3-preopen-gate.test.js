import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

function basePayload(overrides = {}) {
  return {
    config: {
      allowExecution: false,
      dryRun: true,
      preopenNewsMaxAgeHours: 12,
      minMappedSymbolsForPreopen: 6,
      minExplicitMappingRatioForPreopen: 0.7,
      minFreshnessRatioForPreopen: 0.6,
      ...overrides.config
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
        mappedSymbols: 7,
        explicitRatio: 1,
        freshnessRatio: 1,
        avgConfidence: 0.95,
        newestHoursOld: 1.2,
        oldestHoursOld: 5.8,
        ...overrides.newsStats
      }
    },
    strategySummary: {
      recommendedActions: [{ type: 'BUY_CANDIDATE', symbol: 'AAA' }]
    },
    plan: {
      orders: [{ symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 }],
      buyOrders: [{ symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 }],
      sellOrders: [],
      expectedSellProceeds: 0,
      ignored: []
    },
    guard: {
      blockedOrders: [],
      executableOrders: [{ symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 }]
    },
    executionResults: [{ symbol: 'AAA', status: 'DRY_RUN' }],
    portfolio: {
      cash: 50000,
      total_value: 100000,
      holdings: [{ symbol: 'CCC', market_value: 50000 }]
    }
  };
}

test('SafetyEvaluator blocks pre-open release when oldest catalyst exceeds freshness window', () => {
  const safety = new SafetyEvaluator().evaluate(basePayload({
    newsStats: {
      oldestHoursOld: 16.4,
      freshnessRatio: 0.67,
      stale: 1,
      fresh: 2
    }
  }));

  assert.ok(safety.reasons.some((item) => item.includes('beyond the pre-open freshness window')));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst recency window' && item.status === 'blocked'));
});

test('SafetyEvaluator passes pre-open release gate checks when catalyst set is broad and fresh enough', () => {
  const safety = new SafetyEvaluator().evaluate(basePayload());

  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst coverage' && item.status === 'pass'));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst mapping quality' && item.status === 'pass'));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst recency window' && item.status === 'pass'));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst freshness' && item.status === 'pass'));
  assert.equal(safety.liveReady, false);
  assert.equal(safety.riskLevel, 'high');
  assert.ok(safety.nextGate.includes('real holdings / exit-path rehearsal'));
});

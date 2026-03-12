import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

function buildConfig(overrides = {}) {
  return {
    allowExecution: false,
    dryRun: true,
    preopenNewsMaxAgeHours: 12,
    minMappedSymbolsForPreopen: 6,
    minExplicitMappingRatioForPreopen: 0.7,
    minFreshnessRatioForPreopen: 0.6,
    minNewsItemsForPreopen: 4,
    minPositiveCatalystsForPreopen: 2,
    maxNegativeCatalystRatioForPreopen: 0.45,
    ...overrides
  };
}

test('SafetyEvaluator blocks pre-open readiness when catalyst set is too narrow', () => {
  const safety = new SafetyEvaluator().evaluate({
    config: buildConfig(),
    news: {
      available: true,
      items: [
        { id: 'n1', sentiment: 'positive' },
        { id: 'n2', sentiment: 'negative' },
        { id: 'n3', sentiment: 'positive' }
      ],
      warnings: [],
      stats: {
        total: 3,
        fresh: 3,
        stale: 0,
        explicit: 3,
        inferred: 0,
        unmapped: 0,
        mappedSymbols: 8,
        explicitRatio: 1,
        freshnessRatio: 1,
        avgConfidence: 0.96,
        newestHoursOld: 1.2,
        oldestHoursOld: 5.1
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
      reservedSellProceeds: 1000,
      ignored: []
    },
    guard: {
      blockedOrders: [],
      executableOrders: [{ symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 }]
    },
    executionResults: [{ symbol: 'AAA', side: 'BUY', status: 'DRY_RUN' }],
    portfolio: {
      cash: 100000,
      total_value: 100000,
      holdings: []
    }
  });

  assert.ok(safety.reasons.some((item) => item.includes('at least 4')));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst breadth' && item.status === 'blocked'));
});

test('SafetyEvaluator blocks pre-open readiness when catalyst balance is too negative', () => {
  const safety = new SafetyEvaluator().evaluate({
    config: buildConfig(),
    news: {
      available: true,
      items: [
        { id: 'n1', sentiment: 'negative' },
        { id: 'n2', sentiment: 'negative' },
        { id: 'n3', sentiment: 'negative' },
        { id: 'n4', sentiment: 'positive' }
      ],
      warnings: [],
      stats: {
        total: 4,
        fresh: 4,
        stale: 0,
        explicit: 4,
        inferred: 0,
        unmapped: 0,
        mappedSymbols: 8,
        explicitRatio: 1,
        freshnessRatio: 1,
        avgConfidence: 0.96,
        newestHoursOld: 1.2,
        oldestHoursOld: 5.1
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
      reservedSellProceeds: 1000,
      ignored: []
    },
    guard: {
      blockedOrders: [],
      executableOrders: [{ symbol: 'AAA', side: 'BUY', quantity: 100, limitPrice: 10 }]
    },
    executionResults: [{ symbol: 'AAA', side: 'BUY', status: 'DRY_RUN' }],
    portfolio: {
      cash: 100000,
      total_value: 100000,
      holdings: []
    }
  });

  assert.ok(safety.reasons.some((item) => item.includes('Negative catalyst ratio')));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst balance' && item.status === 'blocked'));
});

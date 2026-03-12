import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

test('SafetyEvaluator blocks live-readiness when exit candidates exist but no sell order is executable', () => {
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
        mappedSymbols: 6,
        explicitRatio: 1,
        freshnessRatio: 1,
        avgConfidence: 0.95,
        newestHoursOld: 1.1,
        oldestHoursOld: 4.8
      }
    },
    strategySummary: {
      recommendedActions: [
        { type: 'SELL_CANDIDATE', symbol: 'AAA', reducePct: 0.5 },
        { type: 'BUY_CANDIDATE', symbol: 'BBB' }
      ]
    },
    plan: {
      orders: [{ symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }],
      buyOrders: [{ symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }],
      sellOrders: [],
      expectedSellProceeds: 0,
      ignored: [{ type: 'SELL_CANDIDATE', symbol: 'AAA', ignoredReason: 'below-round-lot-after-reduction' }]
    },
    guard: {
      blockedOrders: [],
      executableOrders: [{ symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }]
    },
    executionResults: [{ symbol: 'BBB', status: 'DRY_RUN' }],
    portfolio: {
      cash: 30000,
      total_value: 100000,
      holdings: [{ symbol: 'AAA', shares: 100, current_price: 80, market_value: 8000 }]
    }
  });

  assert.ok(safety.reasons.some((item) => item.includes('no sell order survived')));
  assert.ok(safety.checklist.some((item) => item.item === 'Exit path realism' && item.status === 'blocked'));
});

test('SafetyEvaluator passes exit-path realism when rotation sells remain executable', () => {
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
        mappedSymbols: 6,
        explicitRatio: 1,
        freshnessRatio: 1,
        avgConfidence: 0.95,
        newestHoursOld: 1.1,
        oldestHoursOld: 4.8
      }
    },
    strategySummary: {
      recommendedActions: [
        { type: 'SELL_CANDIDATE', symbol: 'AAA', reducePct: 0.5 },
        { type: 'BUY_CANDIDATE', symbol: 'BBB' }
      ]
    },
    plan: {
      orders: [
        { symbol: 'AAA', side: 'SELL', quantity: 200, limitPrice: 80 },
        { symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }
      ],
      buyOrders: [{ symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }],
      sellOrders: [{ symbol: 'AAA', side: 'SELL', quantity: 200, limitPrice: 80 }],
      expectedSellProceeds: 16000,
      ignored: []
    },
    guard: {
      blockedOrders: [],
      executableOrders: [
        { symbol: 'AAA', side: 'SELL', quantity: 200, limitPrice: 80 },
        { symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }
      ]
    },
    executionResults: [
      { symbol: 'AAA', side: 'SELL', status: 'DRY_RUN' },
      { symbol: 'BBB', side: 'BUY', status: 'DRY_RUN' }
    ],
    portfolio: {
      cash: 30000,
      total_value: 100000,
      holdings: [{ symbol: 'AAA', shares: 400, current_price: 80, market_value: 32000 }]
    }
  });

  assert.ok(safety.checklist.some((item) => item.item === 'Exit path realism' && item.status === 'pass'));
});

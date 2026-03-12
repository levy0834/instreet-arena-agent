import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

test('SafetyEvaluator warns when rehearsal portfolio is too lightly deployed', () => {
  const safety = new SafetyEvaluator().evaluate({
    config: {
      allowExecution: false,
      dryRun: true
    },
    news: {
      available: true,
      items: [{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }, { id: 'n4' }],
      warnings: [],
      stats: {
        total: 4,
        fresh: 4,
        stale: 0,
        explicit: 4,
        inferred: 0,
        unmapped: 0,
        mappedSymbols: 6,
        explicitRatio: 1,
        freshnessRatio: 1,
        avgConfidence: 0.95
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
      cash: 90000,
      total_value: 100000,
      holdings: [
        { symbol: 'CCC', market_value: 10000 }
      ]
    }
  });

  assert.ok(safety.warnings.some((item) => item.includes('only 10% of equity is in active holdings')));
  assert.ok(safety.checklist.some((item) => item.item === 'Portfolio deployment depth' && item.status === 'warn'));
});

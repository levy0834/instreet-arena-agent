import test from 'node:test';
import assert from 'node:assert/strict';

import { ExecutionPlanner } from '../src/strategy/execution-planner.js';
import { createRiskProfile } from '../src/strategy/risk-guard.js';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

function buildProfile() {
  return createRiskProfile({
    maxPositionPct: 0.35,
    maxTotalPositionPct: 0.95,
    minCashReservePct: 0.05,
    maxDailyTurnoverPct: 0.35,
    allowExecution: false,
    dryRun: true
  });
}

test('ExecutionPlanner does not double-spend expected sell proceeds across multiple buys', () => {
  const planner = new ExecutionPlanner();
  const profile = buildProfile();
  const portfolio = {
    cash: 20000,
    total_value: 200000,
    holdings: [
      { symbol: 'AAA', shares: 1000, current_price: 20, market_value: 20000 }
    ]
  };
  const holdings = portfolio.holdings;

  const plan = planner.build({
    strategy: 'momentum-rotation-v1',
    mode: 'dry-run-momentum',
    recommendedActions: [
      { type: 'SELL_CANDIDATE', symbol: 'AAA', reducePct: 1, limitPrice: 20, reason: 'rotate out' },
      { type: 'BUY_CANDIDATE', symbol: 'BBB', stock: { symbol: 'BBB', price: 10 }, limitPrice: 10, conviction: 0.3, score: 9, reason: 'buy BBB' },
      { type: 'BUY_CANDIDATE', symbol: 'CCC', stock: { symbol: 'CCC', price: 10 }, limitPrice: 10, conviction: 0.3, score: 8, reason: 'buy CCC' }
    ]
  }, { portfolio, holdings, trades: [] }, profile);

  assert.equal(plan.sellOrders.length, 1);
  assert.equal(plan.buyOrders.length, 1);
  assert.equal(plan.ignored.length, 1);
  assert.ok(plan.reservedSellProceeds <= plan.expectedSellProceeds + portfolio.cash);
  assert.equal(plan.buyOrders[0].sizingContext.fundingPool, portfolio.cash + plan.expectedSellProceeds);
  assert.ok(plan.ignored[0].sizingContext.fundingPool <= 0);
});

test('SafetyEvaluator blocks over-reserved sell recycling when planner metadata is inconsistent', () => {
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
        avgConfidence: 0.95,
        newestHoursOld: 1,
        oldestHoursOld: 4
      }
    },
    strategySummary: {
      recommendedActions: [
        { type: 'SELL_CANDIDATE', symbol: 'AAA' },
        { type: 'BUY_CANDIDATE', symbol: 'BBB' }
      ]
    },
    plan: {
      orders: [
        { symbol: 'AAA', side: 'SELL', quantity: 100, limitPrice: 10 },
        { symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }
      ],
      buyOrders: [{ symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }],
      sellOrders: [{ symbol: 'AAA', side: 'SELL', quantity: 100, limitPrice: 10 }],
      expectedSellProceeds: 1000,
      reservedSellProceeds: 2501,
      ignored: []
    },
    guard: {
      blockedOrders: [],
      executableOrders: [
        { symbol: 'AAA', side: 'SELL', quantity: 100, limitPrice: 10 },
        { symbol: 'BBB', side: 'BUY', quantity: 100, limitPrice: 10 }
      ]
    },
    executionResults: [
      { symbol: 'AAA', side: 'SELL', status: 'DRY_RUN' },
      { symbol: 'BBB', side: 'BUY', status: 'DRY_RUN' }
    ],
    portfolio: {
      cash: 1000,
      total_value: 50000,
      holdings: [{ symbol: 'AAA', shares: 100, current_price: 10, market_value: 1000 }]
    }
  });

  assert.ok(safety.reasons.some((item) => item.includes('over-allocating expected sell proceeds')));
  assert.ok(safety.checklist.some((item) => item.item === 'Rotation funding realism' && item.status === 'blocked'));
});

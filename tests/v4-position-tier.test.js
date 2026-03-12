import test from 'node:test';
import assert from 'node:assert/strict';
import { ExecutionPlanner } from '../src/strategy/execution-planner.js';

test('ExecutionPlanner assigns different position tiers to strong and weak buy candidates', () => {
  const planner = new ExecutionPlanner();
  const plan = planner.build({
    strategy: 'momentum-rotation-v1',
    mode: 'dry-run-momentum',
    rankMode: { mode: 'ladder-climb', positionScale: 1, turnoverScale: 1 },
    recommendedActions: [
      {
        type: 'BUY_CANDIDATE',
        symbol: 'AAA',
        stock: { symbol: 'AAA', price: 10 },
        conviction: 0.4,
        limitPrice: 10,
        score: 10,
        reason: 'best idea',
        newsDrivers: [
          { sentiment: 'positive', isStale: false, headline: 'fresh 1' },
          { sentiment: 'positive', isStale: false, headline: 'fresh 2' }
        ]
      },
      {
        type: 'BUY_CANDIDATE',
        symbol: 'BBB',
        stock: { symbol: 'BBB', price: 10 },
        conviction: 0.18,
        limitPrice: 10,
        score: 6,
        reason: 'small idea',
        newsDrivers: []
      }
    ]
  }, {
    portfolio: { total_value: 100000, cash: 100000 },
    holdings: [],
    trades: []
  }, {
    maxPositionPct: 0.35,
    maxOrderPct: 0.25,
    maxHoldings: 5
  });

  const aaa = plan.buyOrders.find((item) => item.symbol === 'AAA');
  const bbb = plan.buyOrders.find((item) => item.symbol === 'BBB');
  assert.equal(aaa.positionTier, 'core');
  assert.equal(bbb.positionTier, 'probe');
  assert.ok(aaa.quantity > bbb.quantity);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { MomentumRotationStrategy } from '../src/strategy/decision-engine.js';
import { RiskGuard, createRiskProfile } from '../src/strategy/risk-guard.js';
import { ExecutionPlanner } from '../src/strategy/execution-planner.js';
import { NewsIntel } from '../src/strategy/news-intel.js';

test('MomentumRotationStrategy surfaces buy candidates for strong movers', () => {
  const strategy = new MomentumRotationStrategy();
  const stocks = [
    { symbol: 'AAA', price: 10, volume: 10000, change_rate: 0.12 },
    { symbol: 'BBB', price: 8, volume: 9000, change_rate: 0.11 },
    { symbol: 'CCC', price: 12, volume: 8000, change_rate: 0.1 },
    { symbol: 'DDD', price: 12, volume: 7000, change_rate: 0.09 },
    { symbol: 'EEE', price: 12, volume: 6000, change_rate: 0.08 },
    { symbol: 'FFF', price: 12, volume: 5000, change_rate: 0.07 },
    { symbol: 'GGG', price: 12, volume: 4000, change_rate: 0.06 },
    { symbol: 'HHH', price: 12, volume: 3000, change_rate: 0.05 },
    { symbol: 'III', price: 12, volume: 2000, change_rate: 0.04 },
    { symbol: 'JJJ', price: 12, volume: 1000, change_rate: 0.03 }
  ];

  const summary = strategy.evaluate({
    stocks,
    portfolio: { cash: 100000 },
    holdings: [],
    news: { source: 'test', available: true, items: [], warnings: [] }
  });
  assert.equal(summary.strategy, 'momentum-rotation-v1');
  assert.ok(summary.recommendedActions.some((item) => item.type === 'BUY_CANDIDATE'));
});

test('MomentumRotationStrategy lifts candidates with positive news and rotates weak holdings', () => {
  const strategy = new MomentumRotationStrategy({ newsIntel: new NewsIntel({ newsFile: 'unused' }) });
  const stocks = [
    { symbol: 'AAA', name: 'Alpha', price: 10, volume: 20000, change_rate: 0.08 },
    { symbol: 'BBB', name: 'Bravo', price: 10, volume: 15000, change_rate: 0.07 },
    { symbol: 'CCC', name: 'Charlie', price: 10, volume: 12000, change_rate: 0.01 }
  ];

  const summary = strategy.evaluate({
    stocks,
    portfolio: { cash: 100000 },
    holdings: [{ symbol: 'CCC', shares: 300, current_price: 10, market_value: 3000 }],
    leaderboard: [],
    news: {
      source: 'test',
      available: true,
      warnings: [],
      items: [
        {
          id: 'n1',
          headline: 'Alpha wins major policy tailwind',
          source: 'manual',
          heat: 5,
          sentiment: 'positive',
          stockImpacts: [{ symbol: 'AAA', impact: 3, sentiment: 'positive', rationale: 'direct winner' }]
        },
        {
          id: 'n2',
          headline: 'Charlie faces adverse regulation',
          source: 'manual',
          heat: 4,
          sentiment: 'negative',
          stockImpacts: [{ symbol: 'CCC', impact: 2, sentiment: 'negative', rationale: 'direct loser' }]
        }
      ]
    }
  });

  const buy = summary.recommendedActions.find((item) => item.type === 'BUY_CANDIDATE');
  const sell = summary.recommendedActions.find((item) => item.type === 'SELL_CANDIDATE');
  assert.equal(buy?.symbol, 'AAA');
  assert.ok((buy?.newsDrivers || []).length > 0);
  assert.equal(sell?.symbol, 'CCC');
  assert.equal(sell?.exitSignal, 'exit');
  assert.ok((sell?.reason || '').includes('Severe negative news catalyst') || (sell?.reason || '').includes('Negative news flow'));
});

test('RiskGuard blocks buys that break cash reserve', () => {
  const profile = createRiskProfile({
    maxPositionPct: 0.35,
    maxTotalPositionPct: 0.95,
    minCashReservePct: 0.2,
    maxDailyTurnoverPct: 0.35,
    allowExecution: false,
    dryRun: true
  });
  const guard = new RiskGuard(profile);
  const result = guard.evaluate(
    { orders: [{ symbol: 'AAA', side: 'BUY', quantity: 200, limitPrice: 450 }] },
    { portfolio: { cash: 100000, total_value: 100000, holdings_value: 0 }, holdings: [], trades: [] }
  );
  assert.equal(result.executableOrders.length, 0);
  assert.ok(['position-limit', 'single-order-size-limit'].includes(result.blockedOrders[0].blockedReason));
});

test('ExecutionPlanner converts buy and sell candidates to orders', () => {
  const planner = new ExecutionPlanner();
  const plan = planner.build(
    {
      strategy: 'momentum-rotation-v1',
      mode: 'dry-run-momentum',
      recommendedActions: [
        {
          type: 'BUY_CANDIDATE',
          symbol: 'AAA',
          stock: { symbol: 'AAA', price: 10 },
          conviction: 0.25,
          limitPrice: 10,
          score: 9,
          reason: 'Strong momentum.',
          newsDrivers: [{ headline: 'positive catalyst' }]
        },
        {
          type: 'SELL_CANDIDATE',
          symbol: 'BBB',
          reducePct: 0.5,
          conviction: 0.2,
          score: 2,
          reason: 'Weak relative strength.'
        }
      ]
    },
    { portfolio: { total_value: 100000, cash: 50000 }, holdings: [{ symbol: 'BBB', shares: 400, current_price: 20 }] },
    { maxPositionPct: 0.35 }
  );

  assert.equal(plan.orders.length, 2);
  assert.equal(plan.orders[0].side, 'SELL');
  assert.equal(plan.orders[1].side, 'BUY');
  assert.equal(plan.sellOrders.length, 1);
  assert.equal(plan.buyOrders.length, 1);
  assert.ok(plan.buyOrders[0].quantity >= 100);
  assert.equal(plan.sellOrders[0].quantity, 200);
  assert.ok(plan.expectedSellProceeds > 0);
});

test('ExecutionPlanner caps buy size by available cash plus expected sells', () => {
  const planner = new ExecutionPlanner();
  const plan = planner.build(
    {
      strategy: 'momentum-rotation-v1',
      mode: 'dry-run-momentum',
      recommendedActions: [
        {
          type: 'SELL_CANDIDATE',
          symbol: 'BBB',
          reducePct: 1,
          conviction: 0.3,
          score: 1,
          reason: 'Rotate out.'
        },
        {
          type: 'BUY_CANDIDATE',
          symbol: 'AAA',
          stock: { symbol: 'AAA', price: 25 },
          quantity: 3000,
          conviction: 0.4,
          limitPrice: 25,
          score: 10,
          reason: 'High conviction buy.'
        }
      ]
    },
    { portfolio: { total_value: 100000, cash: 1000 }, holdings: [{ symbol: 'BBB', shares: 400, current_price: 20 }] },
    { maxPositionPct: 0.35 }
  );

  assert.equal(plan.sellOrders[0].quantity, 400);
  assert.equal(plan.expectedSellProceeds, 8000);
  assert.equal(plan.buyOrders[0].quantity, 300);
  assert.equal(plan.buyOrders[0].sizingContext.maxAffordableQuantity, 300);
});

test('MomentumRotationStrategy keeps constructive winners instead of trimming solely on soft momentum', () => {
  const strategy = new MomentumRotationStrategy();
  const summary = strategy.evaluate({
    stocks: [
      { symbol: 'AAA', name: 'Alpha', price: 10.2, volume: 22000, change_rate: 0.02 },
      { symbol: 'BBB', name: 'Beta', price: 9.8, volume: 18000, change_rate: 0.01 },
      { symbol: 'CCC', name: 'Charlie', price: 8.1, volume: 9000, change_rate: -0.02 }
    ],
    portfolio: { cash: 60000, total_value: 100000 },
    holdings: [
      { symbol: 'AAA', shares: 400, avgPrice: 9.5, current_price: 10.2, market_value: 4080 }
    ],
    leaderboard: [],
    trades: [],
    news: {
      source: 'test',
      available: true,
      warnings: [],
      items: [
        {
          id: 'pos-1',
          headline: 'Alpha receives positive policy support',
          source: 'manual',
          heat: 5,
          sentiment: 'positive',
          stockImpacts: [{ symbol: 'AAA', impact: 3, sentiment: 'positive', rationale: 'policy support' }]
        }
      ]
    }
  });

  assert.ok(!summary.recommendedActions.some((item) => item.type === 'SELL_CANDIDATE' && item.symbol === 'AAA'));
  const review = summary.positionReview.find((item) => item.symbol === 'AAA');
  assert.equal(review?.exitSignal, 'hold');
});

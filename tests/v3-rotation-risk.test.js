import test from 'node:test';
import assert from 'node:assert/strict';
import { MomentumRotationStrategy } from '../src/strategy/decision-engine.js';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

test('MomentumRotationStrategy exits damaged holdings and annotates position review', () => {
  const strategy = new MomentumRotationStrategy();
  const summary = strategy.evaluate({
    stocks: [
      { symbol: 'AAA', name: 'Alpha', price: 12, volume: 20000, change_rate: 0.09 },
      { symbol: 'BBB', name: 'Beta', price: 9, volume: 16000, change_rate: 0.07 },
      { symbol: 'CCC', name: 'Charlie', price: 8, volume: 4000, change_rate: -0.05 }
    ],
    portfolio: { cash: 80000, total_value: 100000 },
    holdings: [
      { symbol: 'CCC', shares: 500, avgPrice: 10, current_price: 8, market_value: 4000 }
    ],
    leaderboard: [],
    trades: [],
    news: {
      source: 'test',
      available: true,
      warnings: [],
      items: [
        {
          id: 'neg-1',
          headline: 'Charlie hit by severe regulation',
          source: 'manual',
          heat: 5,
          sentiment: 'negative',
          stockImpacts: [{ symbol: 'CCC', impact: 3, sentiment: 'negative', rationale: 'direct hit' }]
        }
      ]
    }
  });

  const sell = summary.recommendedActions.find((item) => item.type === 'SELL_CANDIDATE' && item.symbol === 'CCC');
  assert.ok(sell);
  assert.equal(sell.exitSignal, 'exit');
  assert.equal(sell.reducePct, 1);
  assert.ok(summary.positionReview.some((item) => item.symbol === 'CCC' && item.exitSignal === 'exit'));
});

test('SafetyEvaluator keeps strategy in dry-run when safeguards are still active', () => {
  const safety = new SafetyEvaluator().evaluate({
    config: {
      allowExecution: false,
      dryRun: true
    },
    news: {
      available: true,
      items: [{ id: 'n1' }],
      warnings: []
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
      cash: 100000,
      total_value: 100000,
      holdings: []
    }
  });

  assert.equal(safety.liveReady, false);
  assert.equal(safety.recommendation, 'keep-dry-run');
  assert.ok(safety.reasons.some((item) => item.includes('ALLOW_EXECUTION=false')));
  assert.ok(safety.reasons.some((item) => item.includes('DRY_RUN=true')));
  assert.equal(safety.riskLevel, 'high');
  assert.ok(safety.reasons.some((item) => item.includes('cold-start / no-position state')));
  assert.ok(safety.warnings.some((item) => item.includes('cold-start')));
  assert.ok(safety.checklist.some((item) => item.item === 'Portfolio realism' && item.status === 'blocked'));
  assert.ok(safety.checklist.some((item) => item.item === 'Rotation funding realism'));
});


test('MomentumRotationStrategy trims stale laggard when leaders pull far ahead', () => {
  const strategy = new MomentumRotationStrategy();
  const summary = strategy.evaluate({
    stocks: [
      { symbol: 'AAA', name: 'Alpha', price: 13, volume: 30000, change_rate: 0.1 },
      { symbol: 'BBB', name: 'Beta', price: 12, volume: 26000, change_rate: 0.08 },
      { symbol: 'CCC', name: 'Charlie', price: 10, volume: 5000, change_rate: -0.01 }
    ],
    portfolio: { cash: 70000, total_value: 100000 },
    holdings: [
      { symbol: 'CCC', shares: 500, avgPrice: 10.4, current_price: 10, market_value: 5000 }
    ],
    leaderboard: [],
    trades: [],
    news: { source: 'test', available: true, warnings: [], items: [] }
  });

  const sell = summary.recommendedActions.find((item) => item.type === 'SELL_CANDIDATE' && item.symbol === 'CCC');
  assert.ok(sell);
  assert.equal(sell.exitSignal, 'trim');
  assert.ok(/rotation cost is rising|Relative strength deteriorated/.test(sell.reason || ''));
});

test('MomentumRotationStrategy trims profitable holding when fresh adverse catalysts appear', () => {
  const strategy = new MomentumRotationStrategy();
  const summary = strategy.evaluate({
    stocks: [
      { symbol: 'AAA', name: 'Alpha', price: 13.5, volume: 32000, change_rate: 0.09 },
      { symbol: 'BBB', name: 'Beta', price: 12.2, volume: 26000, change_rate: 0.07 },
      { symbol: 'CCC', name: 'Charlie', price: 11, volume: 14000, change_rate: 0.01 }
    ],
    portfolio: { cash: 50000, total_value: 100000 },
    holdings: [
      { symbol: 'CCC', shares: 1000, avgPrice: 10.2, current_price: 11, market_value: 11000 }
    ],
    leaderboard: [],
    trades: [],
    news: {
      source: 'test',
      available: true,
      warnings: [],
      items: [
        {
          id: 'neg-1',
          headline: 'Charlie faces fresh product recall and channel probe',
          source: 'manual',
          heat: 5,
          sentiment: 'negative',
          freshness: 1,
          confidence: 1,
          mappingQuality: 'explicit',
          isStale: false,
          stockImpacts: [{ symbol: 'CCC', impact: 3, sentiment: 'negative', rationale: 'fresh adverse catalyst' }]
        }
      ],
      stats: { total: 1, fresh: 1, stale: 0, explicit: 1, inferred: 0, unmapped: 0, mappedSymbols: 1 }
    }
  });

  const sell = summary.recommendedActions.find((item) => item.type === 'SELL_CANDIDATE' && item.symbol === 'CCC');
  assert.ok(sell);
  assert.equal(sell.exitSignal, 'exit');
  assert.ok((sell.reason || '').includes('fresh adverse catalysts'));
});

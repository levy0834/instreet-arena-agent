import test from 'node:test';
import assert from 'node:assert/strict';
import { NewsIntel } from '../src/strategy/news-intel.js';
import { MomentumRotationStrategy } from '../src/strategy/decision-engine.js';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

test('NewsIntel down-weights stale catalysts while preserving fresh ones', () => {
  const intel = new NewsIntel({ newsFile: 'unused', maxNewsAgeHours: 24 });
  const now = new Date('2026-03-12T08:00:00+08:00');
  const payload = {
    source: 'test',
    available: true,
    items: [
      {
        id: 'fresh-1',
        headline: 'Fresh positive catalyst',
        source: 'manual',
        heat: 5,
        sentiment: 'positive',
        publishedAt: '2026-03-12T07:00:00+08:00',
        freshness: 1,
        confidence: 1,
        mappingQuality: 'explicit',
        isStale: false,
        stockImpacts: [{ symbol: 'AAA', impact: 3, sentiment: 'positive', rationale: 'fresh' }]
      },
      {
        id: 'stale-1',
        headline: 'Old negative catalyst',
        source: 'manual',
        heat: 5,
        sentiment: 'negative',
        publishedAt: '2026-03-10T06:00:00+08:00',
        freshness: 0.15,
        confidence: 1,
        mappingQuality: 'explicit',
        isStale: true,
        stockImpacts: [{ symbol: 'BBB', impact: 3, sentiment: 'negative', rationale: 'old' }]
      }
    ],
    warnings: [],
    stats: { total: 2, fresh: 1, stale: 1, explicit: 2, inferred: 0, unmapped: 0 }
  };

  const map = intel.buildImpactMap(payload, now);
  assert.ok((map.get('AAA')?.score || 0) > 10);
  assert.ok(Math.abs(map.get('BBB')?.score || 0) < Math.abs(map.get('AAA')?.score || 0));
  assert.ok((map.get('BBB')?.drivers || [])[0]?.isStale);
});

test('SafetyEvaluator blocks live-readiness when catalyst set is mostly stale', () => {
  const safety = new SafetyEvaluator().evaluate({
    config: {
      allowExecution: false,
      dryRun: true
    },
    news: {
      available: true,
      items: [{ id: 'n1' }, { id: 'n2' }],
      warnings: [],
      stats: {
        total: 2,
        fresh: 0,
        stale: 2,
        explicit: 2,
        inferred: 0,
        unmapped: 0,
        mappedSymbols: 2,
        explicitRatio: 1,
        freshnessRatio: 0,
        avgFreshness: 0.15,
        avgConfidence: 1
      }
    },
    strategySummary: {
      recommendedActions: [{ type: 'BUY_CANDIDATE', symbol: 'AAA' }]
    },
    plan: {
      orders: [{ symbol: 'AAA', side: 'BUY', quantity: 100 }]
    },
    guard: {
      blockedOrders: []
    },
    executionResults: [{ symbol: 'AAA', status: 'DRY_RUN' }],
    portfolio: {
      cash: 100000,
      total_value: 100000,
      holdings: []
    }
  });

  assert.equal(safety.recommendation, 'keep-dry-run');
  assert.ok(safety.reasons.some((item) => item.includes('stale')));
  assert.ok(safety.reasons.some((item) => item.includes('coverage')));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst freshness' && item.status === 'blocked'));
  assert.ok(safety.checklist.some((item) => item.item === 'Catalyst coverage' && item.status === 'blocked'));
});


test('NewsIntel reports coverage and quality stats for pre-open gating', () => {
  const intel = new NewsIntel({ newsFile: 'unused', maxNewsAgeHours: 24 });
  const payload = {
    source: 'test',
    available: true,
    items: [
      {
        id: 'fresh-1',
        headline: 'Fresh positive catalyst',
        source: 'manual',
        heat: 5,
        sentiment: 'positive',
        publishedAt: '2026-03-12T07:00:00+08:00',
        freshness: 1,
        confidence: 1,
        mappingQuality: 'explicit',
        isStale: false,
        stockImpacts: [
          { symbol: 'AAA', impact: 3, sentiment: 'positive', rationale: 'fresh' },
          { symbol: 'BBB', impact: 2, sentiment: 'positive', rationale: 'spillover' }
        ]
      },
      {
        id: 'mid-1',
        headline: 'Fresh negative catalyst',
        source: 'manual',
        heat: 4,
        sentiment: 'negative',
        publishedAt: '2026-03-12T05:00:00+08:00',
        freshness: 0.92,
        confidence: 0.9,
        mappingQuality: 'explicit',
        isStale: false,
        stockImpacts: [
          { symbol: 'CCC', impact: 2, sentiment: 'negative', rationale: 'fresh neg' },
          { symbol: 'DDD', impact: 1, sentiment: 'negative', rationale: 'sector drag' }
        ]
      }
    ],
    warnings: [],
    stats: { total: 2, fresh: 2, stale: 0, explicit: 2, inferred: 0, unmapped: 0, mappedSymbols: 4, explicitRatio: 1, freshnessRatio: 1, avgFreshness: 0.96, avgConfidence: 0.95 }
  };

  const map = intel.buildImpactMap(payload);
  assert.ok(map.has('AAA'));
  assert.ok(map.has('DDD'));
  assert.equal(payload.stats.mappedSymbols, 4);
  assert.equal(payload.stats.explicitRatio, 1);
  assert.equal(payload.stats.freshnessRatio, 1);
});

test('MomentumRotationStrategy avoids forced exit when negative catalyst is stale and a fresh positive catalyst exists', () => {
  const strategy = new MomentumRotationStrategy();
  const summary = strategy.evaluate({
    stocks: [
      { symbol: 'AAA', name: 'Alpha', price: 10.5, volume: 18000, change_rate: 0.01 },
      { symbol: 'BBB', name: 'Beta', price: 11, volume: 22000, change_rate: 0.08 },
      { symbol: 'CCC', name: 'Gamma', price: 9.5, volume: 20000, change_rate: 0.07 }
    ],
    portfolio: { cash: 50000, total_value: 100000 },
    holdings: [
      { symbol: 'AAA', shares: 500, avgPrice: 10.6, current_price: 10.5, market_value: 5250 }
    ],
    leaderboard: [],
    trades: [],
    news: {
      source: 'test',
      available: true,
      warnings: [],
      stats: { total: 2, fresh: 1, stale: 1, explicit: 2, inferred: 0, unmapped: 0 },
      items: [
        {
          id: 'old-neg',
          headline: 'Old negative note on Alpha',
          source: 'manual',
          heat: 5,
          sentiment: 'negative',
          publishedAt: '2026-03-09T09:00:00+08:00',
          freshness: 0.15,
          confidence: 1,
          mappingQuality: 'explicit',
          isStale: true,
          stockImpacts: [{ symbol: 'AAA', impact: 3, sentiment: 'negative', rationale: 'stale issue' }]
        },
        {
          id: 'fresh-pos',
          headline: 'Alpha signs fresh order',
          source: 'manual',
          heat: 4,
          sentiment: 'positive',
          publishedAt: '2026-03-12T07:20:00+08:00',
          freshness: 1,
          confidence: 1,
          mappingQuality: 'explicit',
          isStale: false,
          stockImpacts: [{ symbol: 'AAA', impact: 2, sentiment: 'positive', rationale: 'new order' }]
        }
      ]
    }
  });

  const sell = summary.recommendedActions.find((item) => item.type === 'SELL_CANDIDATE' && item.symbol === 'AAA');
  assert.equal(sell, undefined);
  const review = summary.positionReview.find((item) => item.symbol === 'AAA');
  assert.equal(review?.exitSignal, 'hold');
});

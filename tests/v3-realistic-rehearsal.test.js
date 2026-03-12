import test from 'node:test';
import assert from 'node:assert/strict';
import { MomentumRotationStrategy } from '../src/strategy/decision-engine.js';
import { ExecutionPlanner } from '../src/strategy/execution-planner.js';
import { RiskGuard, createRiskProfile } from '../src/strategy/risk-guard.js';
import { SafetyEvaluator } from '../src/strategy/safety-evaluator.js';

function buildConfig(overrides = {}) {
  return {
    allowExecution: false,
    dryRun: true,
    maxPositionPct: 0.35,
    maxTotalPositionPct: 0.95,
    minCashReservePct: 0.05,
    maxDailyTurnoverPct: 0.35,
    ...overrides
  };
}

test('realistic rehearsal rotates out damaged holding, funds buys, and still stays dry-run', () => {
  const strategy = new MomentumRotationStrategy();
  const stocks = [
    { symbol: 'sh600050', name: '中国联通', price: 5.04, volume: 238923257, change_rate: 0.0161 },
    { symbol: 'sh600438', name: '通威股份', price: 18.62, volume: 162512375, change_rate: 0.0253 },
    { symbol: 'sh600011', name: '华能国际', price: 7.71, volume: 138885107, change_rate: 0.0252 },
    { symbol: 'sh600025', name: '华能水电', price: 12.4, volume: 82000000, change_rate: -0.012 },
    { symbol: 'sh600028', name: '中国石化', price: 6.7, volume: 91000000, change_rate: 0.004 }
  ];

  const portfolio = {
    cash: 120000,
    total_value: 1000000,
    holdings_value: 880000,
    holdings: [
      { symbol: 'sh600025', shares: 50000, avgPrice: 13.6, current_price: 12.4, market_value: 620000 },
      { symbol: 'sh600028', shares: 30000, avgPrice: 6.1, current_price: 6.7, market_value: 201000 }
    ]
  };

  const holdings = portfolio.holdings;
  const news = {
    source: 'test-fixture',
    available: true,
    warnings: [],
    items: [
      {
        id: 'ai-1',
        headline: '高热度算力与AI基础设施订单加速释放',
        source: 'manual',
        heat: 5,
        sentiment: 'positive',
        mappingQuality: 'explicit',
        freshness: 0.95,
        confidence: 1,
        hoursOld: 3.2,
        isStale: false,
        stockImpacts: [
          { symbol: 'sh600050', impact: 2, sentiment: 'positive', rationale: '运营商算网直接受益。' }
        ]
      },
      {
        id: 'power-1',
        headline: '传统能源高位分歧扩大，防御电力追涨风险上升',
        source: 'manual',
        heat: 4,
        sentiment: 'negative',
        mappingQuality: 'explicit',
        freshness: 0.92,
        confidence: 1,
        hoursOld: 4.1,
        isStale: false,
        stockImpacts: [
          { symbol: 'sh600025', impact: 2, sentiment: 'negative', rationale: '高位防御电力继续追涨性价比下降。' }
        ]
      },
      {
        id: 'oil-1',
        headline: '油价波动加剧但尚未形成单边利空',
        source: 'manual',
        heat: 2,
        sentiment: 'negative',
        mappingQuality: 'explicit',
        freshness: 0.9,
        confidence: 0.9,
        hoursOld: 5,
        isStale: false,
        stockImpacts: [
          { symbol: 'sh600028', impact: 1, sentiment: 'negative', rationale: '追高风险增加，但未到强制退出级别。' }
        ]
      }
    ],
    stats: {
      total: 3,
      explicit: 3,
      inferred: 0,
      stale: 0,
      unmapped: 0,
      mappedSymbols: 3,
      explicitRatio: 1,
      freshnessRatio: 1,
      avgConfidence: 0.97
    }
  };

  const strategySummary = strategy.evaluate({
    stocks,
    portfolio,
    holdings,
    leaderboard: [],
    trades: [],
    news
  });

  const sell = strategySummary.recommendedActions.find((item) => item.type === 'SELL_CANDIDATE' && item.symbol === 'sh600025');
  assert.ok(sell, 'expected damaged utility holding to be marked for trim/exit');
  assert.match(sell.reason, /追涨|rotation|Relative strength|Negative/i);

  const planner = new ExecutionPlanner();
  const profile = createRiskProfile(buildConfig());
  const plan = planner.build(strategySummary, { portfolio, holdings, trades: [] }, profile);
  const guard = new RiskGuard(profile).evaluate(plan, { portfolio, holdings, trades: [] });

  assert.ok(plan.sellOrders.length >= 1, 'expected at least one sell order in realistic rehearsal');
  assert.ok(plan.expectedSellProceeds > 0, 'expected sell proceeds to fund rotation');
  assert.ok(plan.buyOrders.length >= 1, 'expected at least one buy order after funded rotation');
  assert.ok(guard.executableOrders.some((order) => order.side === 'SELL'), 'sell order should survive risk guard');
  assert.ok(guard.executableOrders.some((order) => order.side === 'BUY'), 'buy order should survive risk guard');

  const safety = new SafetyEvaluator().evaluate({
    config: buildConfig(),
    news,
    strategySummary,
    guard,
    plan,
    executionResults: guard.executableOrders.map((order) => ({ ...order, status: 'DRY_RUN' })),
    portfolio
  });

  assert.equal(safety.recommendation, 'keep-dry-run');
  assert.equal(safety.liveReady, false);
  assert.ok(
    safety.checklist.some((item) => item.item === 'Rotation funding realism' && item.status === 'pass'),
    'expected rotation funding realism to pass when sells fund buys conservatively'
  );
  assert.ok(
    safety.checklist.some((item) => item.item === 'Portfolio realism' && item.status === 'pass'),
    'expected holdings-based rehearsal to upgrade portfolio realism'
  );
  assert.ok(
    safety.checklist.some((item) => item.item === 'Portfolio deployment depth' && item.status === 'pass'),
    'expected invested portfolio to pass deployment-depth check'
  );
  assert.ok(safety.reasons.some((item) => item.includes('ALLOW_EXECUTION=false')));
  assert.ok(safety.reasons.some((item) => item.includes('DRY_RUN=true')));
});

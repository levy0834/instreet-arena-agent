import test from 'node:test';
import assert from 'node:assert/strict';

import { RiskGuard, createRiskProfile } from '../src/strategy/risk-guard.js';
import { marketDateKey } from '../src/utils/market-time.js';

function buildProfile(overrides = {}) {
  return createRiskProfile({
    maxPositionPct: 0.8,
    maxTotalPositionPct: 0.95,
    minCashReservePct: 0.05,
    maxDailyTurnoverPct: 0.25,
    maxHoldings: 8,
    maxSectorExposurePct: 0.9,
    maxOrderPct: 0.25,
    allowExecution: false,
    dryRun: true,
    ...overrides
  });
}

function sameMarketDayTimestamp() {
  return `${marketDateKey()}T09:35:00+08:00`;
}

test('RiskGuard enforces cumulative daily turnover across multiple buys', () => {
  const guard = new RiskGuard(buildProfile({ maxDailyTurnoverPct: 0.2 }));

  const result = guard.evaluate(
    {
      orders: [
        { symbol: 'AAA', side: 'BUY', quantity: 1000, limitPrice: 10 },
        { symbol: 'BBB', side: 'BUY', quantity: 1000, limitPrice: 10 }
      ]
    },
    {
      portfolio: { cash: 100000, total_value: 100000, holdings_value: 0 },
      holdings: [],
      trades: [{ symbol: 'OLD', side: 'BUY', quantity: 500, price: 10, executed_at: sameMarketDayTimestamp() }]
    }
  );

  assert.equal(result.executableOrders.length, 1);
  assert.equal(result.executableOrders[0].symbol, 'AAA');
  assert.equal(result.blockedOrders.length, 1);
  assert.equal(result.blockedOrders[0].symbol, 'BBB');
  assert.equal(result.blockedOrders[0].blockedReason, 'daily-turnover-limit');
  assert.equal(Number(result.projectedTurnover.toFixed(4)), 0.15);
});

test('RiskGuard applies rank-mode turnover scaling when evaluating buys', () => {
  const profile = buildProfile({ maxDailyTurnoverPct: 0.35 });
  const baseContext = {
    portfolio: { cash: 100000, total_value: 100000, holdings_value: 0 },
    holdings: [],
    trades: [{ symbol: 'OLD', side: 'BUY', quantity: 1200, price: 10, executed_at: sameMarketDayTimestamp() }]
  };
  const orderPlan = {
    orders: [{ symbol: 'AAA', side: 'BUY', quantity: 2000, limitPrice: 10 }]
  };

  const defend = new RiskGuard(profile).evaluate(
    { ...orderPlan, rankMode: { mode: 'defend-rank', turnoverScale: 0.75 } },
    baseContext
  );
  const sprint = new RiskGuard(profile).evaluate(
    { ...orderPlan, rankMode: { mode: 'sprint', turnoverScale: 1.15 } },
    baseContext
  );

  assert.equal(defend.executableOrders.length, 0);
  assert.equal(defend.blockedOrders[0].blockedReason, 'daily-turnover-limit');
  assert.equal(Number(defend.adjustedMaxDailyTurnoverPct.toFixed(4)), 0.2625);
  assert.equal(sprint.executableOrders.length, 1);
  assert.equal(Number(sprint.adjustedMaxDailyTurnoverPct.toFixed(4)), 0.4025);
});

test('RiskGuard keeps sell-side de-risking executable but blocks follow-up buy when turnover budget is already consumed', () => {
  const guard = new RiskGuard(buildProfile({ maxDailyTurnoverPct: 0.25 }));

  const result = guard.evaluate(
    {
      orders: [
        { symbol: 'AAA', side: 'SELL', quantity: 3000, limitPrice: 10 },
        { symbol: 'BBB', side: 'BUY', quantity: 600, limitPrice: 10 }
      ]
    },
    {
      portfolio: { cash: 20000, total_value: 100000, holdings_value: 30000 },
      holdings: [{ symbol: 'AAA', shares: 3000, market_value: 30000 }],
      trades: [{ symbol: 'OLD', side: 'BUY', quantity: 2000, price: 10, executed_at: sameMarketDayTimestamp() }]
    }
  );

  assert.equal(result.executableOrders.length, 1);
  assert.equal(result.executableOrders[0].side, 'SELL');
  assert.equal(result.blockedOrders.length, 1);
  assert.equal(result.blockedOrders[0].side, 'BUY');
  assert.equal(result.blockedOrders[0].blockedReason, 'daily-turnover-limit');
  assert.equal(result.projectedTurnover, 0.5);
  assert.equal(result.projectedBuyTurnover, 0.2);
});

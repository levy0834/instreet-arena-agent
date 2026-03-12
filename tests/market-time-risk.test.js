import test from 'node:test';
import assert from 'node:assert/strict';

import { marketDateKey, normalizeDateInputToMarketDay } from '../src/utils/market-time.js';
import { RiskGuard, createRiskProfile } from '../src/strategy/risk-guard.js';

test('marketDateKey uses Asia/Shanghai trading day instead of raw UTC date', () => {
  const utcLateAfternoon = new Date('2026-03-11T16:30:00.000Z');
  assert.equal(marketDateKey(utcLateAfternoon), '2026-03-12');
  assert.equal(normalizeDateInputToMarketDay('2026-03-11'), '2026-03-11');
});

test('RiskGuard counts same Shanghai trading day turnover and T+1 lock correctly', () => {
  const profile = createRiskProfile({
    maxPositionPct: 0.8,
    maxTotalPositionPct: 0.95,
    minCashReservePct: 0.05,
    maxDailyTurnoverPct: 0.5,
    allowExecution: false,
    dryRun: true
  });

  const guard = new RiskGuard(profile);
  const now = new Date();
  const todayKey = marketDateKey(now);
  const sameMarketDayBuy = todayKey === '2026-03-12' ? '2026-03-11T16:20:00.000Z' : `${todayKey}T09:35:00+08:00`;

  const result = guard.evaluate(
    {
      orders: [{ symbol: 'AAA', side: 'SELL', quantity: 100, limitPrice: 10 }]
    },
    {
      portfolio: { cash: 50000, total_value: 100000, holdings_value: 1000 },
      holdings: [{ symbol: 'AAA', shares: 100, market_value: 1000 }],
      trades: [
        { symbol: 'AAA', side: 'BUY', quantity: 100, price: 10, executed_at: sameMarketDayBuy }
      ]
    }
  );

  assert.equal(result.executableOrders.length, 0);
  assert.equal(result.blockedOrders[0].blockedReason, 't-plus-1-lock');
  assert.ok(result.todaysTurnover > 0);
});


test('RiskGuard normalizes holding and trade symbols for sell checks and cooldown windows', () => {
  const profile = createRiskProfile({
    maxPositionPct: 0.8,
    maxTotalPositionPct: 0.95,
    minCashReservePct: 0.05,
    maxDailyTurnoverPct: 0.8,
    cooldownMinutes: 30,
    allowExecution: false,
    dryRun: true
  });

  const guard = new RiskGuard(profile);
  const result = guard.evaluate(
    {
      orders: [
        { symbol: 'sz000001', side: 'SELL', quantity: 100, limitPrice: 10 },
        { symbol: 'SZ000001', side: 'BUY', quantity: 100, limitPrice: 10 }
      ]
    },
    {
      portfolio: { cash: 20000, total_value: 50000, holdings_value: 5000 },
      holdings: [{ stockCode: 'SZ000001', shares: 500, market_value: 5000 }],
      trades: [
        { code: 'sz000001', side: 'SELL', quantity: 100, price: 10, executed_at: '2026-03-12T01:45:00.000Z' }
      ]
    }
  );

  assert.equal(result.executableOrders.length, 2);
  assert.equal(result.executableOrders[0].side, 'SELL');
  assert.equal(result.executableOrders[1].side, 'BUY');
  assert.equal(result.blockedOrders.length, 0);
});

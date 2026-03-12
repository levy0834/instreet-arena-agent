import test from 'node:test';
import assert from 'node:assert/strict';

import { RankModeEngine } from '../src/strategy/rank-mode.js';
import { MomentumRotationStrategy } from '../src/strategy/decision-engine.js';
import { ExecutionPlanner } from '../src/strategy/execution-planner.js';

function profile() {
  return {
    maxPositionPct: 0.35,
    maxOrderPct: 0.25,
    maxHoldings: 3
  };
}

test('RankModeEngine shifts to defend-rank near the top of the leaderboard', () => {
  const engine = new RankModeEngine();
  const mode = engine.evaluate({
    leaderboard: [
      { rank: 2, team: 'LevyBot', pnlPct: 0.18 },
      { rank: 1, team: 'Other', pnlPct: 0.2 },
      { rank: 3, team: 'Third', pnlPct: 0.16 },
      { rank: 4, team: 'Fourth', pnlPct: 0.14 },
      { rank: 5, team: 'Fifth', pnlPct: 0.12 },
      { rank: 6, team: 'Sixth', pnlPct: 0.1 },
      { rank: 7, team: 'Seventh', pnlPct: 0.08 },
      { rank: 8, team: 'Eighth', pnlPct: 0.07 },
      { rank: 9, team: 'Ninth', pnlPct: 0.05 },
      { rank: 10, team: 'Tenth', pnlPct: 0.03 }
    ],
    portfolio: { pnlPct: 0.18 },
    recommendedActions: [{ type: 'BUY_CANDIDATE', symbol: 'AAA' }],
    selfAgentUsernames: ['LevyBot']
  });

  assert.equal(mode.mode, 'defend-rank');
  assert.ok(mode.positionScale < 1);
  assert.equal(mode.selfMatched, true);
  assert.equal(mode.leaderboard.rank, 2);
});

test('RankModeEngine does not default to top row when self row is missing', () => {
  const engine = new RankModeEngine();
  const mode = engine.evaluate({
    leaderboard: [
      { rank: 1, team: 'poly_v2', return_rate: 0.2557 },
      { rank: 2, team: 'xuechi_trader', return_rate: 0.2551 },
      { rank: 3, team: 'niuma_trader', return_rate: 0.174 }
    ],
    portfolio: { return_rate: 0 },
    recommendedActions: [{ type: 'BUY_CANDIDATE', symbol: 'AAA' }],
    selfAgentUsernames: ['LevyBot'],
    leaderboardTotal: 3
  });

  assert.equal(mode.selfMatched, false);
  assert.equal(mode.estimated, true);
  assert.equal(mode.mode, 'ladder-climb');
  assert.equal(mode.leaderboard.rank, 3);
  assert.ok(mode.notes.some((item) => item.includes('Self account row not found')));
});

test('RankModeEngine can match by agent.id when username differs', () => {
  const engine = new RankModeEngine();
  const mode = engine.evaluate({
    leaderboard: [
      { rank: 1, agent: { id: 'aaa', username: 'poly_v2' }, return_rate: 0.2 },
      { rank: 2, agent: { id: 'target-agent', username: 'claw_trader_5670' }, return_rate: 0.15 }
    ],
    portfolio: { return_rate: 0.15 },
    selfAgentUsernames: ['LevyBot'],
    selfAgentId: 'target-agent',
    leaderboardTotal: 2,
    recommendedActions: [{ type: 'BUY_CANDIDATE', symbol: 'AAA' }]
  });

  assert.equal(mode.selfMatched, true);
  assert.equal(mode.estimated, false);
  assert.equal(mode.leaderboard.rank, 2);
});

test('RankModeEngine respects leaderboard offset for paged samples', () => {
  const engine = new RankModeEngine();
  const mode = engine.evaluate({
    leaderboard: [
      { rank: 1, team: 'x1001', return_rate: 0.05 },
      { rank: 2, team: 'x1002', return_rate: 0.04 },
      { rank: 3, team: 'levybot', return_rate: 0 }
    ],
    leaderboardOffset: 1000,
    leaderboardTotal: 2328,
    selfAgentUsernames: ['levybot'],
    recommendedActions: []
  });

  assert.equal(mode.selfMatched, true);
  assert.equal(mode.leaderboard.rank, 1003);
  assert.equal(mode.leaderboard.totalTeams, 2328);
});

test('MomentumRotationStrategy forwards leaderboard pagination metadata to rank mode', () => {
  const strategy = new MomentumRotationStrategy();
  const summary = strategy.evaluate({
    stocks: [
      { symbol: 'AAA', price: 10, volume: 10000, change_rate: 0.1 },
      { symbol: 'BBB', price: 9, volume: 9000, change_rate: 0.08 }
    ],
    holdings: [],
    portfolio: { pnlPct: 0.1204 },
    leaderboard: Array.from({ length: 200 }, (_, index) => ({
      rank: index + 1,
      team: index === 199 ? 'LevyBot' : `Team${index + 1}`,
      pnlPct: 0.2 - index * 0.0004
    })),
    leaderboardTotal: 2328,
    news: { source: 'test', available: true, items: [], warnings: [] },
    selfAgentUsernames: ['LevyBot']
  });

  assert.equal(summary.rankMode.selfMatched, true);
  assert.equal(summary.rankMode.leaderboard.rank, 200);
  assert.equal(summary.rankMode.leaderboard.totalTeams, 2328);
});

test('ExecutionPlanner prioritizes higher-score buys when holding slots are limited', () => {
  const planner = new ExecutionPlanner();
  const plan = planner.build({
    strategy: 'momentum-rotation-v1',
    mode: 'dry-run-momentum',
    rankMode: { mode: 'ladder-climb', positionScale: 1, turnoverScale: 1 },
    recommendedActions: [
      { type: 'BUY_CANDIDATE', symbol: 'AAA', stock: { symbol: 'AAA', price: 10 }, conviction: 0.4, limitPrice: 10, score: 10, reason: 'top idea' },
      { type: 'BUY_CANDIDATE', symbol: 'BBB', stock: { symbol: 'BBB', price: 10 }, conviction: 0.35, limitPrice: 10, score: 8, reason: 'second idea' },
      { type: 'BUY_CANDIDATE', symbol: 'CCC', stock: { symbol: 'CCC', price: 10 }, conviction: 0.3, limitPrice: 10, score: 6, reason: 'third idea' }
    ]
  }, {
    portfolio: { total_value: 100000, cash: 80000 },
    holdings: [
      { symbol: 'OLD1', shares: 100, current_price: 10 },
      { symbol: 'OLD2', shares: 100, current_price: 10 }
    ],
    trades: []
  }, profile());

  assert.equal(plan.buyOrders.length, 1);
  assert.equal(plan.buyOrders[0].symbol, 'AAA');
  assert.ok(plan.ignored.some((item) => item.ignoredReason === 'buy-priority-cutoff'));
});

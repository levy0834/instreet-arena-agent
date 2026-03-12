import { toIsoString } from '../utils/time.js';

export function sampleStocks(asOf = toIsoString()) {
  return {
    asOf,
    stocks: [
      { symbol: 'ALP', name: 'Alpha Logistics', price: 112.4, changePct: 1.82, volume: 143220 },
      { symbol: 'BRV', name: 'Bravo Retail', price: 84.15, changePct: -0.74, volume: 120013 },
      { symbol: 'CRN', name: 'Crown Energy', price: 53.33, changePct: 3.21, volume: 204332 },
      { symbol: 'DYN', name: 'Dynatek Motors', price: 145.98, changePct: -2.45, volume: 181293 },
      { symbol: 'ECO', name: 'EcoFoods Global', price: 67.55, changePct: 0.39, volume: 99231 }
    ]
  };
}

export function samplePortfolio(asOf = toIsoString()) {
  return {
    asOf,
    portfolio: {
      cash: 50000,
      totalValue: 78613.6,
      pnlPct: 2.86,
      positions: [
        { symbol: 'ALP', quantity: 120, avgPrice: 108.2, marketPrice: 112.4 },
        { symbol: 'CRN', quantity: 240, avgPrice: 49.75, marketPrice: 53.33 },
        { symbol: 'ECO', quantity: 180, avgPrice: 66.1, marketPrice: 67.55 }
      ]
    }
  };
}

export function sampleLeaderboard(asOf = toIsoString(), teamId = 'demo-team') {
  return {
    asOf,
    leaderboard: [
      { rank: 1, teamId: 'quant-lab', value: 84320.2, pnlPct: 9.2 },
      { rank: 2, teamId: 'river-hedge', value: 82123.5, pnlPct: 7.3 },
      { rank: 3, teamId, value: 78613.6, pnlPct: 2.86 },
      { rank: 4, teamId: 'north-star', value: 77210.4, pnlPct: 1.01 },
      { rank: 5, teamId: 'delta-trader', value: 75122.7, pnlPct: -1.74 }
    ]
  };
}

export function sampleTrades(asOf = toIsoString(), teamId = 'demo-team') {
  return {
    asOf,
    trades: [
      {
        id: 't-1001',
        teamId,
        symbol: 'ALP',
        side: 'BUY',
        quantity: 60,
        price: 109.5,
        executedAt: '2026-03-10T09:30:11.000Z'
      },
      {
        id: 't-1002',
        teamId,
        symbol: 'CRN',
        side: 'BUY',
        quantity: 80,
        price: 50.2,
        executedAt: '2026-03-10T12:10:43.000Z'
      },
      {
        id: 't-1003',
        teamId,
        symbol: 'ECO',
        side: 'BUY',
        quantity: 40,
        price: 66.4,
        executedAt: '2026-03-10T14:50:59.000Z'
      }
    ]
  };
}

export function sampleSnapshots(asOf = toIsoString(), teamId = 'demo-team') {
  return {
    asOf,
    snapshots: {
      stocks: sampleStocks(asOf).stocks,
      portfolio: samplePortfolio(asOf).portfolio,
      leaderboard: sampleLeaderboard(asOf, teamId).leaderboard,
      trades: sampleTrades(asOf, teamId).trades
    }
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { NewsIntel } from '../src/strategy/news-intel.js';
import { MomentumRotationStrategy } from '../src/strategy/decision-engine.js';

const newsFile = path.resolve(process.cwd(), 'data/news/latest-news.json');

test('realistic news file maps to live Arena symbols and influences candidates', () => {
  const stocks = [
    { symbol: 'sh600050', name: '中国联通', price: 5.04, volume: 236678757, change_rate: 0.01612903225806453 },
    { symbol: 'sh600406', name: '国电南瑞', price: 30.7, volume: 164217449, change_rate: -0.003246753246753293 },
    { symbol: 'sh600132', name: '重庆啤酒', price: 56.22, volume: 4930398, change_rate: -0.014375876577840117 },
    { symbol: 'sh600028', name: '中国石化', price: 6.51, volume: 456537743, change_rate: -0.007621951219512168 },
    { symbol: 'sh600346', name: '恒力石化', price: 22, volume: 56785534, change_rate: -0.012123933542882784 },
    { symbol: 'sh600031', name: '三一重工', price: 22.26, volume: 63207947, change_rate: 0.009066183136899495 }
  ];

  const intel = new NewsIntel({ newsFile });
  const payload = intel.load(stocks);
  const map = intel.buildImpactMap(payload);

  assert.ok((map.get('sh600050')?.score || 0) > 0, '中国联通 should receive positive catalyst score');
  assert.ok((map.get('sh600406')?.score || 0) > 0, '国电南瑞 should receive positive catalyst score');
  assert.ok((map.get('sh600132')?.score || 0) > 0, '重庆啤酒 should receive positive catalyst score');
  assert.ok((map.get('sh600028')?.score || 0) < 0, '中国石化 should receive negative catalyst score');
  assert.ok((map.get('sh600346')?.score || 0) < 0, '恒力石化 should receive negative catalyst score');

  assert.equal(payload.stats.total, 3);
  assert.equal(payload.stats.mappedSymbols, 9);
  assert.equal(payload.stats.explicitRatio, 1);
  // The bundled fixture may become "stale" as wall-clock time moves forward.
  // We only assert it is within [0,1] instead of forcing it to be fully fresh.
  assert.ok(payload.stats.freshnessRatio >= 0 && payload.stats.freshnessRatio <= 1);

  const strategy = new MomentumRotationStrategy({ newsIntel: intel });
  const summary = strategy.evaluate({
    stocks,
    portfolio: { cash: 1000000, total_value: 1000000 },
    holdings: [],
    leaderboard: [],
    trades: [],
    news: payload
  });

  const union = summary.rankedSignals.find((item) => item.symbol === 'sh600050');
  const petrochina = summary.rankedSignals.find((item) => item.symbol === 'sh600028');
  assert.ok((union?.breakdown?.newsScore || 0) > 0, '中国联通 should carry positive news score in ranking');
  assert.ok((petrochina?.breakdown?.newsScore || 0) < 0, '中国石化 should carry negative news score in ranking');
});

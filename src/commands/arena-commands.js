import { flagAsBoolean } from '../utils/cli.js';
import { parseDateInput, toIsoString } from '../utils/time.js';
import { generateDailyReport } from '../reports/daily-report.js';
import { runCycle } from './run-cycle.js';
import { NewsIntel } from '../strategy/news-intel.js';

function normalizeSymbol(symbol) {
  const raw = String(symbol || '').trim();
  if (!raw) return raw;

  // Arena trade API expects `sh600519` / `sz000858`.
  const lower = raw.toLowerCase();
  if (/^(sh|sz)\d{6}$/.test(lower)) return lower;

  const upper = raw.toUpperCase();
  if (/^(SH|SZ)\d{6}$/.test(upper)) return upper.toLowerCase();

  return lower;
}

function normalizeHoldings(portfolio = {}) {
  const raw = portfolio.holdings || portfolio.positions || [];
  return raw.map((entry) => ({
    ...entry,
    symbol: entry.symbol,
    shares: Number(entry.shares ?? entry.quantity ?? 0),
    market_value: Number(entry.market_value ?? entry.marketValue ?? Number(entry.marketPrice || 0) * Number(entry.quantity || 0)),
    current_price: Number(entry.current_price ?? entry.marketPrice ?? entry.price ?? 0)
  }));
}

async function persistIfEnabled(store, type, payload, flags, command) {
  const shouldSave = !flagAsBoolean(flags['no-save'], false);

  if (!shouldSave) {
    return null;
  }

  return store.save(type, payload, {
    command,
    source: payload.source || 'unknown',
    recordedAt: payload.asOf || toIsoString()
  });
}

function loadNewsPayload(ctx, stocks = []) {
  const intel = new NewsIntel({
    newsFile: ctx.config.newsFile,
    maxNewsAgeHours: ctx.config.maxNewsAgeHours
  });
  return intel.load(stocks);
}

export async function runJoin(ctx) {
  const response = await ctx.client.join({ teamId: ctx.flags.team || ctx.config.teamId });
  await persistIfEnabled(ctx.store, 'join', response, ctx.flags, 'join');
  return response;
}

export async function runStocks(ctx) {
  const response = await ctx.client.stocks();
  await persistIfEnabled(ctx.store, 'stocks', response, ctx.flags, 'stocks');
  return response;
}

export async function runLeaderboard(ctx) {
  const response = await ctx.client.leaderboard();
  await persistIfEnabled(ctx.store, 'leaderboard', response, ctx.flags, 'leaderboard');
  return response;
}

export async function runPortfolio(ctx) {
  const response = await ctx.client.portfolio();
  await persistIfEnabled(ctx.store, 'portfolio', response, ctx.flags, 'portfolio');
  return response;
}

export async function runTrades(ctx) {
  const response = await ctx.client.trades();
  await persistIfEnabled(ctx.store, 'trades', response, ctx.flags, 'trades');
  return response;
}

export async function runTrade(ctx) {
  const symbol = normalizeSymbol(ctx.flags.symbol || '');
  const side = (ctx.flags.side || '').toUpperCase();
  const quantity = Number(ctx.flags.qty || ctx.flags.quantity || 0);

  if (!symbol || !side || !quantity) {
    throw new Error('trade command requires --symbol, --side (BUY/SELL), and --qty.');
  }

  const payload = {
    symbol,
    side,
    quantity,
    limitPrice: ctx.flags.price ? Number(ctx.flags.price) : undefined
  };

  const response = await ctx.client.trade(payload);
  await persistIfEnabled(ctx.store, 'trade', response, ctx.flags, 'trade');
  return response;
}

export async function runSnapshots(ctx) {
  let response;

  try {
    response = await ctx.client.snapshots();
  } catch (_error) {
    const [stocks, portfolio, leaderboard, trades] = await Promise.all([
      ctx.client.stocks(),
      ctx.client.portfolio(),
      ctx.client.leaderboard(),
      ctx.client.trades()
    ]);

    response = {
      asOf: toIsoString(),
      source: 'composed-local',
      snapshots: {
        stocks: stocks.stocks,
        portfolio: portfolio.portfolio,
        leaderboard: leaderboard.leaderboard,
        trades: trades.trades
      }
    };
  }

  await persistIfEnabled(ctx.store, 'snapshots', response, ctx.flags, 'snapshots');
  return response;
}

export async function runDecide(ctx) {
  const [stocks, portfolio, trades, leaderboard] = await Promise.all([
    ctx.client.stocks(),
    ctx.client.portfolio(),
    ctx.client.trades(),
    ctx.client.leaderboard()
  ]);

  const news = loadNewsPayload(ctx, stocks.stocks);
  const strategySummary = ctx.strategy.evaluate({
    stocks: stocks.stocks,
    portfolio: portfolio.portfolio,
    holdings: normalizeHoldings(portfolio.portfolio),
    trades: trades.trades,
    leaderboard: leaderboard.leaderboard,
    leaderboardTotal: leaderboard.total,
    leaderboardOffset: 0,
    news,
    now: toIsoString(),
    selfAgentUsernames: ctx.config.selfAgentUsernames,
    selfAgentId: ctx.config.selfAgentId,
    targetRankForSprint: ctx.config.targetRankForSprint,
    sprintGapThresholdPct: ctx.config.sprintGapThresholdPct
  });

  await persistIfEnabled(
    ctx.store,
    'decisions',
    {
      asOf: toIsoString(),
      source: 'local-strategy',
      strategySummary
    },
    ctx.flags,
    'decide'
  );

  return strategySummary;
}

export async function runReport(ctx) {
  const day = parseDateInput(ctx.flags.date);
  const records = await ctx.store.listByDate(day);

  if (!records.length) {
    const snapshots = await runSnapshots(ctx);
    await ctx.store.save('snapshots', snapshots, {
      command: 'report-bootstrap',
      source: snapshots.source || 'unknown',
      recordedAt: snapshots.asOf || toIsoString()
    });
  }

  const refreshedRecords = await ctx.store.listByDate(day);
  const latestByType = await ctx.store.latestByType(day);

  const latestStocks = latestByType.get('stocks')?.data?.stocks || latestByType.get('snapshots')?.data?.snapshots?.stocks || [];
  const latestPortfolio =
    latestByType.get('portfolio')?.data?.portfolio || latestByType.get('snapshots')?.data?.snapshots?.portfolio || null;
  const latestLeaderboard = latestByType.get('leaderboard')?.data?.leaderboard || latestByType.get('snapshots')?.data?.snapshots?.leaderboard || [];
  const latestTrades = latestByType.get('trades')?.data?.trades || latestByType.get('snapshots')?.data?.snapshots?.trades || [];
  const latestHoldings = normalizeHoldings(latestPortfolio || {});
  const news = loadNewsPayload(ctx, latestStocks);

  const strategySummary = ctx.strategy.evaluate({
    stocks: latestStocks,
    portfolio: latestPortfolio,
    leaderboard: latestLeaderboard,
    leaderboardTotal: latestByType.get('leaderboard')?.data?.total,
    leaderboardOffset: 0,
    trades: latestTrades,
    holdings: latestHoldings,
    news,
    now: toIsoString(),
    selfAgentUsernames: ctx.config.selfAgentUsernames,
    selfAgentId: ctx.config.selfAgentId,
    targetRankForSprint: ctx.config.targetRankForSprint,
    sprintGapThresholdPct: ctx.config.sprintGapThresholdPct
  });

  const result = await generateDailyReport({
    day,
    records: refreshedRecords,
    latestByType,
    strategySummary,
    reportsDir: ctx.config.reportsDir,
    config: ctx.config
  });

  return {
    day,
    reportPath: result.outputPath,
    snapshots: refreshedRecords.length,
    strategy: strategySummary
  };
}

export { runCycle };

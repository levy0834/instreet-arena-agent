import { dateKey, toIsoString } from '../utils/time.js';
import { ExecutionPlanner } from '../strategy/execution-planner.js';
import { RiskGuard, createRiskProfile } from '../strategy/risk-guard.js';
import { generateDailyReport } from '../reports/daily-report.js';
import { NewsIntel } from '../strategy/news-intel.js';
import { SafetyEvaluator } from '../strategy/safety-evaluator.js';

function normalizeHolding(entry = {}) {
  return {
    ...entry,
    symbol: entry.symbol,
    shares: Number(entry.shares ?? entry.quantity ?? 0),
    market_value: Number(entry.market_value ?? entry.marketValue ?? Number(entry.marketPrice || 0) * Number(entry.quantity || 0)),
    current_price: Number(entry.current_price ?? entry.marketPrice ?? entry.price ?? 0)
  };
}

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

function asFriendlyOrder(order = {}) {
  return {
    ...order,
    symbol: normalizeSymbol(order.symbol)
  };
}

export async function runCycle(ctx) {
  const [stocks, portfolio, leaderboard, trades, snapshots] = await Promise.all([
    ctx.client.stocks(),
    ctx.client.portfolio(),
    ctx.client.leaderboard(),
    ctx.client.trades(),
    ctx.client.snapshots().catch(() => ({ snapshots: [] }))
  ]);

  const normalizedPortfolio = portfolio.portfolio || portfolio;
  const holdings = (portfolio.holdings || normalizedPortfolio?.holdings || normalizedPortfolio?.positions || []).map(normalizeHolding);
  const news = new NewsIntel({ newsFile: ctx.config.newsFile, maxNewsAgeHours: ctx.config.maxNewsAgeHours }).load(stocks.stocks);
  const strategySummary = ctx.strategy.evaluate({
    stocks: stocks.stocks,
    portfolio: normalizedPortfolio,
    holdings,
    leaderboard: leaderboard.leaderboard,
    leaderboardTotal: leaderboard.total,
    leaderboardOffset: 0,
    trades: trades.trades,
    snapshots: snapshots.snapshots,
    news,
    now: toIsoString(),
    selfAgentUsernames: ctx.config.selfAgentUsernames,
    selfAgentId: ctx.config.selfAgentId,
    targetRankForSprint: ctx.config.targetRankForSprint,
    sprintGapThresholdPct: ctx.config.sprintGapThresholdPct
  });

  const profile = createRiskProfile(ctx.config);
  const planner = new ExecutionPlanner();
  const plan = planner.build(strategySummary, {
    portfolio: normalizedPortfolio,
    holdings,
    trades: trades.trades
  }, profile);

  const normalizedPlan = {
    ...plan,
    orders: (plan.orders || []).map(asFriendlyOrder),
    sellOrders: (plan.sellOrders || []).map(asFriendlyOrder),
    buyOrders: (plan.buyOrders || []).map(asFriendlyOrder)
  };

  const guard = new RiskGuard(profile);
  const guarded = guard.evaluate(normalizedPlan, {
    portfolio: normalizedPortfolio,
    holdings,
    trades: trades.trades,
    stocks: stocks.stocks
  });

  const executionResults = [];
  for (const order of guarded.executableOrders) {
    const normalizedOrder = asFriendlyOrder(order);

    if (!ctx.config.allowExecution || ctx.config.dryRun) {
      executionResults.push({
        ...normalizedOrder,
        status: 'DRY_RUN',
        executed: false
      });
      continue;
    }

    try {
      const result = await ctx.client.trade({
        symbol: normalizedOrder.symbol,
        side: normalizedOrder.side,
        quantity: normalizedOrder.quantity,
        limitPrice: normalizedOrder.limitPrice
      });

      executionResults.push({
        ...normalizedOrder,
        status: result.trade?.status || 'submitted',
        executed: true,
        trade: result.trade
      });
    } catch (error) {
      executionResults.push({
        ...normalizedOrder,
        status: 'FAILED',
        executed: false,
        error: error?.message || String(error)
      });
    }
  }

  const safety = new SafetyEvaluator().evaluate({
    config: ctx.config,
    news,
    strategySummary,
    guard: guarded,
    plan: normalizedPlan,
    executionResults,
    portfolio: normalizedPortfolio
  });

  const runCycleSummary = {
    asOf: toIsoString(),
    source: ctx.config.dryRun ? 'dry-run' : 'execution',
    strategySummary,
    plan: normalizedPlan,
    guard: guarded,
    executionResults,
    news,
    safety,
    portfolioSnapshot: normalizedPortfolio,
    holdingsSnapshot: holdings,
    leaderboardSnapshot: leaderboard.leaderboard,
    tradeSnapshot: trades.trades,
    stockSnapshot: stocks.stocks,
    snapshotPayload: snapshots.snapshots
  };

  await ctx.store.save('run', runCycleSummary, {
    command: 'run',
    source: ctx.config.dryRun ? 'dry-run' : 'execution',
    recordedAt: toIsoString()
  });

  const day = dateKey();
  const refreshedRecords = await ctx.store.listByDate(day);
  const latestByType = await ctx.store.latestByType(day);
  const report = await generateDailyReport({
    day,
    records: refreshedRecords,
    latestByType,
    strategySummary: {
      ...strategySummary,
      executableOrders: guarded.executableOrders,
      blockedOrders: guarded.blockedOrders,
      executionResults,
      safety,
      run: runCycleSummary
    },
    reportsDir: ctx.config.reportsDir,
    config: ctx.config
  });

  return {
    asOf: toIsoString(),
    strategy: strategySummary,
    plan: normalizedPlan,
    risk: guarded,
    executionResults,
    reportPath: report.outputPath,
    dryRun: ctx.config.dryRun,
    allowExecution: ctx.config.allowExecution,
    news,
    safety
  };
}

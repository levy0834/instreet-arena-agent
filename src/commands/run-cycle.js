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
  const guard = new RiskGuard(profile);
  const guarded = guard.evaluate(plan, {
    portfolio: normalizedPortfolio,
    holdings,
    trades: trades.trades,
    stocks: stocks.stocks
  });

  const executionResults = [];
  for (const order of guarded.executableOrders) {
    if (!ctx.config.allowExecution || ctx.config.dryRun) {
      executionResults.push({
        ...order,
        status: 'DRY_RUN',
        executed: false
      });
      continue;
    }

    const result = await ctx.client.trade({
      symbol: order.symbol,
      side: order.side,
      quantity: order.quantity,
      limitPrice: order.limitPrice
    });

    executionResults.push({
      ...order,
      status: result.trade?.status || 'submitted',
      executed: true,
      trade: result.trade
    });
  }

  const safety = new SafetyEvaluator().evaluate({
    config: ctx.config,
    news,
    strategySummary,
    guard: guarded,
    plan,
    executionResults,
    portfolio: normalizedPortfolio
  });

  const runCycleSummary = {
    asOf: toIsoString(),
    source: ctx.config.dryRun ? 'dry-run' : 'execution',
    strategySummary,
    plan,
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
    plan,
    risk: guarded,
    executionResults,
    reportPath: report.outputPath,
    dryRun: ctx.config.dryRun,
    allowExecution: ctx.config.allowExecution,
    news,
    safety
  };
}

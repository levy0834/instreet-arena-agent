import path from 'node:path';
import { ensureDir, writeJson } from '../utils/fs.js';

function money(value) {
  return Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function pct(value) {
  return `${Number(value || 0).toFixed(2)}%`;
}

function normalizeChange(item) {
  return Number(item.changePct ?? item.changeRate ?? item.change_rate ?? 0);
}

function renderTopStocks(stocks = []) {
  if (!stocks.length) {
    return '_No stock snapshot found._';
  }

  const rows = [...stocks]
    .sort((left, right) => Math.abs(normalizeChange(right)) - Math.abs(normalizeChange(left)))
    .slice(0, 5)
    .map(
      (item) => `| ${item.symbol} | ${item.name || '-'} | ${money(item.price)} | ${pct(normalizeChange(item))} | ${item.volume || '-'} |`
    );

  return [
    '| Symbol | Name | Price | Change | Volume |',
    '| --- | --- | ---: | ---: | ---: |',
    ...rows
  ].join('\n');
}

function renderTrades(trades = []) {
  if (!trades.length) {
    return '_No trades captured._';
  }

  const rows = trades.slice(0, 10).map(
    (trade) =>
      `| ${trade.executedAt || '-'} | ${trade.symbol} | ${trade.side} | ${trade.quantity} | ${money(trade.price)} | ${trade.status || 'FILLED'} |`
  );

  return [
    '| Time (UTC) | Symbol | Side | Qty | Price | Status |',
    '| --- | --- | --- | ---: | ---: | --- |',
    ...rows
  ].join('\n');
}

function renderLeaderboard(rows = []) {
  if (!rows.length) {
    return '_No leaderboard data captured._';
  }

  const top = rows.slice(0, 10).map((row) => {
    const team = row.teamId || row.team || row.agent?.username || row.agent?.id || '-';
    const value = row.value ?? row.total_value ?? row.totalValue ?? 0;
    const pnlPct = row.pnlPct ?? row.returnRatePct ?? row.return_rate_pct ?? ((row.return_rate ?? 0) * 100);
    return `| ${row.rank} | ${team} | ${money(value)} | ${pct(pnlPct)} |`;
  });

  return ['| Rank | Team | Value | PnL |', '| ---: | --- | ---: | ---: |', ...top].join('\n');
}

function summarizeCoverage(records) {
  const counts = new Map();
  for (const record of records) {
    counts.set(record.type, (counts.get(record.type) || 0) + 1);
  }

  if (!counts.size) {
    return '- No snapshots recorded for this day.';
  }

  return [...counts.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([type, count]) => `- ${type}: ${count}`)
    .join('\n');
}

function renderRunSummary(runRecord) {
  if (!runRecord) {
    return '_No run-cycle record found for this day._';
  }

  const strategy = runRecord.strategySummary || {};
  const plan = runRecord.plan || {};
  const guard = runRecord.guard || {};
  const execution = Array.isArray(runRecord.executionResults) ? runRecord.executionResults : [];
  const safety = runRecord.safety || {};

  return [
    `- Strategy: ${strategy.strategy || 'n/a'} (${strategy.mode || 'n/a'})`,
    `- Recommended actions: ${strategy.recommendedActions?.length || 0}`,
    `- Watchlist size: ${strategy.watchlist?.length || 0}`,
    `- Planned lot-sized orders: ${plan.orders?.length || 0}`,
    `- Planner split: sell=${plan.sellOrders?.length || 0}, buy=${plan.buyOrders?.length || 0}, ignored=${plan.ignored?.length || 0}`,
    `- Risk approved: ${guard.executableOrders?.length || 0}`,
    `- Risk blocked: ${guard.blockedOrders?.length || 0}`,
    `- Execution results: ${execution.length}`,
    `- Execution source: ${runRecord.source || 'n/a'}`,
    `- Safety verdict: ${safety.recommendation || 'n/a'} / risk=${safety.riskLevel || 'n/a'}`,
    `- Snapshot payloads: stocks=${runRecord.stockSnapshot?.length || 0}, holdings=${runRecord.holdingsSnapshot?.length || 0}, leaderboard=${runRecord.leaderboardSnapshot?.length || 0}, trades=${runRecord.tradeSnapshot?.length || 0}`
  ].join('\n');
}

function renderRankMode(rankMode = {}) {
  if (!rankMode || !rankMode.mode) {
    return '_No rank-mode state available._';
  }

  const board = rankMode.leaderboard || {};
  return [
    `- Mode: ${rankMode.mode}`,
    `- Rank: ${board.rank || '-'} / ${board.totalTeams || '-'}`,
    `- Gap to top: ${pct((board.gapToTop || 0) * 100)}`,
    `- Aggression: ${rankMode.aggression || 1}`,
    `- Position scale: ${rankMode.positionScale || 1}`,
    `- Turnover scale: ${rankMode.turnoverScale || 1}`,
    ...((rankMode.notes || []).map((item) => `- Note: ${item}`))
  ].join('\n');
}

function renderThemeMap(themeMap = []) {
  if (!themeMap.length) {
    return '_No theme map available._';
  }

  const rows = themeMap.slice(0, 8).map((item) => `| ${item.symbol} | ${(item.themes || []).join(' / ') || '-'} | ${item.freshPositiveHits || 0} | ${item.freshNegativeHits || 0} | ${item.maxHeat || 0} | ${(item.catalystHeadlines || []).join(' / ') || '-'} |`);
  return ['| Symbol | Themes | Fresh+ | Fresh- | Max Heat | Headlines |', '| --- | --- | ---: | ---: | ---: | --- |', ...rows].join('\n');
}

function renderWatchlist(watchlist = []) {
  if (!watchlist.length) {
    return '_No watchlist candidates._';
  }

  const rows = watchlist.slice(0, 5).map(
    (item) => `| ${item.symbol} | ${item.score} | ${item.newsScore || 0} | ${money(item.price)} | ${(item.headlines || []).join(' / ') || '-'} |`
  );

  return ['| Symbol | Score | News | Price | Headlines |', '| --- | ---: | ---: | ---: | --- |', ...rows].join('\n');
}

function renderRankedSignals(signals = []) {
  if (!signals.length) {
    return '_No ranked signals available._';
  }

  const rows = signals.slice(0, 8).map((item) => {
    const breakdown = item.breakdown || {};
    const breakdownSummary = [
      `mom ${breakdown.momentumScore ?? 0}`,
      `liq ${breakdown.liquidityScore ?? 0}`,
      `stab ${breakdown.stabilityScore ?? 0}`,
      `lb ${breakdown.leaderboardScore ?? 0}`,
      `hold ${breakdown.holdingScore ?? 0}`,
      `news ${breakdown.newsScore ?? 0}`,
      `window ${breakdown.rotationWindowScore ?? 0}`,
      `rev ${breakdown.reversalPenalty ?? 0}`,
      `chase ${breakdown.chasePenalty ?? 0}`,
      `sprint ${breakdown.sprintBias ?? 0}`,
      `defend ${breakdown.defendPenalty ?? 0}`
    ].join(' · ');

    return `| ${item.symbol} | ${item.score} | ${breakdownSummary} | ${(item.headlines || []).join(' / ') || '-'} |`;
  });

  return ['| Symbol | Score | Breakdown | Headlines |', '| --- | ---: | --- | --- |', ...rows].join('\n');
}

function renderNewsSummary(newsSummary = {}) {
  const items = newsSummary.items || [];
  const warnings = newsSummary.warnings || [];
  const stats = newsSummary.stats || {};

  if (!items.length && !warnings.length) {
    return '_No news catalysts loaded._';
  }

  const lines = [];
  if (newsSummary.source) {
    lines.push(`- Source file: ${newsSummary.source}`);
  }
  if (stats.total) {
    lines.push(`- Coverage: total=${stats.total}, explicit=${stats.explicit || 0}, inferred=${stats.inferred || 0}, stale=${stats.stale || 0}, unmapped=${stats.unmapped || 0}, mappedSymbols=${stats.mappedSymbols || 0}`);
    lines.push(`- Quality: explicitRatio=${Math.round((stats.explicitRatio || 0) * 100)}%, freshnessRatio=${Math.round((stats.freshnessRatio || 0) * 100)}%, avgFreshness=${Number(stats.avgFreshness || 0).toFixed(2)}, avgConfidence=${Number(stats.avgConfidence || 0).toFixed(2)}`);
    if (typeof stats.newestHoursOld === 'number' || typeof stats.oldestHoursOld === 'number') {
      lines.push(`- Age window: newest=${typeof stats.newestHoursOld === 'number' ? `${stats.newestHoursOld.toFixed(1)}h` : 'n/a'}, oldest=${typeof stats.oldestHoursOld === 'number' ? `${stats.oldestHoursOld.toFixed(1)}h` : 'n/a'}`);
    }
  }
  for (const warning of warnings) {
    lines.push(`- Warning: ${warning}`);
  }
  for (const item of items.slice(0, 5)) {
    const flags = [
      item.mappingQuality ? `mapping=${item.mappingQuality}` : '',
      typeof item.hoursOld === 'number' ? `age=${item.hoursOld.toFixed(1)}h` : '',
      typeof item.freshness === 'number' ? `fresh=${item.freshness.toFixed(2)}` : '',
      typeof item.confidence === 'number' ? `conf=${item.confidence.toFixed(2)}` : '',
      item.isStale ? 'STALE' : ''
    ].filter(Boolean).join(', ');
    lines.push(
      `- [heat ${item.heat}] ${item.headline} (${item.sentiment}) -> ${(item.impactedSymbols || []).join(', ') || 'unmapped'}${flags ? ` [${flags}]` : ''}`
    );
  }

  return lines.join('\n');
}

function renderOrders(title, orders = []) {
  if (!orders.length) {
    return `_No ${title.toLowerCase()} orders._`;
  }

  const rows = orders.map(
    (order) =>
      `| ${order.symbol} | ${order.side} | ${order.quantity} | ${money(order.limitPrice)} | ${order.score ?? '-'} | ${order.positionTier || '-'} | ${order.exitSignal || '-'} | ${order.blockedReason || order.status || 'OK'} | ${((order.newsDrivers || []).map((item) => item.headline).slice(0, 1).join(' / ')) || '-'} |`
  );

  return [
    `| Symbol | Side | Qty | Limit | Score | Tier | Exit | Status | Catalyst |`,
    '| --- | --- | ---: | ---: | ---: | --- | --- | --- | --- |',
    ...rows
  ].join('\n');
}

function renderPositionReview(rows = []) {
  if (!rows.length) {
    return '_No current holdings review available._';
  }

  const body = rows.map(
    (item) => `| ${item.symbol} | ${item.shares} | ${pct((item.pnlPct || 0) * 100)} | ${item.score} | ${item.newsScore} | ${item.exitSignal} | ${item.urgency?.toFixed?.(2) || item.urgency || 0} | ${(item.reasons || []).slice(0, 2).join(' / ')} |`
  );

  return [
    '| Symbol | Shares | PnL | Score | News | Exit | Urgency | Notes |',
    '| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |',
    ...body
  ].join('\n');
}

function renderGuardDiagnostics(guard = {}, plan = {}) {
  const lines = [
    `- Starting cash: ${money(guard.startingCash)}`,
    `- Projected cash: ${money(guard.projectedCash)}`,
    `- Min cash reserve: ${money(guard.minCashReserve)}`,
    `- Starting exposure: ${money(guard.startingExposure)}`,
    `- Projected exposure: ${money(guard.projectedExposure)}`,
    `- Today's turnover used: ${pct((guard.todaysTurnover || 0) * 100)}`
  ];

  if (typeof guard.todaysBuyTurnover === 'number') {
    lines.push(`- Today's buy turnover used: ${pct((guard.todaysBuyTurnover || 0) * 100)}`);
  }

  if (typeof guard.baseMaxDailyTurnoverPct === 'number') {
    lines.push(`- Base daily turnover cap: ${pct((guard.baseMaxDailyTurnoverPct || 0) * 100)}`);
  }
  if (typeof guard.adjustedMaxDailyTurnoverPct === 'number') {
    lines.push(`- Rank-adjusted turnover cap: ${pct((guard.adjustedMaxDailyTurnoverPct || 0) * 100)} (mode=${guard.turnoverMode || 'ladder-climb'}, scale=${Number(guard.turnoverScaleApplied || 1).toFixed(2)})`);
  }
  if (typeof guard.projectedTurnover === 'number') {
    lines.push(`- Projected gross turnover after plan: ${pct((guard.projectedTurnover || 0) * 100)}`);
  }
  if (typeof guard.projectedBuyTurnover === 'number') {
    lines.push(`- Projected buy turnover after plan: ${pct((guard.projectedBuyTurnover || 0) * 100)}`);
  }

  if (typeof plan.expectedSellProceeds === 'number') {
    lines.push(`- Expected sell recycle: ${money(plan.expectedSellProceeds)}`);
  }
  if (typeof plan.reservedSellProceeds === 'number') {
    lines.push(`- Reserved sell recycle: ${money(plan.reservedSellProceeds)}`);
  }
  if (Array.isArray(plan.sellOrders) || Array.isArray(plan.buyOrders)) {
    lines.push(`- Planner split: sell=${plan.sellOrders?.length || 0}, buy=${plan.buyOrders?.length || 0}, ignored=${plan.ignored?.length || 0}`);
  }

  for (const reason of (guard.reasons || []).slice(0, 6)) {
    lines.push(`- Block detail: ${reason}`);
  }

  for (const ignored of (plan.ignored || []).slice(0, 4)) {
    lines.push(`- Planner ignored: ${ignored.symbol || ignored.type || 'n/a'} -> ${ignored.ignoredReason || 'not actionable'}`);
  }

  return lines.join('\n');
}

function renderSafety(safety = {}, config = {}) {
  const checklist = safety.checklist || [];
  const blocked = checklist.filter((item) => item.status === 'blocked');
  const warn = checklist.filter((item) => item.status === 'warn');
  const passed = checklist.filter((item) => item.status === 'pass');
  const lines = [
    `- Recommendation: ${safety.recommendation || 'n/a'}`,
    `- Live-ready: ${safety.liveReady ? 'yes' : 'no'}`,
    `- Safe defaults enforced: ALLOW_EXECUTION=false and DRY_RUN=true should remain until all blocked gates are cleared.`,
    `- Gate summary: blocked=${blocked.length}, warn=${warn.length}, pass=${passed.length}`
  ];

  if (config.preopenNewsMaxAgeHours || config.minMappedSymbolsForPreopen || config.minExplicitMappingRatioForPreopen || config.minFreshnessRatioForPreopen) {
    lines.push(`- Pre-open release gate: oldest catalyst <= ${config.preopenNewsMaxAgeHours ?? 'n/a'}h, mapped symbols >= ${config.minMappedSymbolsForPreopen ?? 'n/a'}, explicit mapping >= ${Math.round(Number(config.minExplicitMappingRatioForPreopen ?? 0) * 100)}%, freshness >= ${Math.round(Number(config.minFreshnessRatioForPreopen ?? 0) * 100)}%, news items >= ${config.minNewsItemsForPreopen ?? 'n/a'}, positive catalysts >= ${config.minPositiveCatalystsForPreopen ?? 'n/a'}, negative ratio <= ${Math.round(Number(config.maxNegativeCatalystRatioForPreopen ?? 0) * 100)}%.`);
  }

  if (safety.nextGate) {
    lines.push(`- Next gate before live: ${safety.nextGate}`);
  }
  if (safety.riskLevel) {
    lines.push(`- Current operational risk: ${safety.riskLevel}`);
  }

  if (blocked.length) {
    lines.push(`- Primary blockers: ${blocked.map((item) => `${item.item} (${item.detail})`).join(' | ')}`);
  }
  if (warn.length) {
    lines.push(`- Secondary warnings: ${warn.map((item) => `${item.item} (${item.detail})`).join(' | ')}`);
  }

  for (const reason of safety.reasons || []) {
    lines.push(`- Hold live execution: ${reason}`);
  }
  for (const warning of safety.warnings || []) {
    lines.push(`- Warning: ${warning}`);
  }
  for (const item of checklist) {
    lines.push(`- [${item.status}] ${item.item}: ${item.detail}`);
  }

  return lines.join('\n');
}

export async function generateDailyReport({
  day,
  records,
  latestByType,
  strategySummary,
  reportsDir,
  config
}) {
  const latestRunRecord = latestByType.get('run')?.data || latestByType.get('run-cycle')?.data || strategySummary?.run;
  const latestStocks =
    latestByType.get('stocks')?.data?.stocks ||
    latestByType.get('snapshots')?.data?.snapshots?.stocks ||
    latestRunRecord?.stockSnapshot ||
    [];
  const latestPortfolio =
    latestByType.get('portfolio')?.data?.portfolio ||
    latestByType.get('snapshots')?.data?.snapshots?.portfolio ||
    latestRunRecord?.portfolioSnapshot;
  const latestTrades =
    latestByType.get('trades')?.data?.trades ||
    latestByType.get('snapshots')?.data?.snapshots?.trades ||
    latestRunRecord?.tradeSnapshot ||
    [];
  const latestLeaderboard =
    latestByType.get('leaderboard')?.data?.leaderboard ||
    latestByType.get('snapshots')?.data?.snapshots?.leaderboard ||
    latestRunRecord?.leaderboardSnapshot ||
    [];

  const strategyItems = strategySummary?.recommendedActions || [];
  const strategyBlock = strategyItems.length
    ? strategyItems
        .map((action) => `- ${action.type} ${action.symbol || ''} ${action.quantity || ''}`.trim() + `${action.positionTier ? ` [${action.positionTier}]` : ''}: ${action.reason}`)
        .join('\n')
    : '- No strategy actions proposed.';

  const content = [
    `# InStreet Arena Daily Summary - ${day}`,
    '',
    '## Runtime Context',
    `- Mode: ${config.mode}`,
    `- Team: ${config.teamId}`,
    `- Sample fallback enabled: ${config.enableSampleFallback}`,
    `- News file: ${config.newsFile}`,
    `- Safe execution defaults: ALLOW_EXECUTION=${config.allowExecution}, DRY_RUN=${config.dryRun}`,
    '',
    '## Snapshot Coverage',
    summarizeCoverage(records),
    '',
    '## Portfolio',
    latestPortfolio
      ? `- Total Value: ${money(latestPortfolio.totalValue)}\n- Cash: ${money(latestPortfolio.cash)}\n- PnL: ${pct(latestPortfolio.pnlPct)}\n- Positions: ${latestPortfolio.positions?.length || 0}`
      : '_No portfolio snapshot found._',
    '',
    '## Market Movers',
    renderTopStocks(latestStocks),
    '',
    '## Recent Trades',
    renderTrades(latestTrades),
    '',
    '## Leaderboard',
    renderLeaderboard(latestLeaderboard),
    '',
    '## News Catalysts',
    renderNewsSummary(strategySummary?.newsSummary),
    '',
    '## Rank Mode',
    renderRankMode(strategySummary?.rankMode),
    '',
    '## Ranked Watchlist',
    renderWatchlist(strategySummary?.watchlist),
    '',
    '## Ranked Signals Breakdown',
    renderRankedSignals(strategySummary?.rankedSignals),
    '',
    '## Theme Map',
    renderThemeMap(strategySummary?.themeMap),
    '',
    '## Strategy Notes',
    `- Engine: ${strategySummary?.strategy || 'n/a'}`,
    `- Mode: ${strategySummary?.mode || 'n/a'}`,
    `- Auto execution allowed: ${strategySummary?.allowExecution || false}`,
    strategyBlock,
    '',
    '## Position Review',
    renderPositionReview(strategySummary?.positionReview),
    '',
    '## Safety Verdict',
    renderSafety(strategySummary?.safety || latestRunRecord?.safety, config),
    '',
    '## Planned Orders',
    renderOrders('planned', strategySummary?.executableOrders || latestRunRecord?.plan?.orders || []),
    '',
    '## Risk Blocked Orders',
    renderOrders('blocked', strategySummary?.blockedOrders || latestRunRecord?.guard?.blockedOrders || []),
    '',
    '## Risk Guard Diagnostics',
    renderGuardDiagnostics(latestRunRecord?.guard || {}, latestRunRecord?.plan || {}),
    '',
    '## Run Cycle',
    renderRunSummary(latestRunRecord),
    ''
  ].join('\n');

  const outputDir = path.resolve(reportsDir, 'daily');
  await ensureDir(outputDir);
  const outputPath = path.resolve(outputDir, `${day}.md`);
  await writeJson(path.resolve(outputDir, `${day}.meta.json`), {
    day,
    generatedAt: new Date().toISOString(),
    records: records.length,
    strategy: strategySummary?.strategy || null,
    newsItems: strategySummary?.newsSummary?.items?.length || 0,
    dryRun: config.dryRun,
    allowExecution: config.allowExecution
  });

  await ensureDir(outputDir);
  await import('node:fs/promises').then((fs) => fs.writeFile(outputPath, `${content}\n`, 'utf8'));

  return { outputPath, content };
}

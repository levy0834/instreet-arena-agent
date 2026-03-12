function toList(value) {
  return Array.isArray(value) ? value : [];
}

function isFiniteNumber(value) {
  return Number.isFinite(Number(value));
}

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function summarizeOrders(orders = []) {
  return orders.reduce(
    (acc, order) => {
      const side = String(order.side || '').toUpperCase();
      const notional = Number(order.limitPrice || 0) * Number(order.quantity || 0);
      acc.total += 1;
      acc.notional += notional;
      if (side === 'BUY') {
        acc.buyCount += 1;
        acc.buyNotional += notional;
      }
      if (side === 'SELL') {
        acc.sellCount += 1;
        acc.sellNotional += notional;
      }
      return acc;
    },
    { total: 0, buyCount: 0, sellCount: 0, notional: 0, buyNotional: 0, sellNotional: 0 }
  );
}

function maxConsecutive(values = []) {
  let best = 0;
  let streak = 0;
  for (const value of values) {
    if (value) {
      streak += 1;
      best = Math.max(best, streak);
    } else {
      streak = 0;
    }
  }
  return best;
}

export class SafetyEvaluator {
  evaluate({ config, news, strategySummary, guard, plan, executionResults, portfolio }) {
    const reasons = [];
    const warnings = [];
    const checklist = [];
    const thresholds = {
      preopenNewsMaxAgeHours: asNumber(config.preopenNewsMaxAgeHours, 12),
      minMappedSymbolsForPreopen: asNumber(config.minMappedSymbolsForPreopen, 6),
      minExplicitMappingRatioForPreopen: asNumber(config.minExplicitMappingRatioForPreopen, 0.7),
      minFreshnessRatioForPreopen: asNumber(config.minFreshnessRatioForPreopen, 0.6),
      minNewsItemsForPreopen: asNumber(config.minNewsItemsForPreopen, 4),
      minPositiveCatalystsForPreopen: asNumber(config.minPositiveCatalystsForPreopen, 2),
      maxNegativeCatalystRatioForPreopen: asNumber(config.maxNegativeCatalystRatioForPreopen, 0.45)
    };

    if (!config.allowExecution) {
      reasons.push('ALLOW_EXECUTION=false keeps order submission disabled.');
      checklist.push({ item: 'Execution gate', status: 'blocked', detail: 'Manual enable required before any live order.' });
    } else {
      checklist.push({ item: 'Execution gate', status: 'pass', detail: 'ALLOW_EXECUTION enabled.' });
    }

    if (config.dryRun) {
      reasons.push('DRY_RUN=true keeps the cycle in rehearsal mode.');
      checklist.push({ item: 'Dry-run mode', status: 'blocked', detail: 'Strategy can plan, but will not place orders.' });
    } else {
      checklist.push({ item: 'Dry-run mode', status: 'pass', detail: 'Dry-run disabled.' });
    }

    if (!news?.available || toList(news?.items).length === 0) {
      reasons.push('News catalyst file is missing or empty, so news-driven mapping is underpowered.');
      checklist.push({ item: 'News catalysts', status: 'blocked', detail: 'No reliable catalyst set loaded.' });
    } else {
      checklist.push({ item: 'News catalysts', status: 'pass', detail: `${toList(news.items).length} catalyst items loaded.` });
    }

    const newsStats = news?.stats || {};
    const newsItems = toList(news?.items);
    const positiveCatalystCount = newsItems.filter((item) => String(item.sentiment || '').toLowerCase() === 'positive').length;
    const negativeCatalystCount = newsItems.filter((item) => String(item.sentiment || '').toLowerCase() === 'negative').length;
    const negativeCatalystRatio = newsItems.length ? negativeCatalystCount / newsItems.length : 0;

    if (newsStats.total && newsStats.total < thresholds.minNewsItemsForPreopen) {
      reasons.push(`Only ${newsStats.total} catalyst item(s) loaded; pre-open rehearsal requires at least ${thresholds.minNewsItemsForPreopen}.`);
      checklist.push({ item: 'Catalyst breadth', status: 'blocked', detail: `${newsStats.total} catalyst items < required ${thresholds.minNewsItemsForPreopen}.` });
    } else if (newsStats.total) {
      checklist.push({ item: 'Catalyst breadth', status: 'pass', detail: `${newsStats.total} catalyst items loaded.` });
    }

    if (newsItems.length && positiveCatalystCount < thresholds.minPositiveCatalystsForPreopen) {
      reasons.push(`Only ${positiveCatalystCount} positive catalyst(s) detected; rotation engine needs at least ${thresholds.minPositiveCatalystsForPreopen} upside ideas before open.`);
      checklist.push({ item: 'Upside catalyst depth', status: 'blocked', detail: `${positiveCatalystCount} positive catalyst(s) < required ${thresholds.minPositiveCatalystsForPreopen}.` });
    } else if (newsItems.length) {
      checklist.push({ item: 'Upside catalyst depth', status: 'pass', detail: `${positiveCatalystCount} positive catalyst(s) available.` });
    }

    if (newsItems.length && negativeCatalystRatio > thresholds.maxNegativeCatalystRatioForPreopen) {
      reasons.push(`Negative catalyst ratio is ${(negativeCatalystRatio * 100).toFixed(0)}%, above the allowed pre-open ceiling of ${(thresholds.maxNegativeCatalystRatioForPreopen * 100).toFixed(0)}%.`);
      checklist.push({ item: 'Catalyst balance', status: 'blocked', detail: `${negativeCatalystCount}/${newsItems.length} catalysts are negative.` });
    } else if (newsItems.length) {
      checklist.push({ item: 'Catalyst balance', status: 'pass', detail: `${positiveCatalystCount} positive vs ${negativeCatalystCount} negative catalysts.` });
    }

    if (isFiniteNumber(newsStats.inferred) && newsStats.inferred > 0) {
      warnings.push(`${newsStats.inferred} catalyst item(s) still depend on inferred symbol mapping.`);
    }
    if (isFiniteNumber(newsStats.unmapped) && newsStats.unmapped > 0) {
      reasons.push('Some catalysts still cannot be mapped to tradable symbols.');
    }
    if (isFiniteNumber(newsStats.mappedSymbols) && newsStats.mappedSymbols < 4) {
      reasons.push(`Catalyst coverage is still too narrow (${newsStats.mappedSymbols} mapped symbols) for confident pre-open rotation.`);
      checklist.push({ item: 'Catalyst coverage', status: 'blocked', detail: `${newsStats.mappedSymbols} mapped symbols only.` });
    } else if (isFiniteNumber(newsStats.mappedSymbols) && newsStats.mappedSymbols < thresholds.minMappedSymbolsForPreopen) {
      warnings.push(`Catalyst coverage is still thin (${newsStats.mappedSymbols} mapped symbols).`);
      checklist.push({ item: 'Catalyst coverage', status: 'warn', detail: `${newsStats.mappedSymbols} mapped symbols available.` });
    } else if (isFiniteNumber(newsStats.mappedSymbols) && newsStats.mappedSymbols >= thresholds.minMappedSymbolsForPreopen) {
      checklist.push({ item: 'Catalyst coverage', status: 'pass', detail: `${newsStats.mappedSymbols} mapped symbols available.` });
    }

    if (isFiniteNumber(newsStats.explicitRatio) && newsStats.total && newsStats.explicitRatio < thresholds.minExplicitMappingRatioForPreopen) {
      reasons.push(`Explicit catalyst mapping ratio is only ${Math.round(newsStats.explicitRatio * 100)}%.`);
      checklist.push({ item: 'Catalyst mapping quality', status: 'blocked', detail: `Explicit ratio ${Math.round(newsStats.explicitRatio * 100)}%.` });
    } else if (isFiniteNumber(newsStats.explicitRatio) && newsStats.total) {
      checklist.push({ item: 'Catalyst mapping quality', status: 'pass', detail: `Explicit ratio ${Math.round(newsStats.explicitRatio * 100)}%.` });
    }

    const oldestHours = isFiniteNumber(newsStats.oldestHoursOld) ? Number(newsStats.oldestHoursOld) : null;
    if (oldestHours !== null && oldestHours > thresholds.preopenNewsMaxAgeHours) {
      reasons.push(`Oldest catalyst is ${oldestHours.toFixed(1)}h old, beyond the pre-open freshness window of ${thresholds.preopenNewsMaxAgeHours}h.`);
      checklist.push({ item: 'Catalyst recency window', status: 'blocked', detail: `Oldest catalyst ${oldestHours.toFixed(1)}h > ${thresholds.preopenNewsMaxAgeHours}h.` });
    } else if (oldestHours !== null) {
      checklist.push({ item: 'Catalyst recency window', status: 'pass', detail: `Oldest catalyst ${oldestHours.toFixed(1)}h within ${thresholds.preopenNewsMaxAgeHours}h.` });
    }

    if (isFiniteNumber(newsStats.freshnessRatio) && newsStats.total && newsStats.freshnessRatio < thresholds.minFreshnessRatioForPreopen) {
      reasons.push('Too much of the catalyst set is stale for pre-open live execution.');
      checklist.push({ item: 'Catalyst freshness', status: 'blocked', detail: `${newsStats.stale}/${newsStats.total} items are stale.` });
    } else if (isFiniteNumber(newsStats.stale) && newsStats.stale > 0) {
      warnings.push(`${newsStats.stale} catalyst item(s) are stale and down-weighted.`);
      checklist.push({ item: 'Catalyst freshness', status: 'warn', detail: `${newsStats.stale} stale items are still present.` });
    } else if (newsStats.total) {
      checklist.push({ item: 'Catalyst freshness', status: 'pass', detail: 'Catalyst set is fresh enough for rehearsal.' });
    }

    if (isFiniteNumber(newsStats.avgConfidence) && newsStats.total && newsStats.avgConfidence < 0.8) {
      warnings.push(`Average catalyst confidence is only ${newsStats.avgConfidence.toFixed(2)}.`);
      checklist.push({ item: 'Catalyst confidence', status: 'warn', detail: `Average confidence ${newsStats.avgConfidence.toFixed(2)}.` });
    } else if (isFiniteNumber(newsStats.avgConfidence) && newsStats.total) {
      checklist.push({ item: 'Catalyst confidence', status: 'pass', detail: `Average confidence ${newsStats.avgConfidence.toFixed(2)}.` });
    }

    if (toList(news?.warnings).length) {
      warnings.push(...news.warnings);
      checklist.push({ item: 'News warnings', status: 'warn', detail: news.warnings.join(' | ') });
    }

    const actionableCandidates = toList(strategySummary?.recommendedActions).filter((item) => ['BUY_CANDIDATE', 'SELL_CANDIDATE'].includes(item.type));
    if (!actionableCandidates.length) {
      warnings.push('Strategy produced no actionable rotation signals.');
      checklist.push({ item: 'Actionability', status: 'warn', detail: 'No BUY/SELL candidates generated.' });
    } else {
      checklist.push({ item: 'Actionability', status: 'pass', detail: `${actionableCandidates.length} trade candidates generated.` });
    }

    const blockedOrders = toList(guard?.blockedOrders);
    const plannedOrders = toList(plan?.orders);
    const orderSummary = summarizeOrders(plannedOrders);
    const executableSummary = summarizeOrders(guard?.executableOrders);
    const blockedRatio = plannedOrders.length ? blockedOrders.length / plannedOrders.length : 0;
    const executableOrders = toList(guard?.executableOrders);

    if (!toList(plan?.orders).length) {
      warnings.push('Execution planner produced no lot-sized orders.');
      checklist.push({ item: 'Lot-sized plan', status: 'warn', detail: 'Planner has nothing executable yet.' });
    } else {
      checklist.push({
        item: 'Lot-sized plan',
        status: 'pass',
        detail: `${plan.orders.length} orders passed lot sizing (${orderSummary.sellCount} sell / ${orderSummary.buyCount} buy, est notional ${orderSummary.notional.toFixed(2)}).`
      });
    }

    if (blockedOrders.length) {
      warnings.push(`Risk guard blocked ${blockedOrders.length} orders.`);
      checklist.push({ item: 'Risk guard', status: blockedRatio >= 0.5 ? 'blocked' : 'warn', detail: `${blockedOrders.length} orders blocked by risk rules.` });
      if (blockedRatio >= 0.5) {
        reasons.push('A large share of planned orders are still blocked by risk constraints.');
      }
    } else {
      checklist.push({ item: 'Risk guard', status: 'pass', detail: 'No orders blocked by current risk rules.' });
    }

    const reservedSellProceeds = asNumber(plan?.reservedSellProceeds, 0);
    const availableCash = asNumber(portfolio?.cash, 0);
    const expectedSellProceeds = asNumber(plan?.expectedSellProceeds, 0);
    const cashFinancedBuys = Math.min(executableSummary.buyNotional, availableCash);
    const sellFinancedBuys = Math.max(0, executableSummary.buyNotional - cashFinancedBuys);
    const overReservedSellProceeds = reservedSellProceeds > availableCash + orderSummary.sellNotional + 1;
    const aggressiveFundingNeed = Math.max(0, sellFinancedBuys - orderSummary.sellNotional);

    if (overReservedSellProceeds) {
      reasons.push('Planner is over-allocating expected sell proceeds across multiple buy ideas.');
      checklist.push({ item: 'Rotation funding realism', status: 'blocked', detail: `Reserved capital ${reservedSellProceeds.toFixed(2)} exceeds cash+planned sells ${(availableCash + orderSummary.sellNotional).toFixed(2)}.` });
    } else if (orderSummary.sellNotional > 0 && aggressiveFundingNeed > orderSummary.sellNotional * 0.05) {
      reasons.push('Planned buy notional still leans too hard on optimistic sell recycling; pre-open liquidity is not conservative enough.');
      checklist.push({ item: 'Rotation funding realism', status: 'blocked', detail: `Need ${aggressiveFundingNeed.toFixed(2)} sell funding vs planned sells ${orderSummary.sellNotional.toFixed(2)}.` });
    } else if (orderSummary.sellNotional > 0 || orderSummary.buyNotional > 0) {
      checklist.push({ item: 'Rotation funding realism', status: 'pass', detail: `Cash-funded buys ${cashFinancedBuys.toFixed(2)}, sell-funded buys ${sellFinancedBuys.toFixed(2)}, planned sells ${orderSummary.sellNotional.toFixed(2)}, expected sells ${expectedSellProceeds.toFixed(2)}, reserved capital ${reservedSellProceeds.toFixed(2)}.` });
    }

    const dryRunResults = toList(executionResults).filter((item) => item.status === 'DRY_RUN');
    if (dryRunResults.length) {
      checklist.push({ item: 'Execution results', status: 'blocked', detail: 'Results are simulated only.' });
    }

    const holdings = toList(portfolio?.holdings || portfolio?.positions);
    if (!holdings.length) {
      reasons.push('Portfolio is still in cold-start / no-position state, so sell and rotation exits have not been validated on real holdings.');
      warnings.push('Portfolio is still in cold-start / no-position state; sell logic has not been battle-tested live yet.');
      checklist.push({ item: 'Portfolio realism', status: 'blocked', detail: 'No live holdings yet, so exit logic lacks real-position rehearsal.' });
    } else {
      checklist.push({ item: 'Portfolio realism', status: 'pass', detail: `${holdings.length} holdings available for live-like review.` });

      const holdingValue = holdings.reduce(
        (sum, item) => sum + Number(item.market_value ?? item.marketValue ?? Number(item.current_price ?? item.marketPrice ?? item.price ?? 0) * Number(item.shares ?? item.quantity ?? 0)),
        0
      );
      const totalValue = Number(portfolio?.total_value ?? portfolio?.totalValue ?? 0);
      const investedRatio = totalValue ? holdingValue / totalValue : 0;
      if (investedRatio < 0.2) {
        warnings.push(`Portfolio rehearsal is still light: only ${Math.round(investedRatio * 100)}% of equity is in active holdings.`);
        checklist.push({ item: 'Portfolio deployment depth', status: 'warn', detail: `Only ${Math.round(investedRatio * 100)}% of total equity is invested.` });
      } else {
        checklist.push({ item: 'Portfolio deployment depth', status: 'pass', detail: `${Math.round(investedRatio * 100)}% of equity is invested across current holdings.` });
      }

      const sellCandidates = actionableCandidates.filter((item) => item.type === 'SELL_CANDIDATE');
      const executableSells = toList(guard?.executableOrders).filter((item) => String(item.side || '').toUpperCase() === 'SELL');
      if (sellCandidates.length && !executableSells.length) {
        reasons.push('Strategy wants to rotate out current holdings, but no sell order survived lot sizing / risk checks.');
        checklist.push({ item: 'Exit path realism', status: 'blocked', detail: `${sellCandidates.length} sell candidate(s) failed to reach executable sell orders.` });
      } else if (sellCandidates.length) {
        checklist.push({ item: 'Exit path realism', status: 'pass', detail: `${executableSells.length}/${sellCandidates.length} sell candidate(s) remained executable after planning and risk checks.` });
      }
    }

    const portfolioHoldings = holdings;
    const hasMeaningfulHoldings = portfolioHoldings.length > 0;
    const executableBuyCount = executableOrders.filter((item) => String(item.side || '').toUpperCase() === 'BUY').length;
    const executableSellCount = executableOrders.filter((item) => String(item.side || '').toUpperCase() === 'SELL').length;
    const buyOnlyColdStart = !hasMeaningfulHoldings && executableBuyCount > 0 && executableSellCount === 0;

    if (executableOrders.length) {
      const executableSymbols = executableOrders.map((item) => item.symbol).filter(Boolean);
      const uniqueExecutableSymbols = new Set(executableSymbols);
      const repeatedDirectionalSymbols = maxConsecutive(executableSymbols.map((symbol, index) => symbol === executableSymbols[index - 1]));
      if (uniqueExecutableSymbols.size < Math.min(executableOrders.length, 2) && executableOrders.length >= 2) {
        warnings.push('Executable plan still concentrates on too few symbols for a robust pre-open rehearsal.');
        checklist.push({ item: 'Execution diversification', status: 'warn', detail: `${executableOrders.length} executable orders but only ${uniqueExecutableSymbols.size} unique symbol(s).` });
      } else {
        checklist.push({ item: 'Execution diversification', status: 'pass', detail: `${uniqueExecutableSymbols.size} executable symbols across ${executableOrders.length} order(s).` });
      }

      if (repeatedDirectionalSymbols >= 3) {
        warnings.push('Order flow still bunches multiple consecutive tickets into the same symbol.');
      }
    }

    if (buyOnlyColdStart) {
      reasons.push('Pre-open plan is still a cold-start buy-only rehearsal with no validated exit path, so it should not be treated as live-ready.');
      checklist.push({
        item: 'Cold-start buy-only gate',
        status: 'blocked',
        detail: `Portfolio has no holdings, yet ${executableBuyCount} executable buy order(s) remain without any executable sell rehearsal.`
      });
    }

    const hasReadinessBlocker = checklist.some((item) => item.status === 'blocked' && !['Execution gate', 'Dry-run mode', 'Execution results'].includes(item.item));
    const rankMode = strategySummary?.rankMode || {};
    if (rankMode.estimated) {
      reasons.push('Rank mode is currently estimated because self account was not matched in leaderboard; configure SELF_AGENT_USERNAMES/SELF_AGENT_ID before live rollout.');
      checklist.push({ item: 'Self rank identity', status: 'blocked', detail: 'Rank posture is estimated, not directly matched to your own account.' });
    } else {
      checklist.push({ item: 'Self rank identity', status: 'pass', detail: 'Self account is matched in leaderboard for rank posture decisions.' });
    }

    const nextGate = reasons.length || hasReadinessBlocker
      ? 'Keep dry-run, clear readiness blockers (especially real holdings / exit-path rehearsal), then require one more realistic pre-open rehearsal before enabling live trading.'
      : 'Manual review required before considering ALLOW_EXECUTION=true and DRY_RUN=false.';
    const riskLevel = reasons.length >= 2 || hasReadinessBlocker ? 'high' : reasons.length === 1 || warnings.length ? 'medium' : 'low';
    const liveReady = reasons.length === 0 && !hasReadinessBlocker && !warnings.some((item) => /missing|empty|underpowered|cold-start|simulated/i.test(item));

    return {
      liveReady,
      recommendation: liveReady ? 'can-consider-live' : 'keep-dry-run',
      reasons,
      warnings,
      checklist,
      nextGate,
      riskLevel
    };
  }
}

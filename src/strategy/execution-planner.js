import { sizeBuyOrder } from './risk-guard.js';

function holdingShares(holding = {}) {
  return Number(holding.shares ?? holding.quantity ?? 0);
}

function holdingPrice(holding = {}) {
  return Number(holding.current_price ?? holding.marketPrice ?? holding.price ?? 0);
}

function roundLot(quantity) {
  return Math.floor(Number(quantity || 0) / 100) * 100;
}

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function compareBuyPriority(left, right) {
  if ((right.score || 0) !== (left.score || 0)) return (right.score || 0) - (left.score || 0);
  return (right.conviction || 0) - (left.conviction || 0);
}

function classifyPositionTier(action = {}, rankMode = {}) {
  const score = Number(action.score || 0);
  const conviction = Number(action.conviction || 0);
  const positiveCatalysts = (action.newsDrivers || []).filter((item) => item.sentiment === 'positive' && !item.isStale).length;

  if (score >= 9 || conviction >= 0.36 || positiveCatalysts >= 2) {
    return rankMode.mode === 'defend-rank' ? 'tactical' : 'core';
  }

  if (score >= 7 || conviction >= 0.26 || positiveCatalysts >= 1) {
    return 'tactical';
  }

  return 'probe';
}

function tierPositionScale(tier = 'probe', rankMode = {}) {
  const base = tier === 'core' ? 1 : tier === 'tactical' ? 0.72 : 0.42;
  return base * Number(rankMode.positionScale || 1);
}

export class ExecutionPlanner {
  build(strategySummary, context, profile) {
    const portfolio = context.portfolio || {};
    const holdings = context.holdings || [];
    const buyOrders = [];
    const sellOrders = [];
    const ignored = [];
    const availableCash = asNumber(portfolio.cash, 0);
    const rankMode = strategySummary.rankMode || { positionScale: 1, turnoverScale: 1, mode: 'ladder-climb' };
    const currentHoldingCount = holdings.filter((item) => holdingShares(item) > 0).length;
    const maxNewBuys = Math.max(0, asNumber(profile.maxHoldings, 5) - currentHoldingCount);
    let expectedSellProceeds = 0;
    let reservedSellProceeds = 0;

    const actions = Array.isArray(strategySummary.recommendedActions) ? [...strategySummary.recommendedActions] : [];
    const sellActions = actions.filter((item) => item.type === 'SELL_CANDIDATE');
    const buyActions = actions.filter((item) => item.type === 'BUY_CANDIDATE').sort(compareBuyPriority);

    for (const action of [...sellActions, ...buyActions, ...actions.filter((item) => !['SELL_CANDIDATE', 'BUY_CANDIDATE'].includes(item.type))]) {
      if (action.type === 'SELL_CANDIDATE') {
        const holding = holdings.find((item) => item.symbol === action.symbol);
        const quantity = roundLot(Math.max(0, Math.floor(holdingShares(holding) * (action.reducePct || 1))));
        const limitPrice = Number(action.limitPrice || holdingPrice(holding));
        const existingHolding = holdings.find((item) => item.symbol === action.symbol);
        const isNewSymbol = !existingHolding || holdingShares(existingHolding) <= 0;
        const plannedDistinctBuys = new Set(buyOrders.map((item) => item.symbol)).size;

        if (isNewSymbol && plannedDistinctBuys >= maxNewBuys) {
          ignored.push({ ...action, ignoredReason: 'buy-priority-cutoff', rankMode: rankMode.mode });
          continue;
        }

        if (quantity >= 100) {
          const order = {
            symbol: action.symbol,
            side: 'SELL',
            quantity,
            limitPrice,
            reason: action.reason,
            conviction: action.conviction || 0.2,
            score: action.score,
            exitSignal: action.exitSignal || 'trim',
            urgency: action.urgency || 0,
            pnlPct: action.pnlPct,
            newsDrivers: action.newsDrivers || []
          };
          sellOrders.push(order);
          expectedSellProceeds += quantity * Math.max(limitPrice, 0);
        } else {
          ignored.push({ ...action, ignoredReason: 'below-round-lot-after-reduction' });
        }
        continue;
      }

      if (action.type === 'BUY_CANDIDATE') {
        const positionTier = classifyPositionTier(action, rankMode);
        const scaledConviction = Math.max(0.08, (action.conviction || 0.2) * tierPositionScale(positionTier, rankMode));
        const baseQuantity = action.quantity || sizeBuyOrder(action.stock, portfolio, scaledConviction, Math.min(profile.maxPositionPct, profile.maxOrderPct || profile.maxPositionPct));
        const limitPrice = Number(action.limitPrice || action.stock?.price || 0);
        const fundingPool = Math.max(0, availableCash + expectedSellProceeds - reservedSellProceeds);
        const maxAffordableQuantity = roundLot(fundingPool / Math.max(limitPrice || 0, 1));
        const quantity = roundLot(Math.min(baseQuantity, maxAffordableQuantity));
        const orderNotional = quantity * Math.max(limitPrice, 0);

        const existingHolding = holdings.find((item) => item.symbol === action.symbol);
        const isNewSymbol = !existingHolding || holdingShares(existingHolding) <= 0;
        const plannedDistinctBuys = new Set(buyOrders.map((item) => item.symbol)).size;

        if (isNewSymbol && plannedDistinctBuys >= maxNewBuys) {
          ignored.push({ ...action, ignoredReason: 'buy-priority-cutoff', rankMode: rankMode.mode });
          continue;
        }

        if (quantity >= 100) {
          reservedSellProceeds += orderNotional;
          buyOrders.push({
            symbol: action.symbol,
            side: 'BUY',
            quantity,
            limitPrice,
            reason: action.reason,
            conviction: action.conviction || 0.2,
            score: action.score,
            newsDrivers: action.newsDrivers || [],
            positionTier,
            sizingContext: {
              baseQuantity,
              maxAffordableQuantity,
              fundingPool: Number(fundingPool.toFixed(2)),
              expectedSellProceeds: Number(expectedSellProceeds.toFixed(2)),
              reservedSellProceeds: Number(reservedSellProceeds.toFixed(2)),
              rankMode: rankMode.mode,
              positionTier,
              scaledConviction: Number(scaledConviction.toFixed(4))
            }
          });
        } else {
          ignored.push({
            ...action,
            ignoredReason: maxAffordableQuantity < 100 ? 'insufficient-capacity-even-after-expected-sells' : 'below-round-lot',
            sizingContext: {
              baseQuantity,
              maxAffordableQuantity,
              fundingPool: Number(fundingPool.toFixed(2)),
              expectedSellProceeds: Number(expectedSellProceeds.toFixed(2)),
              reservedSellProceeds: Number(reservedSellProceeds.toFixed(2)),
              rankMode: rankMode.mode,
              positionTier,
              scaledConviction: Number(scaledConviction.toFixed(4))
            }
          });
        }
        continue;
      }

      ignored.push(action);
    }

    return {
      strategy: strategySummary.strategy,
      mode: strategySummary.mode,
      orders: [...sellOrders, ...buyOrders],
      sellOrders,
      buyOrders,
      expectedSellProceeds: Number(expectedSellProceeds.toFixed(2)),
      reservedSellProceeds: Number(reservedSellProceeds.toFixed(2)),
      ignored,
      rankMode: strategySummary.rankMode || null
    };
  }
}

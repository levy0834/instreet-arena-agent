import { RiskProfile } from './risk-profile.js';
import { marketDateKey } from '../utils/market-time.js';

function roundLot(quantity) {
  return Math.floor(quantity / 100) * 100;
}

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return parsed;
}

function normalizedTurnoverScale(value) {
  const parsed = asNumber(value, 1);
  if (parsed <= 0) {
    return 1;
  }

  return Math.min(1.5, Math.max(0.5, parsed));
}

function normalizedHolding(holding = {}) {
  return {
    ...holding,
    symbol: holding.symbol,
    shares: asNumber(holding.shares ?? holding.quantity, 0),
    marketValue: asNumber(holding.market_value ?? holding.marketValue, 0)
  };
}

function tradeNotional(trade = {}) {
  // Arena API:
  // - executed trades: { shares, price, total_amount }
  // - pending trades: may include estimated_cost / estimated_proceeds / estimated_price
  // Note: `total_amount` is already the full notional (price * shares). Do NOT multiply again.

  const totalAmount = asNumber(trade.total_amount ?? trade.totalAmount, NaN);
  if (Number.isFinite(totalAmount) && totalAmount > 0) {
    return totalAmount;
  }

  const estimatedCost = asNumber(trade.estimated_cost ?? trade.estimatedCost, NaN);
  if (Number.isFinite(estimatedCost) && estimatedCost > 0) {
    return estimatedCost;
  }

  const estimatedProceeds = asNumber(trade.estimated_proceeds ?? trade.estimatedProceeds, NaN);
  if (Number.isFinite(estimatedProceeds) && estimatedProceeds > 0) {
    return estimatedProceeds;
  }

  const quantity = asNumber(trade.shares ?? trade.quantity, 0);
  const price = asNumber(trade.price ?? trade.estimated_price ?? trade.estimatedPrice, 0);
  return price * quantity;
}

function tradeTimestamp(trade = {}) {
  return String(trade.executed_at || trade.executedAt || trade.submitted_at || trade.submittedAt || '');
}

function tradeSide(trade = {}) {
  return String(trade.action || trade.side || '').toUpperCase();
}

function normalizeSymbol(value) {
  return String(value || '').trim().toLowerCase();
}

function tradeSymbol(trade = {}) {
  return normalizeSymbol(trade.symbol || trade.stockCode || trade.code || trade.ticker);
}

function holdingSymbol(holding = {}) {
  return normalizeSymbol(holding.symbol || holding.stockCode || holding.code);
}

function symbolSectorMap(stocks = []) {
  const map = new Map();
  for (const stock of stocks) {
    const sector = String(stock.sector || stock.industry || (Array.isArray(stock.sectors) ? stock.sectors[0] : '') || '').trim();
    if (stock?.symbol) {
      map.set(normalizeSymbol(stock.symbol), sector || 'UNKNOWN');
    }
  }
  return map;
}

export function createRiskProfile(config) {
  return new RiskProfile({
    maxPositionPct: config.maxPositionPct,
    maxTotalPositionPct: config.maxTotalPositionPct,
    minCashReservePct: config.minCashReservePct,
    maxDailyTurnoverPct: config.maxDailyTurnoverPct,
    maxHoldings: config.maxHoldings,
    maxSectorExposurePct: config.maxSectorExposurePct,
    maxOrderPct: config.maxOrderPct,
    cooldownMinutes: config.cooldownMinutes,
    allowExecution: config.allowExecution,
    dryRun: config.dryRun
  });
}

export class RiskGuard {
  constructor(profile) {
    this.profile = profile instanceof RiskProfile ? profile : new RiskProfile(profile);
  }

  evaluate(plan, context) {
    const portfolio = context.portfolio || {};
    const holdings = (context.holdings || []).map(normalizedHolding);
    const totalValue = Number(portfolio.total_value || portfolio.totalValue || portfolio.cash || 0);
    const cash = Number(portfolio.cash || 0);
    const minCashReserve = totalValue * this.profile.minCashReservePct;
    const maxGrossExposure = totalValue * this.profile.maxTotalPositionPct;
    const currentExposure = Number(portfolio.holdings_value || portfolio.holdingsValue || sumHoldingsValue(holdings) || 0);
    const todaysTurnover = this.computeTodaysTurnover(context.trades || [], totalValue);
    const todaysBuyTurnover = this.computeTodaysTurnover(context.trades || [], totalValue, ['BUY']);
    const turnoverScaleApplied = normalizedTurnoverScale(plan?.rankMode?.turnoverScale);
    const adjustedMaxDailyTurnoverPct = Math.min(1, Math.max(0, this.profile.maxDailyTurnoverPct * turnoverScaleApplied));
    const sectorMap = symbolSectorMap(context.stocks || []);

    const executableOrders = [];
    const blockedOrders = [];
    const reasons = [];
    let projectedExposure = currentExposure;
    let projectedCash = cash;
    let projectedTurnover = todaysTurnover;
    let projectedBuyTurnover = todaysBuyTurnover;

    for (const order of plan.orders || []) {
      const notional = Number(order.limitPrice || 0) * Number(order.quantity || 0);
      const currentHolding = holdings.find((item) => holdingSymbol(item) === normalizeSymbol(order.symbol));
      const currentMarketValue = Number(currentHolding?.marketValue || 0);
      const orderSide = String(order.side || '').toUpperCase();
      const projectedPositionPct = totalValue ? (currentMarketValue + notional) / totalValue : 0;
      const orderTurnoverPct = totalValue ? notional / totalValue : 0;
      const projectedTurnoverIfExecuted = projectedTurnover + orderTurnoverPct;
      const projectedBuyTurnoverIfExecuted = projectedBuyTurnover + orderTurnoverPct;
      const orderPct = totalValue ? notional / totalValue : 0;

      if (orderSide === 'BUY') {
        if (orderPct > this.profile.maxOrderPct) {
          blockedOrders.push({ ...order, blockedReason: 'single-order-size-limit' });
          reasons.push(`${order.symbol} BUY blocked by single-order sizing cap.`);
          continue;
        }

        if (projectedPositionPct > this.profile.maxPositionPct) {
          blockedOrders.push({ ...order, blockedReason: 'position-limit' });
          reasons.push(`${order.symbol} BUY blocked by single-position cap.`);
          continue;
        }

        if (projectedExposure + notional > maxGrossExposure) {
          blockedOrders.push({ ...order, blockedReason: 'gross-exposure-limit' });
          reasons.push(`${order.symbol} BUY blocked by gross exposure cap.`);
          continue;
        }

        if (projectedCash - notional < minCashReserve) {
          blockedOrders.push({ ...order, blockedReason: 'cash-reserve-limit' });
          reasons.push(`${order.symbol} BUY blocked to preserve minimum cash reserve.`);
          continue;
        }

        if (projectedBuyTurnoverIfExecuted > adjustedMaxDailyTurnoverPct) {
          blockedOrders.push({ ...order, blockedReason: 'daily-turnover-limit' });
          reasons.push(`${order.symbol} BUY blocked by daily turnover cap.`);
          continue;
        }

        const occupiedSymbols = new Set(holdings.filter((item) => Number(item.shares || 0) > 0).map((item) => holdingSymbol(item)));
        const normalizedOrderSymbol = normalizeSymbol(order.symbol);
        const executableBuySymbols = new Set(executableOrders.filter((item) => item.side === 'BUY').map((item) => normalizeSymbol(item.symbol)));
        const wouldIncreaseSymbolCount = !occupiedSymbols.has(normalizedOrderSymbol) && !executableBuySymbols.has(normalizedOrderSymbol);
        const projectedHoldingCount = occupiedSymbols.size + executableBuySymbols.size + (wouldIncreaseSymbolCount ? 1 : 0);
        if (projectedHoldingCount > this.profile.maxHoldings) {
          blockedOrders.push({ ...order, blockedReason: 'max-holdings-limit' });
          reasons.push(`${order.symbol} BUY blocked by max holdings limit.`);
          continue;
        }

        const targetSector = sectorMap.get(order.symbol) || 'UNKNOWN';
        if (targetSector !== 'UNKNOWN') {
          const existingSectorExposure = holdings
            .filter((item) => (sectorMap.get(item.symbol) || 'UNKNOWN') === targetSector)
            .reduce((sum, item) => sum + Number(item.marketValue || 0), 0);
          const plannedSectorExposure = executableOrders
            .filter((item) => item.side === 'BUY' && (sectorMap.get(item.symbol) || 'UNKNOWN') === targetSector)
            .reduce((sum, item) => sum + Number(item.limitPrice || 0) * Number(item.quantity || 0), 0);
          const sectorExposurePct = totalValue ? (existingSectorExposure + plannedSectorExposure + notional) / totalValue : 0;
          if (sectorExposurePct > this.profile.maxSectorExposurePct) {
            blockedOrders.push({ ...order, blockedReason: 'sector-exposure-limit' });
            reasons.push(`${order.symbol} BUY blocked by sector exposure cap.`);
            continue;
          }
        }

        if (this.isCoolingDown(context.trades || [], order.symbol)) {
          blockedOrders.push({ ...order, blockedReason: 'cooldown-window' });
          reasons.push(`${order.symbol} BUY blocked by cooldown window after recent trade.`);
          continue;
        }

        executableOrders.push(order);
        projectedExposure += notional;
        projectedCash -= notional;
        projectedTurnover = projectedTurnoverIfExecuted;
        projectedBuyTurnover = projectedBuyTurnoverIfExecuted;
      } else {
        const availableShares = Number(currentHolding?.shares || 0);
        if (availableShares < order.quantity) {
          blockedOrders.push({ ...order, blockedReason: 'insufficient-shares' });
          reasons.push(`${order.symbol} SELL blocked because holdings are insufficient.`);
          continue;
        }

        if (this.isSameDayBuy(context.trades || [], order.symbol)) {
          blockedOrders.push({ ...order, blockedReason: 't-plus-1-lock' });
          reasons.push(`${order.symbol} SELL blocked by T+1 same-day restriction.`);
          continue;
        }

        executableOrders.push(order);
        projectedExposure = Math.max(0, projectedExposure - notional);
        projectedCash += notional;
        projectedTurnover = projectedTurnoverIfExecuted;
      }
    }

    return {
      profile: this.profile,
      executableOrders,
      blockedOrders,
      projectedCash,
      projectedExposure,
      startingExposure: currentExposure,
      startingCash: cash,
      minCashReserve,
      todaysTurnover,
      todaysBuyTurnover,
      projectedTurnover,
      projectedBuyTurnover,
      baseMaxDailyTurnoverPct: this.profile.maxDailyTurnoverPct,
      adjustedMaxDailyTurnoverPct,
      turnoverScaleApplied,
      turnoverMode: plan?.rankMode?.mode || 'ladder-climb',
      reasons,
      dryRun: this.profile.dryRun,
      allowExecution: this.profile.allowExecution
    };
  }

  computeTodaysTurnover(trades, totalValue, sides = ['BUY', 'SELL']) {
    if (!totalValue) return 0;
    const today = marketDateKey();
    const sideSet = new Set((Array.isArray(sides) ? sides : []).map((item) => String(item || '').toUpperCase()));
    const turnover = trades
      .filter((trade) => {
        const timestamp = tradeTimestamp(trade);
        const side = tradeSide(trade);
        const sideAllowed = !sideSet.size || !side || sideSet.has(side);
        return timestamp && marketDateKey(new Date(timestamp)) === today && sideAllowed;
      })
      .reduce((sum, trade) => sum + tradeNotional(trade), 0);

    return turnover / totalValue;
  }

  isCoolingDown(trades, symbol) {
    const now = Date.now();
    const cooldownMs = Number(this.profile.cooldownMinutes || 0) * 60 * 1000;
    if (!cooldownMs) return false;

    return trades.some((trade) => {
      if (tradeSymbol(trade) !== symbol) return false;
      const timestamp = tradeTimestamp(trade);
      if (!timestamp) return false;
      const parsed = new Date(timestamp);
      if (Number.isNaN(parsed.getTime())) return false;
      return now - parsed.getTime() <= cooldownMs;
    });
  }

  isSameDayBuy(trades, symbol) {
    const today = marketDateKey();
    return trades.some((trade) => {
      const timestamp = tradeTimestamp(trade);
      return (
        trade.symbol === symbol &&
        tradeSide(trade) === 'BUY' &&
        timestamp &&
        marketDateKey(new Date(timestamp)) === today
      );
    });
  }
}

export function sizeBuyOrder(stock, portfolio, conviction, maxPositionPct) {
  const totalValue = Number(portfolio.total_value || portfolio.totalValue || portfolio.cash || 0);
  const targetNotional = totalValue * Math.min(maxPositionPct, Math.max(0.1, conviction));
  return roundLot(Math.floor(targetNotional / Math.max(Number(stock.price || 1), 1)));
}

function sumHoldingsValue(holdings) {
  return holdings.reduce((sum, holding) => sum + Number(holding.marketValue || 0), 0);
}

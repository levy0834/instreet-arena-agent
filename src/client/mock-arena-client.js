import { ArenaClient } from './base-arena-client.js';
import {
  sampleLeaderboard,
  samplePortfolio,
  sampleSnapshots,
  sampleStocks,
  sampleTrades
} from '../mock/sample-data.js';
import { toIsoString } from '../utils/time.js';

export class MockArenaClient extends ArenaClient {
  constructor(config) {
    super();
    this.config = config;
    this.joined = false;
    this.cash = 50000;
    this.positions = new Map([
      ['ALP', { quantity: 120, avgPrice: 108.2 }],
      ['CRN', { quantity: 240, avgPrice: 49.75 }],
      ['ECO', { quantity: 180, avgPrice: 66.1 }]
    ]);
    this.tradeHistory = sampleTrades(toIsoString(), config.teamId).trades;
  }

  currentPrices() {
    const stocks = sampleStocks(toIsoString()).stocks;
    return new Map(stocks.map((stock) => [stock.symbol, stock.price]));
  }

  async join(payload = {}) {
    this.joined = true;

    return {
      joined: true,
      teamId: payload.teamId || this.config.teamId,
      asOf: toIsoString(),
      source: 'mock'
    };
  }

  async stocks() {
    return {
      ...sampleStocks(toIsoString()),
      source: 'mock'
    };
  }

  async trade(payload) {
    const { symbol, side, quantity, limitPrice } = payload;
    if (!symbol || !side || !quantity) {
      throw new Error('Trade payload requires symbol, side, and quantity.');
    }

    const prices = this.currentPrices();
    const marketPrice = prices.get(symbol);
    if (!marketPrice) {
      throw new Error(`Unknown symbol '${symbol}' in mock mode.`);
    }

    const executionPrice = Number(limitPrice || marketPrice);
    const qty = Number(quantity);
    const normalizedSide = String(side).toUpperCase();

    if (normalizedSide !== 'BUY' && normalizedSide !== 'SELL') {
      throw new Error("Trade side must be 'BUY' or 'SELL'.");
    }

    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Trade quantity must be a positive number.');
    }

    if (normalizedSide === 'BUY') {
      const cost = executionPrice * qty;
      if (cost > this.cash) {
        throw new Error('Insufficient mock cash for BUY order.');
      }

      this.cash -= cost;
      const current = this.positions.get(symbol) || { quantity: 0, avgPrice: executionPrice };
      const newQty = current.quantity + qty;
      const newAvg = ((current.quantity * current.avgPrice) + cost) / newQty;
      this.positions.set(symbol, { quantity: newQty, avgPrice: Number(newAvg.toFixed(4)) });
    } else {
      const current = this.positions.get(symbol);
      if (!current || current.quantity < qty) {
        throw new Error('Insufficient mock position for SELL order.');
      }

      const proceeds = executionPrice * qty;
      this.cash += proceeds;
      const remaining = current.quantity - qty;
      if (remaining === 0) {
        this.positions.delete(symbol);
      } else {
        this.positions.set(symbol, { quantity: remaining, avgPrice: current.avgPrice });
      }
    }

    const trade = {
      id: `mock-${Date.now()}`,
      teamId: this.config.teamId,
      symbol,
      side: normalizedSide,
      quantity: qty,
      price: executionPrice,
      executedAt: toIsoString()
    };

    this.tradeHistory = [trade, ...this.tradeHistory].slice(0, 100);

    return {
      asOf: toIsoString(),
      trade,
      source: 'mock'
    };
  }

  async portfolio() {
    const prices = this.currentPrices();
    const positions = [];
    let marketValue = 0;

    for (const [symbol, entry] of this.positions.entries()) {
      const marketPrice = prices.get(symbol) || entry.avgPrice;
      const value = entry.quantity * marketPrice;
      marketValue += value;
      positions.push({
        symbol,
        quantity: entry.quantity,
        avgPrice: entry.avgPrice,
        marketPrice
      });
    }

    const totalValue = this.cash + marketValue;
    const baseline = samplePortfolio().portfolio.totalValue;
    const pnlPct = Number((((totalValue - baseline) / baseline) * 100).toFixed(2));

    return {
      asOf: toIsoString(),
      portfolio: {
        cash: Number(this.cash.toFixed(2)),
        totalValue: Number(totalValue.toFixed(2)),
        pnlPct,
        positions
      },
      source: 'mock'
    };
  }

  async leaderboard() {
    const board = sampleLeaderboard(toIsoString(), this.config.teamId).leaderboard;
    const mine = await this.portfolio();
    const updated = board.map((row) => {
      if (row.teamId !== this.config.teamId) {
        return row;
      }

      return {
        ...row,
        value: mine.portfolio.totalValue,
        pnlPct: mine.portfolio.pnlPct
      };
    });

    updated.sort((left, right) => right.value - left.value);
    const ranked = updated.map((row, index) => ({ ...row, rank: index + 1 }));

    return {
      asOf: toIsoString(),
      leaderboard: ranked,
      source: 'mock'
    };
  }

  async trades() {
    return {
      asOf: toIsoString(),
      trades: this.tradeHistory,
      source: 'mock'
    };
  }

  async snapshots() {
    const asOf = toIsoString();
    const stocks = await this.stocks();
    const portfolio = await this.portfolio();
    const leaderboard = await this.leaderboard();
    const trades = await this.trades();

    return {
      ...sampleSnapshots(asOf, this.config.teamId),
      snapshots: {
        stocks: stocks.stocks,
        portfolio: portfolio.portfolio,
        leaderboard: leaderboard.leaderboard,
        trades: trades.trades
      },
      source: 'mock'
    };
  }
}

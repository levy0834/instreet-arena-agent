function percentileRank(sortedValues, value, descending = true) {
  if (!sortedValues.length) {
    return 0;
  }

  const index = sortedValues.findIndex((candidate) => (descending ? value >= candidate : value <= candidate));
  if (index === -1) {
    return 1;
  }

  return index / Math.max(sortedValues.length - 1, 1);
}

function normalizeStock(stock) {
  return {
    ...stock,
    price: Number(stock.price || 0),
    volume: Number(stock.volume || 0),
    changeRate: Number(
      stock.changeRate ?? stock.change_rate ?? stock.changePct ?? stock.change_pct ?? stock.change ?? 0
    )
  };
}

function priceRangePenalty(changeRate) {
  if (changeRate >= 0.095) return -2;
  if (changeRate >= 0.08) return -1;
  return 0;
}

function pullbackBonus(changeRate) {
  if (changeRate <= -0.03) return -1;
  if (changeRate <= 0) return 0;
  if (changeRate <= 0.03) return 2;
  if (changeRate <= 0.07) return 1;
  return 0;
}

export class SignalScorer {
  score(stocks = [], context = {}) {
    const normalized = stocks.map(normalizeStock);
    const changeRates = [...normalized].map((item) => item.changeRate).sort((a, b) => b - a);
    const volumes = [...normalized].map((item) => item.volume).sort((a, b) => b - a);
    const leaderboardBoost = this.buildLeaderboardBoostMap(context.leaderboard, context.marketLeaders);
    const newsImpactMap = context.newsImpactMap || new Map();
    const heldSymbols = new Set((context.holdings || []).map((item) => item.symbol));
    const aggression = Number(context.rankMode?.aggression || 1);

    return normalized.map((stock) => {
      const changeRank = percentileRank(changeRates, stock.changeRate, true);
      const volumeRank = percentileRank(volumes, stock.volume, true);

      let momentumScore = 0;
      if (changeRank <= 0.05) momentumScore = 4;
      else if (changeRank <= 0.1) momentumScore = 3;
      else if (changeRank <= 0.2) momentumScore = 2;
      else if (stock.changeRate > 0) momentumScore = 1;

      let liquidityScore = 0;
      if (volumeRank <= 0.1) liquidityScore = 2;
      else if (volumeRank <= 0.25) liquidityScore = 1;

      const stabilityScore = stock.changeRate >= 0.09 ? -1 : stock.changeRate >= 0.02 ? 2 : stock.changeRate > 0 ? 1 : 0;
      const leaderboardScore = leaderboardBoost.get(stock.symbol) || 0;
      const holdingScore = heldSymbols.has(stock.symbol) ? -1 : 0;
      const newsImpact = newsImpactMap.get(stock.symbol) || { score: 0, drivers: [] };
      const newsScore = this.scoreNewsImpact(newsImpact.score);
      const reversalPenalty = stock.changeRate <= -0.03 ? -1 : 0;
      const chasePenalty = priceRangePenalty(stock.changeRate);
      const rotationWindowScore = pullbackBonus(stock.changeRate);

      const sprintBias = aggression > 1 ? (momentumScore > 0 ? Math.min(2, (aggression - 1) * 6) : 0) : 0;
      const defendPenalty = aggression < 1 && stock.changeRate >= 0.08 ? -1 : 0;

      const totalScore =
        momentumScore +
        liquidityScore +
        stabilityScore +
        leaderboardScore +
        holdingScore +
        newsScore +
        reversalPenalty +
        chasePenalty +
        rotationWindowScore +
        sprintBias +
        defendPenalty;

      return {
        stock,
        scoreBreakdown: {
          momentumScore,
          liquidityScore,
          stabilityScore,
          leaderboardScore,
          holdingScore,
          newsScore,
          reversalPenalty,
          chasePenalty,
          rotationWindowScore,
          sprintBias,
          defendPenalty
        },
        newsDrivers: newsImpact.drivers || [],
        totalScore
      };
    });
  }

  scoreNewsImpact(score = 0) {
    if (score >= 12) return 4;
    if (score >= 8) return 3;
    if (score >= 4) return 2;
    if (score > 0) return 1;
    if (score <= -10) return -4;
    if (score <= -6) return -3;
    if (score <= -3) return -2;
    if (score < 0) return -1;
    return 0;
  }

  buildLeaderboardBoostMap(leaderboard = [], marketLeaders = []) {
    const map = new Map();

    for (const item of leaderboard.slice(0, 10)) {
      const symbol = item.symbol || item.top_symbol;
      if (!symbol) continue;
      map.set(symbol, Math.min(2, (map.get(symbol) || 0) + 1));
    }

    for (const item of marketLeaders.slice(0, 10)) {
      if (!item?.symbol) continue;
      map.set(item.symbol, Math.min(2, (map.get(item.symbol) || 0) + 1));
    }

    return map;
  }
}

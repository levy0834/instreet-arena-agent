function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeDivide(numerator, denominator) {
  return denominator ? numerator / denominator : 0;
}

export function normalizeHoldingMetrics(holding = {}) {
  const shares = asNumber(holding.shares ?? holding.quantity, 0);
  const avgCost = asNumber(holding.avg_cost ?? holding.avgCost ?? holding.avgPrice ?? holding.cost_price, 0);
  const price = asNumber(holding.current_price ?? holding.marketPrice ?? holding.price, 0);
  const marketValue = asNumber(holding.market_value ?? holding.marketValue, shares * price);
  const costBasis = shares * avgCost;
  const pnl = marketValue - costBasis;
  const pnlPct = safeDivide(pnl, costBasis);

  return {
    ...holding,
    symbol: holding.symbol,
    shares,
    avgCost,
    price,
    marketValue,
    costBasis,
    pnl,
    pnlPct
  };
}

export class PositionIntelligence {
  analyze(holdings = [], rankedSignals = []) {
    const rankedMap = new Map(rankedSignals.map((item) => [item.symbol, item]));

    return holdings.map((holding) => {
      const normalized = normalizeHoldingMetrics(holding);
      const ranked = rankedMap.get(normalized.symbol);
      const score = ranked?.score ?? -99;
      const newsScore = ranked?.breakdown?.newsScore ?? 0;
      const momentumScore = ranked?.breakdown?.momentumScore ?? 0;
      const liquidityScore = ranked?.breakdown?.liquidityScore ?? 0;
      const chasePenalty = ranked?.breakdown?.chasePenalty ?? 0;
      const rotationWindowScore = ranked?.breakdown?.rotationWindowScore ?? 0;
      const negativeNewsCount = (ranked?.newsDrivers || []).filter((item) => item.sentiment === 'negative').length;
      const staleNegativeNewsCount = (ranked?.newsDrivers || []).filter((item) => item.sentiment === 'negative' && item.isStale).length;
      const freshPositiveNewsCount = (ranked?.newsDrivers || []).filter((item) => item.sentiment === 'positive' && !item.isStale).length;
      const trailingLoss = normalized.pnlPct <= -0.06;
      const hardLoss = normalized.pnlPct <= -0.1;
      const gapToLeader = asNumber((rankedSignals[0]?.score ?? score) - score, 0);
      const staleWinner = normalized.pnlPct >= 0.08 && score <= 4;
      const weakMomentum = score <= 4 || momentumScore <= 0;
      const liquidityConcern = liquidityScore <= 0 && newsScore < 0;
      const constructiveCatalyst = newsScore > 0 || rotationWindowScore >= 2 || freshPositiveNewsCount > 0;
      const destructiveCatalyst = newsScore <= -3 || (negativeNewsCount >= 2 && freshPositiveNewsCount === 0);
      const profitableButDamaged = normalized.pnlPct >= 0.03 && destructiveCatalyst;
      const rotationGapRisk = gapToLeader >= 4 && score <= 5;

      let exitSignal = 'hold';
      let urgency = 0;
      const reasons = [];

      if (hardLoss) {
        exitSignal = 'exit';
        urgency = 1;
        reasons.push('Hard stop-loss breached (>10% drawdown from cost).');
      } else if (trailingLoss) {
        exitSignal = 'trim';
        urgency = Math.max(urgency, 0.8);
        reasons.push('Trailing loss exceeded 6%; reduce risk before weakness compounds.');
      }

      if (newsScore <= -3) {
        exitSignal = 'exit';
        urgency = Math.max(urgency, staleNegativeNewsCount ? 0.82 : 0.9);
        reasons.push(staleNegativeNewsCount ? 'Negative catalyst remains material, though part of it is aging.' : 'Severe negative news catalyst against current holding.');
      } else if (newsScore < 0) {
        exitSignal = exitSignal === 'hold' ? 'trim' : exitSignal;
        urgency = Math.max(urgency, staleNegativeNewsCount ? 0.55 : 0.7);
        reasons.push(staleNegativeNewsCount ? 'Negative news flow persists but is getting stale; favor disciplined trimming over panic exit.' : 'Negative news flow reduced forward conviction.');
      }

      if (staleWinner) {
        exitSignal = exitSignal === 'exit' ? 'exit' : 'trim';
        urgency = Math.max(urgency, 0.65);
        reasons.push('Winner is losing leadership; harvest gains and rotate.');
      }

      if (profitableButDamaged) {
        exitSignal = exitSignal === 'exit' ? 'exit' : 'trim';
        urgency = Math.max(urgency, 0.72);
        reasons.push('Position is still profitable, but fresh adverse catalysts argue for harvesting gains before damage spreads.');
      }

      if (rotationGapRisk && !constructiveCatalyst) {
        exitSignal = exitSignal === 'exit' ? 'exit' : 'trim';
        urgency = Math.max(urgency, 0.7);
        reasons.push(`Leaders now outrank this holding by ${gapToLeader.toFixed(1)} points; rotation cost is rising.`);
      } else if (rotationGapRisk && constructiveCatalyst) {
        reasons.push(`Leaders outrank this holding by ${gapToLeader.toFixed(1)} points, but fresh positive catalyst argues against forced rotation.`);
      }

      if (weakMomentum && !constructiveCatalyst) {
        exitSignal = exitSignal === 'hold' ? 'trim' : exitSignal;
        urgency = Math.max(urgency, 0.55);
        reasons.push('Relative strength deteriorated versus current leaders.');
      } else if (weakMomentum && constructiveCatalyst) {
        reasons.push('Momentum is soft, but constructive catalyst argues for patience over forced rotation.');
      }

      if (chasePenalty < 0 && newsScore < 0) {
        exitSignal = exitSignal === 'hold' ? 'trim' : exitSignal;
        urgency = Math.max(urgency, 0.65);
        reasons.push('Extended price action plus adverse catalyst increases reversal risk.');
      }

      if (liquidityConcern) {
        exitSignal = exitSignal === 'hold' ? 'trim' : exitSignal;
        urgency = Math.max(urgency, 0.6);
        reasons.push('Liquidity support is weak while sentiment worsens.');
      }

      if (negativeNewsCount >= 2 && !constructiveCatalyst) {
        exitSignal = exitSignal === 'exit' ? 'exit' : 'trim';
        urgency = Math.max(urgency, 0.75);
        reasons.push('Multiple negative catalysts stack against this holding.');
      }

      if (!reasons.length) {
        reasons.push('Position still behaves acceptably versus current signal set.');
      }

      return {
        ...normalized,
        score,
        newsScore,
        momentumScore,
        liquidityScore,
        exitSignal,
        urgency,
        reasons,
        gapToLeader,
        negativeNewsCount,
        staleNegativeNewsCount,
        freshPositiveNewsCount,
        rankedSignal: ranked || null
      };
    });
  }
}

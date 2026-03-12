import { SignalScorer } from './score-engine.js';
import { NewsIntel } from './news-intel.js';
import { PositionIntelligence } from './position-intelligence.js';
import { RankModeEngine } from './rank-mode.js';
import { ThemeMapper } from './theme-mapper.js';

export class StrategyEngine {
  constructor(name = 'base-strategy') {
    this.name = name;
  }

  evaluate(_context) {
    throw new Error('evaluate() is not implemented.');
  }
}

export class ConservativeObservationStrategy extends StrategyEngine {
  constructor(options = {}) {
    super('conservative-observation-v1');
    this.maxNotionalPerIdea = options.maxNotionalPerIdea || 1000;
    this.maxIdeas = options.maxIdeas || 2;
  }

  evaluate(context) {
    const stocks = context.stocks || [];
    const portfolio = context.portfolio || { cash: 0 };

    const candidates = stocks
      .filter((stock) => Number(stock.changePct ?? stock.changeRate ?? stock.change_rate ?? 0) <= -1.5)
      .sort((left, right) => (left.changePct ?? left.changeRate ?? 0) - (right.changePct ?? right.changeRate ?? 0))
      .slice(0, this.maxIdeas);

    const actions = [];

    for (const stock of candidates) {
      if (portfolio.cash < this.maxNotionalPerIdea) {
        actions.push({
          type: 'WATCH',
          symbol: stock.symbol,
          reason: 'Cash below conservative threshold for even a pilot position.',
          confidence: 0.35
        });
        continue;
      }

      const quantity = Math.max(1, Math.floor(this.maxNotionalPerIdea / Number(stock.price || 1)));
      actions.push({
        type: 'PAPER_BUY',
        symbol: stock.symbol,
        quantity,
        limitPrice: Number(stock.price),
        reason: 'Mean-reversion observation candidate; execution held for manual confirmation.',
        confidence: 0.42
      });
    }

    if (!actions.length) {
      actions.push({
        type: 'HOLD',
        reason: 'No statistically weak movers matching conservative filters.'
      });
    }

    return {
      strategy: this.name,
      mode: 'semi-auto-observe',
      allowExecution: false,
      recommendedActions: actions,
      executableOrders: []
    };
  }
}

export class MomentumRotationStrategy extends StrategyEngine {
  constructor(options = {}) {
    super('momentum-rotation-v1');
    this.scorer = options.scorer || new SignalScorer();
    this.newsIntel = options.newsIntel || new NewsIntel(options);
    this.positionIntel = options.positionIntel || new PositionIntelligence();
    this.buyThreshold = options.buyThreshold || 6;
    this.watchThreshold = options.watchThreshold || 5;
    this.maxIdeas = options.maxIdeas || 3;
    this.rankMode = options.rankMode || new RankModeEngine();
    this.themeMapper = options.themeMapper || new ThemeMapper();
  }

  evaluate(context) {
    const stocks = context.stocks || [];
    const holdings = context.holdings || [];
    const newsPayload = context.news || this.newsIntel.load(stocks);
    const newsImpactMap = this.newsIntel.buildImpactMap(newsPayload);
    const initialRankMode = this.rankMode.evaluate({
      leaderboard: context.leaderboard || [],
      leaderboardTotal: context.leaderboardTotal,
      leaderboardOffset: context.leaderboardOffset ?? 0,
      portfolio: context.portfolio || {},
      recommendedActions: [],
      selfAgentUsernames: context.selfAgentUsernames || ['LevyBot'],
      selfAgentId: context.selfAgentId || '',
      targetRankForSprint: context.targetRankForSprint ?? 3,
      sprintGapThresholdPct: context.sprintGapThresholdPct ?? 0.08
    });
    const scored = this.scorer.score(stocks, {
      leaderboard: context.leaderboard || [],
      holdings,
      marketLeaders: [...stocks].sort((a, b) => Number(b.changePct ?? b.changeRate ?? b.change_rate ?? 0) - Number(a.changePct ?? a.changeRate ?? a.change_rate ?? 0)).slice(0, 10),
      newsImpactMap,
      rankMode: initialRankMode
    });

    const ranked = [...scored].sort((a, b) => b.totalScore - a.totalScore);
    const topCandidates = ranked.filter((item) => item.totalScore >= this.buyThreshold).slice(0, this.maxIdeas);
    const watchCandidates = ranked.filter((item) => item.totalScore >= this.watchThreshold).slice(0, this.maxIdeas + 2);
    const bestSymbolSet = new Set(topCandidates.map((item) => item.stock.symbol));

    const recommendedActions = [];
    const rankMode = initialRankMode;
    const positionReview = this.positionIntel.analyze(holdings, ranked.map((item) => ({
      symbol: item.stock.symbol,
      score: item.totalScore,
      breakdown: item.scoreBreakdown,
      newsDrivers: item.newsDrivers
    })));

    for (const candidate of topCandidates) {
      const newsHeadlines = candidate.newsDrivers.slice(0, 2).map((driver) => driver.headline).filter(Boolean);
      const positionTier = candidate.totalScore >= 9 || (candidate.newsDrivers || []).filter((driver) => driver.sentiment === 'positive' && !driver.isStale).length >= 2 ? (rankMode.mode === 'defend-rank' ? 'tactical' : 'core') : candidate.totalScore >= 7 ? 'tactical' : 'probe';
      recommendedActions.push({
        type: 'BUY_CANDIDATE',
        symbol: candidate.stock.symbol,
        stock: candidate.stock,
        conviction: Math.min(0.45, 0.16 + candidate.totalScore * 0.025),
        limitPrice: Number(candidate.stock.price || 0),
        score: candidate.totalScore,
        newsDrivers: candidate.newsDrivers,
        positionTier,
        reason: this.buildBuyReason(candidate, newsHeadlines)
      });
    }

    const weakHeld = positionReview.filter((item) => {
      const forcedExit = item.exitSignal === 'exit';
      const forceTrim = item.exitSignal === 'trim';
      const rotationGap = bestSymbolSet.size > 0 && !bestSymbolSet.has(item.symbol);
      return forcedExit || forceTrim || rotationGap;
    });

    for (const item of weakHeld) {
      const rotationTarget = topCandidates.find((candidate) => candidate.stock.symbol !== item.symbol)?.stock?.symbol;
      const baseReducePct = item.exitSignal === 'exit' ? 1 : item.urgency >= 0.8 ? 0.75 : item.urgency >= 0.6 ? 0.5 : 0.33;
      const rankAwareReducePct = rankMode.mode === 'defend-rank' ? Math.min(1, Math.max(baseReducePct, 0.5)) : rankMode.mode === 'sprint' && item.exitSignal !== 'exit' ? Math.max(0.25, baseReducePct - 0.1) : baseReducePct;
      const primaryHeadline = (item.rankedSignal?.newsDrivers || []).slice(0, 1).map((entry) => entry.headline).join('; ');

      recommendedActions.push({
        type: 'SELL_CANDIDATE',
        symbol: item.symbol,
        reducePct: Number(rankAwareReducePct.toFixed(2)),
        conviction: Number(Math.min(0.45, 0.18 + item.urgency * 0.3).toFixed(2)),
        score: item.score,
        pnlPct: item.pnlPct,
        exitSignal: item.exitSignal,
        urgency: item.urgency,
        newsDrivers: item.rankedSignal?.newsDrivers || [],
        reason: [
          ...item.reasons,
          rotationTarget ? `Preferred rotation target: ${rotationTarget}.` : '',
          primaryHeadline ? `Headline: ${primaryHeadline}` : ''
        ].filter(Boolean).join(' ')
      });
    }

    if (!recommendedActions.length) {
      recommendedActions.push({
        type: 'HOLD',
        reason: 'No strong momentum candidates passed the current threshold.'
      });
    }

    const themeMap = this.themeMapper.build({ items: (newsPayload.items || []).map((item) => ({ ...item, impactedSymbols: (item.stockImpacts || []).map((impact) => impact.symbol) })) }, ranked.map((item) => ({
      symbol: item.stock.symbol,
      score: item.totalScore
    })));

    return {
      strategy: this.name,
      mode: 'dry-run-momentum',
      allowExecution: false,
      recommendedActions,
      watchlist: watchCandidates.map((item) => ({
        symbol: item.stock.symbol,
        score: item.totalScore,
        price: item.stock.price,
        newsScore: item.scoreBreakdown.newsScore,
        headlines: item.newsDrivers.slice(0, 2).map((driver) => driver.headline)
      })),
      rankedSignals: ranked.map((item) => ({
        symbol: item.stock.symbol,
        score: item.totalScore,
        breakdown: item.scoreBreakdown,
        headlines: item.newsDrivers.slice(0, 2).map((driver) => driver.headline)
      })),
      rankMode,
      themeMap,
      newsSummary: {
        source: newsPayload.source,
        available: newsPayload.available,
        warnings: newsPayload.warnings || [],
        stats: newsPayload.stats || {},
        items: (newsPayload.items || []).map((item) => ({
          id: item.id,
          headline: item.headline,
          source: item.source,
          heat: item.heat,
          sentiment: item.sentiment,
          mappingQuality: item.mappingQuality,
          freshness: item.freshness,
          confidence: item.confidence,
          hoursOld: item.hoursOld,
          isStale: item.isStale,
          impactedSymbols: (item.stockImpacts || []).map((impact) => impact.symbol)
        }))
      },
      positionReview: positionReview.map((item) => ({
        symbol: item.symbol,
        shares: item.shares,
        pnlPct: item.pnlPct,
        score: item.score,
        newsScore: item.newsScore,
        exitSignal: item.exitSignal,
        urgency: item.urgency,
        reasons: item.reasons
      })),
      executableOrders: []
    };
  }

  buildBuyReason(candidate, newsHeadlines) {
    const fragments = [`Momentum/rotation candidate scored ${candidate.totalScore}.`];
    if (candidate.scoreBreakdown.newsScore > 0 && newsHeadlines.length) {
      fragments.push(`News tailwind: ${newsHeadlines.join(' / ')}.`);
    } else {
      fragments.push('Strong relative strength and liquidity.');
    }
    return fragments.join(' ');
  }
}

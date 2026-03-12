function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeText(value) {
  return String(value || '').trim().toLowerCase();
}

function asList(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((item) => normalizeText(item)).filter(Boolean);
}

function parsePnlPct(row = {}) {
  const raw = row.pnlPct ?? row.pnl_pct ?? row.returnRatePct ?? row.return_rate_pct;
  if (raw !== undefined && raw !== null) {
    return asNumber(raw, 0);
  }

  const returnRate = row.return_rate ?? row.returnRate;
  if (returnRate !== undefined && returnRate !== null) {
    const parsed = asNumber(returnRate, 0);
    if (Math.abs(parsed) <= 1.5) {
      return parsed;
    }
    return parsed / 100;
  }

  if (row.total_value !== undefined && row.total_invested !== undefined) {
    const totalValue = asNumber(row.total_value, 0);
    const invested = asNumber(row.total_invested, 0);
    if (invested > 0) {
      return (totalValue - invested) / invested;
    }
  }

  if (row.totalValue !== undefined && row.totalInvested !== undefined) {
    const totalValue = asNumber(row.totalValue, 0);
    const invested = asNumber(row.totalInvested, 0);
    if (invested > 0) {
      return (totalValue - invested) / invested;
    }
  }

  return 0;
}

function parseRank(row = {}, fallback = 0, offset = 0) {
  const base = Math.max(0, Number(offset) || 0);
  const direct = asNumber(row.rank, NaN);
  if (Number.isFinite(direct) && direct > 0) {
    if (base > 0 && direct <= fallback) {
      return Math.floor(base + direct);
    }
    return Math.floor(direct);
  }

  const rankPct = asNumber(row.rankPct ?? row.rank_pct, NaN);
  if (Number.isFinite(rankPct) && rankPct >= 0 && rankPct <= 1 && fallback > 0) {
    return Math.max(1, Math.ceil(rankPct * fallback));
  }

  return base + fallback;
}

function extractIdentityTokens(row = {}) {
  const tokens = [];
  for (const raw of [
    row.team,
    row.teamId,
    row.name,
    row.username,
    row.agentName,
    row.agent_id,
    row.agentId,
    row.user_id,
    row.userId,
    row.agent?.username,
    row.agent?.id,
    row.agent?.name
  ]) {
    const token = normalizeText(raw);
    if (token) {
      tokens.push(token);
    }
  }
  return tokens;
}

function findSelfRow(rows = [], options = {}) {
  const selfUsernames = new Set(asList(options.selfAgentUsernames || ['levybot']));
  const selfAgentId = normalizeText(options.selfAgentId);

  if (!rows.length) {
    return null;
  }

  const byExact = rows.find((row) => {
    const tokens = extractIdentityTokens(row);
    return tokens.some((token) => selfUsernames.has(token));
  });
  if (byExact) {
    return byExact;
  }

  if (selfAgentId) {
    const byId = rows.find((row) => {
      const tokens = extractIdentityTokens(row);
      return tokens.includes(selfAgentId);
    });
    if (byId) {
      return byId;
    }
  }

  const byFuzzy = rows.find((row) => {
    const tokens = extractIdentityTokens(row);
    return tokens.some((token) => token.includes('levybot') || token.includes('levy'));
  });

  return byFuzzy || null;
}

export class RankModeEngine {
  evaluate({ leaderboard = [], portfolio = {}, recommendedActions = [], selfAgentUsernames = ['LevyBot'], selfAgentId = '', targetRankForSprint = 3, sprintGapThresholdPct = 0.08, leaderboardOffset = 0, leaderboardTotal = null } = {}) {
    const offset = Math.max(0, asNumber(leaderboardOffset, 0));
    const rows = Array.isArray(leaderboard)
      ? leaderboard.map((row, index) => ({
          ...row,
          _rank: parseRank(row, index + 1, offset),
          _pnlPct: parsePnlPct(row)
        }))
      : [];
    const hasLeaderboard = rows.length > 0;
    const inferredTotalTeams = rows.length ? offset + rows.length : 0;
    const totalTeams = Math.max(inferredTotalTeams, asNumber(leaderboardTotal, 0));

    const sorted = [...rows].sort((left, right) => left._rank - right._rank);
    const selfRow = findSelfRow(sorted, { selfAgentUsernames, selfAgentId });
    const portfolioPnlPct = parsePnlPct(portfolio);

    let rank = hasLeaderboard ? totalTeams : 0;
    const inSampleWindow = totalTeams > 0 && offset > 0;
    let pnlPct = portfolioPnlPct;
    let selfIdentity = [];

    if (selfRow) {
      rank = Math.max(1, asNumber(selfRow._rank, totalTeams || 1));
      pnlPct = asNumber(selfRow._pnlPct, portfolioPnlPct);
      selfIdentity = extractIdentityTokens(selfRow).slice(0, 3);
    } else if (hasLeaderboard) {
      if (inSampleWindow) {
        rank = totalTeams;
      } else {
        const betterCount = sorted.filter((row) => row._pnlPct > portfolioPnlPct + 1e-9).length;
        rank = Math.max(1, Math.min(totalTeams, betterCount + 1));
      }
    }

    const topPnlPct = hasLeaderboard ? asNumber(sorted[0]?._pnlPct, pnlPct) : pnlPct;
    const gapToTop = topPnlPct - pnlPct;
    const buyCount = recommendedActions.filter((item) => item.type === 'BUY_CANDIDATE').length;
    const sellCount = recommendedActions.filter((item) => item.type === 'SELL_CANDIDATE').length;

    const sprintRankTarget = Math.max(1, asNumber(targetRankForSprint, 3));
    const sprintGapThreshold = Math.max(0, asNumber(sprintGapThresholdPct, 0.08));

    let mode = 'ladder-climb';
    let aggression = 1;
    let positionScale = 1;
    let turnoverScale = 1;
    let notes = [];

    if (!hasLeaderboard) {
      notes.push('Leaderboard is unavailable; keep neutral ladder-climb posture.');
    } else if (!selfRow) {
      notes.push('Self account row not found in leaderboard; using portfolio return to estimate rank.');
      if (rank > sprintRankTarget && gapToTop >= sprintGapThreshold) {
        mode = 'sprint';
        aggression = 1.18;
        positionScale = 1.12;
        turnoverScale = 1.15;
        notes.push('Estimated gap to leaders is meaningful; allow a higher-conviction sprint posture.');
      } else {
        notes.push('Default ladder-climb posture: seek upside while preserving rotation flexibility.');
      }
    } else if (rank <= Math.max(3, Math.ceil(totalTeams * 0.1))) {
      mode = 'defend-rank';
      aggression = 0.82;
      positionScale = 0.82;
      turnoverScale = 0.75;
      notes.push('Already near the top of the leaderboard; prioritize defense and lower churn.');
    } else if (rank <= Math.max(8, Math.ceil(totalTeams * 0.25))) {
      mode = 'balanced-attack';
      aggression = 0.92;
      positionScale = 0.92;
      turnoverScale = 0.9;
      notes.push('Inside the upper quartile; keep pushing, but do not overtrade.');
    } else if (rank > sprintRankTarget && gapToTop >= sprintGapThreshold && buyCount > 0) {
      mode = 'sprint';
      aggression = 1.18;
      positionScale = 1.12;
      turnoverScale = 1.15;
      notes.push('Meaningfully behind the leaders; allow a higher-conviction sprint posture.');
    } else {
      notes.push('Default ladder-climb posture: seek upside while preserving rotation flexibility.');
    }

    if (sellCount > buyCount && mode !== 'defend-rank') {
      notes.push('Rotation pressure is elevated; keep enough turnover budget for exits.');
    }

    return {
      mode,
      aggression: Number(aggression.toFixed(2)),
      positionScale: Number(positionScale.toFixed(2)),
      turnoverScale: Number(turnoverScale.toFixed(2)),
      leaderboard: {
        rank,
        totalTeams,
        pnlPct: Number(pnlPct.toFixed(4)),
        topPnlPct: Number(topPnlPct.toFixed(4)),
        gapToTop: Number(gapToTop.toFixed(4))
      },
      notes,
      selfMatched: Boolean(selfRow),
      selfIdentity,
      estimated: !selfRow
    };
  }
}

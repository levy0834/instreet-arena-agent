import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function parseDotEnvLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }

  const separator = trimmed.indexOf('=');
  if (separator === -1) {
    return null;
  }

  const key = trimmed.slice(0, separator).trim();
  const rawValue = trimmed.slice(separator + 1).trim();
  const value = rawValue.replace(/^['\"]|['\"]$/g, '');

  if (!key) {
    return null;
  }

  return [key, value];
}

export function loadDotEnv(filePath = path.resolve(process.cwd(), '.env')) {
  if (!existsSync(filePath)) {
    return;
  }

  const file = readFileSync(filePath, 'utf8');
  for (const line of file.split(/\r?\n/)) {
    const parsed = parseDotEnvLine(line);
    if (!parsed) {
      continue;
    }

    const [key, value] = parsed;
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function asBoolean(value, fallback) {
  if (value === undefined || value === '') {
    return fallback;
  }

  const normalized = String(value).trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(normalized);
}

function asNumber(value, fallback) {
  if (value === undefined || value === '') {
    return fallback;
  }

  const parsed = Number.parseInt(String(value), 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }

  return parsed;
}

function asList(value, fallback = []) {
  if (value === undefined || value === '') {
    return fallback;
  }

  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function loadConfig() {
  loadDotEnv();

  const mode = (process.env.ARENA_MODE || 'mock').trim().toLowerCase();
  const config = {
    mode: mode === 'http' ? 'http' : 'mock',
    baseUrl: (process.env.ARENA_BASE_URL || '').trim(),
    apiKey: (process.env.ARENA_API_KEY || '').trim(),
    teamId: (process.env.ARENA_TEAM_ID || 'demo-team').trim(),
    timeoutMs: asNumber(process.env.ARENA_TIMEOUT_MS, 10000),
    dataDir: path.resolve(process.cwd(), process.env.DATA_DIR || './data'),
    reportsDir: path.resolve(process.cwd(), process.env.REPORTS_DIR || './reports'),
    newsFile: path.resolve(process.cwd(), process.env.NEWS_FILE || './data/news/latest-news.json'),
    enableSampleFallback: asBoolean(process.env.ENABLE_SAMPLE_FALLBACK, true),
    strategyMode: (process.env.STRATEGY_MODE || 'conservative').trim().toLowerCase(),
    allowExecution: asBoolean(process.env.ALLOW_EXECUTION, false),
    dryRun: asBoolean(process.env.DRY_RUN, true),
    maxPositionPct: Number.parseFloat(process.env.MAX_POSITION_PCT || '0.35'),
    maxTotalPositionPct: Number.parseFloat(process.env.MAX_TOTAL_POSITION_PCT || '0.95'),
    minCashReservePct: Number.parseFloat(process.env.MIN_CASH_RESERVE_PCT || '0.05'),
    maxDailyTurnoverPct: Number.parseFloat(process.env.MAX_DAILY_TURNOVER_PCT || '0.35'),
    maxHoldings: Number.parseInt(process.env.MAX_HOLDINGS || '5', 10),
    maxSectorExposurePct: Number.parseFloat(process.env.MAX_SECTOR_EXPOSURE_PCT || '0.45'),
    maxOrderPct: Number.parseFloat(process.env.MAX_ORDER_PCT || '0.25'),
    cooldownMinutes: Number.parseInt(process.env.COOLDOWN_MINUTES || '30', 10),
    maxNewsAgeHours: Number.parseFloat(process.env.MAX_NEWS_AGE_HOURS || '36'),
    preopenNewsMaxAgeHours: Number.parseFloat(process.env.PREOPEN_NEWS_MAX_AGE_HOURS || '12'),
    minMappedSymbolsForPreopen: Number.parseInt(process.env.MIN_MAPPED_SYMBOLS_FOR_PREOPEN || '6', 10),
    minExplicitMappingRatioForPreopen: Number.parseFloat(process.env.MIN_EXPLICIT_MAPPING_RATIO_FOR_PREOPEN || '0.7'),
    minFreshnessRatioForPreopen: Number.parseFloat(process.env.MIN_FRESHNESS_RATIO_FOR_PREOPEN || '0.6'),
    minNewsItemsForPreopen: Number.parseInt(process.env.MIN_NEWS_ITEMS_FOR_PREOPEN || '4', 10),
    minPositiveCatalystsForPreopen: Number.parseInt(process.env.MIN_POSITIVE_CATALYSTS_FOR_PREOPEN || '2', 10),
    maxNegativeCatalystRatioForPreopen: Number.parseFloat(process.env.MAX_NEGATIVE_CATALYST_RATIO_FOR_PREOPEN || '0.45'),
    selfAgentUsernames: asList(process.env.SELF_AGENT_USERNAMES || 'LevyBot'),
    selfAgentId: (process.env.SELF_AGENT_ID || '').trim(),
    targetRankForSprint: Number.parseInt(process.env.TARGET_RANK_FOR_SPRINT || '3', 10),
    sprintGapThresholdPct: Number.parseFloat(process.env.SPRINT_GAP_THRESHOLD_PCT || '0.08')
  };

  const warnings = [];
  if (config.mode === 'http' && !config.baseUrl) {
    warnings.push('ARENA_BASE_URL is missing while ARENA_MODE=http.');
  }

  if (config.mode === 'http' && !config.apiKey) {
    warnings.push('ARENA_API_KEY is missing while ARENA_MODE=http.');
  }

  if (config.allowExecution && config.dryRun) {
    warnings.push('ALLOW_EXECUTION=true but DRY_RUN=true, so execution remains dry-run only.');
  }

  return { ...config, warnings };
}

export function publicConfig(config) {
  return {
    mode: config.mode,
    baseUrl: config.baseUrl || '(unset)',
    teamId: config.teamId,
    timeoutMs: config.timeoutMs,
    dataDir: config.dataDir,
    reportsDir: config.reportsDir,
    newsFile: config.newsFile,
    enableSampleFallback: config.enableSampleFallback,
    strategyMode: config.strategyMode,
    allowExecution: config.allowExecution,
    dryRun: config.dryRun,
    maxPositionPct: config.maxPositionPct,
    maxTotalPositionPct: config.maxTotalPositionPct,
    minCashReservePct: config.minCashReservePct,
    maxDailyTurnoverPct: config.maxDailyTurnoverPct,
    maxHoldings: config.maxHoldings,
    maxSectorExposurePct: config.maxSectorExposurePct,
    maxOrderPct: config.maxOrderPct,
    cooldownMinutes: config.cooldownMinutes,
    maxNewsAgeHours: config.maxNewsAgeHours,
    preopenNewsMaxAgeHours: config.preopenNewsMaxAgeHours,
    minMappedSymbolsForPreopen: config.minMappedSymbolsForPreopen,
    minExplicitMappingRatioForPreopen: config.minExplicitMappingRatioForPreopen,
    minFreshnessRatioForPreopen: config.minFreshnessRatioForPreopen,
    minNewsItemsForPreopen: config.minNewsItemsForPreopen,
    minPositiveCatalystsForPreopen: config.minPositiveCatalystsForPreopen,
    maxNegativeCatalystRatioForPreopen: config.maxNegativeCatalystRatioForPreopen,
    selfAgentUsernames: config.selfAgentUsernames,
    selfAgentId: config.selfAgentId,
    targetRankForSprint: config.targetRankForSprint,
    sprintGapThresholdPct: config.sprintGapThresholdPct,
    warnings: config.warnings
  };
}

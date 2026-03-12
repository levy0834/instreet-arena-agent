import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeText(value) {
  return String(value || '').trim();
}

function normalizeKey(value) {
  return normalizeText(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function tokenize(value) {
  const raw = normalizeText(value).toLowerCase();
  if (!raw) return [];
  const compact = raw.replace(/[^\p{L}\p{N}]+/gu, '');
  const parts = raw.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return [...new Set([raw, compact, ...parts])].filter(Boolean);
}

function normalizeSentiment(value) {
  const normalized = normalizeText(value).toLowerCase();
  if (['positive', 'bullish', 'benefit', 'beneficiary'].includes(normalized)) {
    return 'positive';
  }
  if (['negative', 'bearish', 'risk', 'adverse'].includes(normalized)) {
    return 'negative';
  }
  return 'neutral';
}

function normalizeStockImpact(entry = {}, symbolMap = new Map()) {
  const rawSymbol = normalizeText(entry.symbol || entry.code || entry.ticker);
  const symbol = rawSymbol || symbolMap.get(normalizeKey(entry.name || entry.stockName)) || '';
  const impact = asNumber(entry.impact ?? entry.score ?? entry.weight, 0);
  const sentiment = normalizeSentiment(entry.sentiment);
  const rationale = normalizeText(entry.rationale || entry.reason || entry.note);

  if (!symbol) {
    return null;
  }

  return {
    symbol,
    name: normalizeText(entry.name || entry.stockName),
    impact,
    sentiment,
    rationale
  };
}

function buildSymbolMap(stocks = []) {
  const map = new Map();
  for (const stock of stocks) {
    for (const token of [stock.symbol, stock.name, ...(stock.aliases || []), ...(stock.tags || []), ...(stock.sectors || [])].flatMap(tokenize)) {
      if (!token) continue;
      map.set(token, stock.symbol);
    }
  }
  return map;
}

function inferImpactsFromKeywords(news, stocks = [], symbolMap = buildSymbolMap(stocks)) {
  const keywordMap = asArray(news.keywords).flatMap(tokenize);
  const textTokens = [news.headline, news.summary, news.sector].flatMap(tokenize);
  const allKeywords = new Set([...keywordMap, ...textTokens]);

  const sectorHints = [
    {
      tokens: ['ai', '算力', '人工智能', '模型', '芯片', '服务器', '智算', '数据中心'],
      matchTokens: ['联通', '电信', '移动', '国电南瑞', '南瑞', '三一重工', '中兴', '中科曙光', '浪潮信息', 'dynatek motors', 'dynatek'],
      tags: ['ai', '算力', '运营商', '服务器', '数据中心', 'ai算力']
    },
    {
      tokens: ['消费', '零售', '内需', '食品', '啤酒', '出行', '机场', '餐饮', '夜间经济'],
      matchTokens: ['重庆啤酒', '同仁堂', '白云机场', '上港集团', '上海机场'],
      tags: ['消费', '零售', '食品饮料', '机场', '出行']
    },
    {
      tokens: ['能源', '油气', '煤炭', '炼化', '石化'],
      matchTokens: ['中国石化', '恒力石化', '华能水电', '华能国际', '中国神华'],
      tags: ['能源', '油气', '炼化', '电力']
    },
    {
      tokens: ['电力', '水电', '火电', '公用事业'],
      matchTokens: ['华能水电', '华能国际', '国电南瑞', '长江电力'],
      tags: ['电力', '公用事业']
    },
    {
      tokens: ['汽车', '机器人', '智能驾驶'],
      matchTokens: ['比亚迪', '赛力斯', '三花智控'],
      tags: ['汽车', '机器人', '智能驾驶']
    },
    {
      tokens: ['物流', '航运', '港口', '出海'],
      matchTokens: ['中远海控', '上港集团', '招商轮船'],
      tags: ['物流', '航运', '港口']
    }
  ];

  const impacts = [];
  for (const hint of sectorHints) {
    const matchedTokens = hint.tokens.filter((token) => allKeywords.has(normalizeKey(token)));
    if (!matchedTokens.length) {
      continue;
    }

    for (const stock of stocks) {
      const stockTokens = [stock.symbol, stock.name, ...(stock.aliases || []), ...(stock.tags || []), ...(stock.sectors || [])].flatMap(tokenize);
      const stockTokenSet = new Set(stockTokens);
      const explicitStockMatch = hint.matchTokens.some((token) => stockTokenSet.has(normalizeKey(token)));
      const thematicMatch = hint.tags.some((token) => stockTokenSet.has(normalizeKey(token)));

      if (!explicitStockMatch && !thematicMatch) {
        continue;
      }

      const baseImpact = news.sentiment === 'negative' ? -2 : 2;
      const inferenceImpact = thematicMatch && !explicitStockMatch ? baseImpact * 0.75 : baseImpact;
      impacts.push({
        symbol: stock.symbol,
        name: stock.name,
        impact: inferenceImpact,
        sentiment: news.sentiment,
        rationale: `Keyword inference matched ${matchedTokens.join(', ')}`
      });
    }
  }

  return impacts;
}

function dedupeImpacts(impacts = []) {
  const map = new Map();
  for (const impact of impacts) {
    const existing = map.get(impact.symbol);
    if (!existing) {
      map.set(impact.symbol, { ...impact });
      continue;
    }

    existing.impact += impact.impact;
    if (!existing.rationale && impact.rationale) {
      existing.rationale = impact.rationale;
    }
    if (existing.sentiment === 'neutral' && impact.sentiment !== 'neutral') {
      existing.sentiment = impact.sentiment;
    }
  }

  return [...map.values()];
}

function ageHours(timestamp, now = new Date()) {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return (now.getTime() - parsed.getTime()) / (1000 * 60 * 60);
}

function freshnessMultiplier(hoursOld) {
  if (hoursOld === null) return 0.75;
  if (hoursOld <= 2) return 1;
  if (hoursOld <= 6) return 0.92;
  if (hoursOld <= 12) return 0.8;
  if (hoursOld <= 24) return 0.6;
  if (hoursOld <= 48) return 0.35;
  return 0.15;
}

function confidenceMultiplier(mappingQuality, hasExplicitRationale) {
  if (mappingQuality === 'explicit') {
    return hasExplicitRationale ? 1 : 0.9;
  }
  if (mappingQuality === 'inferred') {
    return 0.65;
  }
  return 0.35;
}

function heatBand(heat) {
  if (heat >= 5) return 'critical';
  if (heat >= 4) return 'high';
  if (heat >= 3) return 'medium';
  return 'low';
}

function staleFlag(hoursOld) {
  return hoursOld !== null && hoursOld > 24;
}

function normalizeNewsItem(item = {}, stocks = [], now = new Date()) {
  const symbolMap = buildSymbolMap(stocks);
  const sentiment = normalizeSentiment(item.sentiment);
  const directImpacts = asArray(item.stockImpacts)
    .map((entry) => normalizeStockImpact(entry, symbolMap))
    .filter(Boolean);
  const inferredImpacts = directImpacts.length ? [] : inferImpactsFromKeywords({
    headline: item.headline,
    summary: item.summary,
    sector: item.sector,
    keywords: item.keywords,
    sentiment
  }, stocks);
  const stockImpacts = dedupeImpacts([...directImpacts, ...inferredImpacts]);

  const mappingQuality = directImpacts.length ? 'explicit' : inferredImpacts.length ? 'inferred' : 'unmapped';
  const publishedAt = normalizeText(item.publishedAt || item.timestamp || item.time);
  const hoursOld = ageHours(publishedAt, now);
  const freshness = freshnessMultiplier(hoursOld);
  const confidence = confidenceMultiplier(mappingQuality, stockImpacts.some((impact) => impact.rationale));

  return {
    id: normalizeText(item.id) || `news-${Math.random().toString(36).slice(2, 10)}`,
    headline: normalizeText(item.headline || item.title),
    summary: normalizeText(item.summary || item.body),
    source: normalizeText(item.source || 'manual'),
    publishedAt,
    heat: Math.min(5, Math.max(1, asNumber(item.heat ?? item.hotness ?? item.priority, 3))),
    sentiment,
    sector: normalizeText(item.sector || item.theme),
    keywords: asArray(item.keywords).map((entry) => normalizeText(entry)).filter(Boolean),
    stockImpacts,
    mappingQuality,
    hoursOld,
    freshness,
    confidence,
    isStale: staleFlag(hoursOld),
    heatBand: heatBand(asNumber(item.heat ?? item.hotness ?? item.priority, 3))
  };
}

export class NewsIntel {
  constructor(options = {}) {
    this.newsFile = options.newsFile || path.resolve(process.cwd(), 'data/news/latest-news.json');
    this.maxNewsAgeHours = asNumber(options.maxNewsAgeHours ?? process.env.MAX_NEWS_AGE_HOURS, 36);
  }

  load(stocks = [], now = new Date()) {
    if (!existsSync(this.newsFile)) {
      return {
        source: this.newsFile,
        available: false,
        items: [],
        warnings: [`News file not found: ${this.newsFile}`],
        stats: { total: 0, fresh: 0, stale: 0, explicit: 0, inferred: 0, unmapped: 0 }
      };
    }

    const raw = readFileSync(this.newsFile, 'utf8').trim();
    if (!raw) {
      return {
        source: this.newsFile,
        available: true,
        items: [],
        warnings: ['News file is empty.'],
        stats: { total: 0, fresh: 0, stale: 0, explicit: 0, inferred: 0, unmapped: 0 }
      };
    }

    const parsed = JSON.parse(raw);
    const items = asArray(parsed.items || parsed.news || parsed)
      .map((item) => normalizeNewsItem(item, stocks, now))
      .filter((item) => item.headline);

    const warnings = [];
    const inferredCount = items.filter((item) => item.mappingQuality === 'inferred').length;
    const unmapped = items.filter((item) => item.mappingQuality === 'unmapped');
    const staleItems = items.filter((item) => item.isStale || (item.hoursOld !== null && item.hoursOld > this.maxNewsAgeHours));

    if (inferredCount) {
      warnings.push(`${inferredCount} news item(s) rely on inferred symbol mapping.`);
    }
    if (unmapped.length) {
      warnings.push(`${unmapped.length} news item(s) could not be mapped to tradable symbols: ${unmapped.slice(0, 3).map((item) => item.headline).join(' / ')}`);
    }
    if (staleItems.length) {
      warnings.push(`${staleItems.length} news item(s) are older than ${this.maxNewsAgeHours}h and now heavily down-weighted.`);
    }

    const explicitCount = items.filter((item) => item.mappingQuality === 'explicit').length;
    const freshCount = items.filter((item) => !item.isStale).length;
    const mappedSymbols = new Set(items.flatMap((item) => (item.stockImpacts || []).map((impact) => impact.symbol)).filter(Boolean));
    const freshestHours = items
      .map((item) => item.hoursOld)
      .filter((value) => value !== null && Number.isFinite(value))
      .sort((a, b) => a - b);
    const avgFreshness = items.length
      ? Number((items.reduce((sum, item) => sum + Number(item.freshness || 0), 0) / items.length).toFixed(2))
      : 0;
    const avgConfidence = items.length
      ? Number((items.reduce((sum, item) => sum + Number(item.confidence || 0), 0) / items.length).toFixed(2))
      : 0;

    return {
      source: this.newsFile,
      available: true,
      asOf: normalizeText(parsed.asOf),
      items,
      warnings,
      stats: {
        total: items.length,
        fresh: freshCount,
        stale: staleItems.length,
        explicit: explicitCount,
        inferred: inferredCount,
        unmapped: unmapped.length,
        mappedSymbols: mappedSymbols.size,
        explicitRatio: items.length ? Number((explicitCount / items.length).toFixed(2)) : 0,
        freshnessRatio: items.length ? Number((freshCount / items.length).toFixed(2)) : 0,
        avgFreshness,
        avgConfidence,
        newestHoursOld: freshestHours[0] ?? null,
        oldestHoursOld: freshestHours.at(-1) ?? null
      }
    };
  }

  buildImpactMap(newsPayload = {}) {
    const map = new Map();
    for (const item of newsPayload.items || []) {
      for (const impact of item.stockImpacts || []) {
        const direction = impact.sentiment === 'negative' ? -1 : impact.sentiment === 'positive' ? 1 : 0;
        const signedImpact = direction === 0 ? impact.impact : Math.abs(impact.impact) * direction;
        const heatWeighted = signedImpact * Math.max(1, item.heat || 1);
        const weightedImpact = Number((heatWeighted * (item.freshness ?? 1) * (item.confidence ?? 1)).toFixed(2));
        const existing = map.get(impact.symbol) || {
          symbol: impact.symbol,
          score: 0,
          positiveScore: 0,
          negativeScore: 0,
          drivers: []
        };

        existing.score += weightedImpact;
        if (weightedImpact >= 0) {
          existing.positiveScore += weightedImpact;
        } else {
          existing.negativeScore += weightedImpact;
        }
        existing.drivers.push({
          id: item.id,
          headline: item.headline,
          source: item.source,
          heat: item.heat,
          sentiment: impact.sentiment,
          impact: weightedImpact,
          rawImpact: heatWeighted,
          freshness: item.freshness,
          confidence: item.confidence,
          mappingQuality: item.mappingQuality,
          publishedAt: item.publishedAt,
          hoursOld: item.hoursOld,
          isStale: item.isStale,
          rationale: impact.rationale || item.summary || ''
        });
        map.set(impact.symbol, existing);
      }
    }

    return map;
  }
}

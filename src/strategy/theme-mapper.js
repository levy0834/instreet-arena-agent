function normalize(text) {
  return String(text || '').toLowerCase();
}

const THEMES = [
  { name: 'AI算力', keywords: ['ai', '算力', '智算', '数据中心', '服务器', '运营商', '芯片'] },
  { name: '消费复苏', keywords: ['消费', '零售', '食品', '啤酒', '机场', '出行', '餐饮'] },
  { name: '能源波动', keywords: ['能源', '油气', '炼化', '煤炭', '电力'] },
  { name: '机器人汽车', keywords: ['机器人', '汽车', '智能驾驶', '电动车'] },
  { name: '航运物流', keywords: ['航运', '物流', '港口', '出海'] }
];

function detectTheme(item = {}) {
  const haystack = [item.headline, item.summary, item.sector, ...(item.keywords || [])].map(normalize).join(' ');
  for (const theme of THEMES) {
    if (theme.keywords.some((keyword) => haystack.includes(keyword))) {
      return theme.name;
    }
  }
  return item.sector || '未分类';
}

export class ThemeMapper {
  build(newsSummary = {}, rankedSignals = []) {
    const perSymbol = new Map();
    const symbolToScore = new Map((rankedSignals || []).map((item) => [item.symbol, item.score || 0]));

    for (const item of newsSummary.items || []) {
      const theme = detectTheme(item);
      for (const symbol of item.impactedSymbols || []) {
        const bucket = perSymbol.get(symbol) || {
          symbol,
          themes: new Set(),
          positiveHits: 0,
          negativeHits: 0,
          maxHeat: 0,
          freshPositiveHits: 0,
          freshNegativeHits: 0,
          catalystHeadlines: []
        };
        bucket.themes.add(theme);
        bucket.maxHeat = Math.max(bucket.maxHeat, Number(item.heat || 0));
        bucket.catalystHeadlines.push(item.headline);
        if (item.sentiment === 'positive') {
          bucket.positiveHits += 1;
          if (!item.isStale) bucket.freshPositiveHits += 1;
        } else if (item.sentiment === 'negative') {
          bucket.negativeHits += 1;
          if (!item.isStale) bucket.freshNegativeHits += 1;
        }
        perSymbol.set(symbol, bucket);
      }
    }

    return [...perSymbol.values()].map((entry) => ({
      symbol: entry.symbol,
      themes: [...entry.themes],
      positiveHits: entry.positiveHits,
      negativeHits: entry.negativeHits,
      freshPositiveHits: entry.freshPositiveHits,
      freshNegativeHits: entry.freshNegativeHits,
      maxHeat: entry.maxHeat,
      score: symbolToScore.get(entry.symbol) || 0,
      catalystHeadlines: entry.catalystHeadlines.slice(0, 3)
    })).sort((a, b) => (b.freshPositiveHits - b.freshNegativeHits) - (a.freshPositiveHits - a.freshNegativeHits) || b.maxHeat - a.maxHeat || b.score - a.score);
  }
}

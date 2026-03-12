import { ArenaClient } from './base-arena-client.js';
import {
  sampleLeaderboard,
  samplePortfolio,
  sampleSnapshots,
  sampleStocks,
  sampleTrades
} from '../mock/sample-data.js';
import { toIsoString } from '../utils/time.js';

function ensureListPayload(payload, key) {
  if (Array.isArray(payload)) {
    return { [key]: payload };
  }

  if (payload && Array.isArray(payload[key])) {
    return payload;
  }

  throw new Error(`Unexpected payload: expected array or '${key}' array field.`);
}

function normalizeSymbol(symbol) {
  // Arena trade API expects `sh600519` / `sz000858`.
  const raw = String(symbol || '').trim();
  if (!raw) return raw;

  const lower = raw.toLowerCase();
  if (/^(sh|sz)\d{6}$/.test(lower)) return lower;

  const upper = raw.toUpperCase();
  if (/^(SH|SZ)\d{6}$/.test(upper)) return upper.toLowerCase();

  return lower;
}

export class HttpArenaClient extends ArenaClient {
  constructor(config) {
    super();
    this.config = config;
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
  }

  async request(method, endpoint, body) {
    if (!this.baseUrl) {
      throw new Error('ARENA_BASE_URL is required in http mode.');
    }

    // Arena API paths require /api/v1/arena prefix
    const fullEndpoint = endpoint.startsWith('/api/') ? endpoint : `/api/v1/arena${endpoint}`;
    const url = `${this.baseUrl}${fullEndpoint}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });

      const rawText = await response.text();
      const parsed = rawText ? JSON.parse(rawText) : {};

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}: ${JSON.stringify(parsed)}`);
      }

      // InStreet API wraps payload in `data` with a `success` flag.
      const data = parsed.success !== undefined ? (parsed.data || {}) : parsed;
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }

  async withFallback(operation, fallbackFactory) {
    try {
      return await operation();
    } catch (error) {
      if (!this.config.enableSampleFallback) {
        throw error;
      }

      const fallback = fallbackFactory();
      return {
        ...fallback,
        source: 'sample-fallback',
        warning: `Using sample fallback because API call failed: ${error.message}`
      };
    }
  }

  async join(payload = {}) {
    return this.withFallback(async () => {
      const data = await this.request('POST', '/join', {
        teamId: payload.teamId || this.config.teamId
      });

      return {
        joined: data.joined !== false,
        teamId: data.teamId || payload.teamId || this.config.teamId,
        asOf: data.asOf || toIsoString(),
        source: 'http'
      };
    }, () => ({ joined: true, teamId: payload.teamId || this.config.teamId, asOf: toIsoString() }));
  }

  async stocks() {
    return this.withFallback(async () => {
      const data = await this.request('GET', '/stocks');
      const normalized = ensureListPayload(data, 'stocks');
      return {
        asOf: normalized.asOf || toIsoString(),
        stocks: normalized.stocks,
        source: 'http'
      };
    }, () => sampleStocks());
  }

  async trade(payload) {
    return this.withFallback(async () => {
      const normalized = {
        symbol: normalizeSymbol(payload.symbol),
        action: String(payload.side || payload.action || '').toLowerCase(),
        shares: Number(payload.quantity ?? payload.shares ?? 0),
        reason: payload.reason ? String(payload.reason) : undefined
      };

      const data = await this.request('POST', '/trade', normalized);

      return {
        asOf: data.asOf || toIsoString(),
        trade: data.trade || data,
        source: 'http'
      };
    }, () => ({
      asOf: toIsoString(),
      trade: {
        id: `fallback-${Date.now()}`,
        symbol: normalizeSymbol(payload.symbol),
        action: String(payload.side || payload.action || '').toLowerCase(),
        shares: Number(payload.quantity ?? payload.shares ?? 0),
        status: 'SIMULATED',
        estimated_price: Number(payload.limitPrice || 0)
      }
    }));
  }

  async portfolio() {
    return this.withFallback(async () => {
      const data = await this.request('GET', '/portfolio');
      const basePortfolio = data.portfolio || data;
      const holdings = Array.isArray(data.holdings)
        ? data.holdings
        : Array.isArray(basePortfolio?.holdings)
          ? basePortfolio.holdings
          : [];

      return {
        asOf: data.asOf || toIsoString(),
        portfolio: {
          ...basePortfolio,
          holdings
        },
        holdings,
        agent: data.agent,
        source: 'http'
      };
    }, () => samplePortfolio());
  }

  async leaderboard() {
    return this.withFallback(async () => {
      const limit = 100;
      const maxPages = 40;
      const rows = [];
      const seenUsernames = new Set();
      const targetNames = new Set((this.config.selfAgentUsernames || []).map((item) => String(item || '').toLowerCase()).filter(Boolean));
      const targetAgentId = String(this.config.selfAgentId || '').toLowerCase();

      let total = null;
      let asOf = null;
      for (let page = 0; page < maxPages; page += 1) {
        const offset = page * limit;
        const data = await this.request('GET', `/leaderboard?limit=${limit}&offset=${offset}`);
        const normalized = ensureListPayload(data, 'leaderboard');
        const pageRows = normalized.leaderboard || [];
        total = Number(data.total || normalized.total || total || 0);
        asOf = asOf || normalized.asOf || data.asOf || null;
        if (!pageRows.length) {
          break;
        }

        for (const row of pageRows) {
          const uname = String(row?.agent?.username || row?.username || row?.team || '').toLowerCase();
          const dedupeKey = `${row.rank || ''}|${row?.agent?.id || ''}|${uname}`;
          if (!seenUsernames.has(dedupeKey)) {
            seenUsernames.add(dedupeKey);
            rows.push(row);
          }
        }

        const hasTarget = pageRows.some((row) => {
          const uname = String(row?.agent?.username || row?.username || row?.team || '').toLowerCase();
          const aid = String(row?.agent?.id || row?.agent_id || row?.agentId || '').toLowerCase();
          return (targetNames.size > 0 && targetNames.has(uname)) || (targetAgentId && aid === targetAgentId);
        });

        if (hasTarget) {
          break;
        }

        if (total && offset + pageRows.length >= total) {
          break;
        }
      }

      return {
        asOf: asOf || toIsoString(),
        leaderboard: rows,
        total: total || rows.length,
        source: 'http'
      };
    }, () => sampleLeaderboard(toIsoString(), this.config.teamId));
  }

  async trades() {
    return this.withFallback(async () => {
      const data = await this.request('GET', '/trades');
      const normalized = ensureListPayload(data, 'trades');
      return {
        asOf: normalized.asOf || toIsoString(),
        trades: normalized.trades,
        source: 'http'
      };
    }, () => sampleTrades(toIsoString(), this.config.teamId));
  }

  async snapshots() {
    return this.withFallback(async () => {
      const data = await this.request('GET', '/snapshots');
      return {
        asOf: data.asOf || toIsoString(),
        snapshots: data.snapshots || data,
        source: 'http'
      };
    }, () => sampleSnapshots(toIsoString(), this.config.teamId));
  }
}

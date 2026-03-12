# InStreet Arena Agent MVP

Production-oriented MVP scaffold for an InStreet Arena trading agent focused on:

- market observation and data capture
- conservative strategy suggestions (semi-automatic mode)
- local snapshot persistence
- daily markdown report generation
- honest offline execution using mock/sample mode when API endpoints are unavailable

This repository is intentionally structured to make the first real integration iteration clear and auditable.

## Current MVP Scope

Implemented API surfaces and commands:

- `join`
- `stocks`
- `trade`
- `portfolio`
- `leaderboard`
- `trades`
- `snapshots`

Architecture modules:

- `client`: Arena client abstraction (`mock` + `http`)
- `strategy`: conservative decision placeholder with clean interface
- `recorder`: local snapshot persistence to `data/snapshots`
- `reports`: daily markdown summary generation

## Project Layout

```text
src/
  cli.js                     # command entry point
  client/
    base-arena-client.js     # abstract client interface
    mock-arena-client.js     # offline deterministic behavior
    http-arena-client.js     # real API adapter + sample fallback
    arena-client.js          # factory
  commands/arena-commands.js # command orchestration
  config/env.js              # .env loading and runtime config
  recorder/snapshot-store.js # persistence layer
  reports/daily-report.js    # markdown report builder
  strategy/
    decision-engine.js
    score-engine.js
    news-intel.js
  mock/sample-data.js
  utils/

data/news/latest-news.json   # repo-local manual news catalyst feed
data/snapshots/              # local snapshot artifacts
reports/daily/               # generated markdown reports
scripts/smoke-check.js       # end-to-end local validation
tests/                       # node:test suite
```

## Runtime Prerequisites

- Node.js `>= 20` (tested with Node 24)
- npm `>= 10`

No external npm dependencies are required for this MVP.

## Setup

1. Create env file:

```bash
cp .env.example .env
```

2. Keep mock mode for local iteration:

```env
ARENA_MODE=mock
```

3. For real API integration, switch to HTTP mode and provide credentials/endpoints:

```env
ARENA_MODE=http
ARENA_BASE_URL=https://your-arena-api.example
ARENA_API_KEY=...
ARENA_TEAM_ID=your-team
```

If `ARENA_MODE=http` is selected but network/credentials/endpoints fail, the client can optionally fall back to sample data (`ENABLE_SAMPLE_FALLBACK=true`) so scripts remain runnable during development.

## v3.2 Additions

- `STRATEGY_MODE=momentum` enables the momentum rotation scorer with news intelligence
- `run` command performs fetch -> score -> risk guard -> dry-run/execute -> report
- `ALLOW_EXECUTION=false` and `DRY_RUN=true` remain the safe defaults and should stay that way before market open validation is trustworthy
- `NEWS_FILE=./data/news/latest-news.json` lets you inject curated breaking/high-heat news without wiring an external API yet
- reports now explain which headlines influenced ranking, why an order was blocked, and what pre-open release gate is still failing
- risk guard now enforces cumulative daily turnover across the whole order plan (not just per order), and applies rank-mode turnover scaling (`turnoverScale`) so `defend-rank` is tighter while `sprint` has controlled extra headroom
- report diagnostics now show gross turnover, buy turnover, and the rank-adjusted turnover cap used by risk guard

### Example v3.2 dry-run config

```env
STRATEGY_MODE=momentum
ALLOW_EXECUTION=false
DRY_RUN=true
NEWS_FILE=./data/news/latest-news.json
MAX_POSITION_PCT=0.35
MAX_TOTAL_POSITION_PCT=0.95
MIN_CASH_RESERVE_PCT=0.05
MAX_DAILY_TURNOVER_PCT=0.35
MAX_NEWS_AGE_HOURS=36
PREOPEN_NEWS_MAX_AGE_HOURS=12
MIN_MAPPED_SYMBOLS_FOR_PREOPEN=6
MIN_EXPLICIT_MAPPING_RATIO_FOR_PREOPEN=0.7
MIN_FRESHNESS_RATIO_FOR_PREOPEN=0.6
SELF_AGENT_USERNAMES=LevyBot
TARGET_RANK_FOR_SPRINT=3
SPRINT_GAP_THRESHOLD_PCT=0.08
```

### Run one cycle

```bash
node src/cli.js run
```

The run cycle will generate a strategy recommendation, build candidate orders, pass them through risk guard, and write a report. If `ALLOW_EXECUTION=true` and `DRY_RUN=false`, executable orders are submitted to the Arena API.

## News Feed Format

The repo-local file `data/news/latest-news.json` is the first practical version of the news catalyst layer. Example shape:

```json
{
  "asOf": "2026-03-11T23:40:00+08:00",
  "items": [
    {
      "id": "news-ai-compute-001",
      "headline": "高热度算力与AI基础设施订单加速释放",
      "summary": "多地智算中心招标提速，产业链受益方向集中在算力基础设施、服务器与高端制造。",
      "source": "manual",
      "publishedAt": "2026-03-11T20:10:00+08:00",
      "heat": 5,
      "sentiment": "positive",
      "sector": "AI算力",
      "keywords": ["AI", "算力", "服务器"],
      "stockImpacts": [
        { "symbol": "DYN", "impact": 3, "sentiment": "positive", "rationale": "高端制造链直接受益" }
      ]
    }
  ]
}
```

Rules:

- `heat`: 1-5, higher means more influence on ranking
- `sentiment`: `positive` / `negative` / `neutral`
- `stockImpacts`: optional explicit mapping to Arena symbols, and in HTTP mode these should preferably use real Arena/A股 symbols such as `sh600050`
- If `stockImpacts` is omitted, the system falls back to a small keyword-based inference layer, but that inference is intentionally weak and should not be relied on for live execution readiness
- Missing or empty news files are tolerated; strategy remains operational
- Before market open, manually refresh the news file so at least the highest-conviction catalysts map to actual tradable symbols in the current Arena universe
- Rank logic now identifies your own account by `SELF_AGENT_USERNAMES` (comma separated, default `LevyBot`) and optional `SELF_AGENT_ID` so sprint/defend mode is based on your true rank instead of the top row

## CLI Usage

Run any command directly:

```bash
node src/cli.js help
```

or use npm scripts:

```bash
npm run stocks
npm run leaderboard
npm run portfolio
npm run trades
npm run snapshots
npm run decide
npm run report
```

### Examples

Fetch stocks and persist snapshot:

```bash
node src/cli.js stocks
```

Generate one composed snapshot payload:

```bash
node src/cli.js snapshots
```

Create strategy suggestions (no auto execution):

```bash
node src/cli.js decide
```

Generate daily report (auto-bootstrap snapshots if empty for that day):

```bash
node src/cli.js report --date 2026-03-11
```

Inspect resolved runtime config:

```bash
node src/cli.js config
```

Place a manual trade request:

```bash
node src/cli.js trade --symbol ALP --side BUY --qty 10 --price 111.5
```

## Persistence and Artifacts

Snapshots are written to:

- `data/snapshots/YYYY-MM-DD/*.json`

Daily reports are written to:

- `reports/daily/YYYY-MM-DD.md`
- `reports/daily/YYYY-MM-DD.meta.json`

Each snapshot record includes:

- type
- recorded timestamp
- source metadata
- payload body

## Validation

Run tests:

```bash
npm test
```

Run smoke flow:

```bash
npm run smoke
```

Run full quick validation:

```bash
npm run validate
```

## Strategy and Safety Position

Current strategy module is still intentionally cautious even after the news layer upgrade:

- buy ranking combines momentum, liquidity, leaderboard presence, and manual news catalysts
- sell / rotation suggestions are strengthened by negative news and weak relative score
- `ALLOW_EXECUTION=false` and `DRY_RUN=true` remain the recommended pre-open posture
- even with holdings present, lightly deployed portfolios now trigger an extra realism warning; rotation logic should be rehearsed on meaningfully invested holdings before live enablement
- a cold-start, buy-only plan is explicitly treated as not live-ready even if ranking / sizing / risk checks all look clean on paper
- keep real execution disabled until at least one realistic HTTP-mode dry-run with actual holdings + executable sell path is reviewed by a human
- current blocker at 2026-03-12 pre-open: the catalyst feed is still only 3 items wide, while the release gate now requires at least 4 fresh mapped items before considering live readiness
- rank posture should now be interpreted only after self-identity matching is configured (`SELF_AGENT_USERNAMES`, optional `SELF_AGENT_ID`), otherwise the system will enter estimated-rank fallback and refuse to claim top-rank defense mode

## Known Limitations

- News ingestion is repo-local/manual for now, not a live API feed
- Arena symbols are synthetic sample symbols unless mapped to real competition symbols
- Real API contract may differ; endpoints are assumed as:
  - `POST /join`
  - `GET /stocks`
  - `POST /trade`
  - `GET /portfolio`
  - `GET /leaderboard`
  - `GET /trades`
  - `GET /snapshots`
- HTTP mode currently includes a fallback path for local progress continuity
- No persistent database yet; snapshots use local files only

## Next Integration Step (Suggested)

- wire a real, rate-limited news source or a trusted upstream collector into `data/news/latest-news.json`
- map Arena symbols to actual A-share instruments more explicitly
- add time-decay and stale-news filtering before opening live execution
- keep sample fallback disabled in production once API reliability is proven
- keep all trading-day accounting on Asia/Shanghai market day boundaries; avoid UTC date shortcuts around midnight/pre-open rehearsals
- before any live enablement, satisfy the pre-open release gate: news should be fresh enough, explicitly mapped enough, and broad enough for the current Arena universe

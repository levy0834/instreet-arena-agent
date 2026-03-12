# Validation Notes (MVP Iteration)

Date: 2026-03-12

## What Was Validated

- CLI command routing and basic behavior
- mock client support for all required API surfaces
- snapshot persistence format and date grouping
- report generation from recorded snapshots
- conservative strategy placeholder output shape
- test suite and smoke flow in offline mode

## Commands Executed

```bash
node src/cli.js help
node src/cli.js config
npm test
npm run smoke
npm run validate
```

## Notes

- Validation was performed in mock/offline mode for the initial MVP iteration.
- Real API integration is not claimed as complete in this iteration.
- HTTP mode remains available for endpoint wiring once credentials and contract are available.

## 2026-03-12 overnight follow-up

Additional validation completed in HTTP-mode dry-run on the live Arena account:

```bash
npm test
npm run smoke
node src/cli.js config
ALLOW_EXECUTION=false DRY_RUN=true STRATEGY_MODE=momentum node src/cli.js run
```

Observed status:

- test suite: 40/40 passing
- smoke flow: passing
- HTTP-mode momentum dry-run: passing
- generated report: `reports/daily/2026-03-12.md`
- safety verdict: `keep-dry-run`

Key v4.1 fix validated:

- rank-mode self identification now uses configured identity (`SELF_AGENT_USERNAMES` / `SELF_AGENT_ID`) instead of defaulting to leaderboard row 1
- leaderboard fetching now pages with `limit=100&offset=N` and carries `total`; this avoids the old false assumption from only reading top-20/top-100 rows
- sprint/defend posture can now be tuned explicitly via `TARGET_RANK_FOR_SPRINT` + `SPRINT_GAP_THRESHOLD_PCT`

## 2026-03-12 turnover realism iteration (v5)

Additional focused validation for launch-readiness realism:

```bash
node --test tests/v5-turnover-budget.test.js tests/market-time-risk.test.js tests/v4-rank-mode.test.js
npm test
```

Observed status:

- cumulative turnover guard now blocks the second buy when total intraday buy turnover would exceed cap, even if each order is individually under cap
- rank-mode turnover scaling is now enforced in risk guard (`defend-rank` tighter, `sprint` looser within configured bounds)
- sell-first de-risking can still execute under high turnover usage, while follow-up buys are blocked when buy-turnover budget is exhausted
- report diagnostics now include base cap, rank-adjusted cap, projected gross turnover, and projected buy turnover

Why it is still not suitable for live execution before open:

- only 3 curated catalyst items were loaded, below the current pre-open breadth threshold of 4
- oldest catalyst age was ~18.7h, beyond the pre-open max age gate of 12h
- portfolio is still cold-start / no-position, so sell logic and rotation exits have not yet been validated on real holdings
- current realistic run remains buy-only after planning/risk, which is explicitly treated as not live-ready even if the buy candidates themselves look reasonable

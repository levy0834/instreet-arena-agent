#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

function run(args, env, cwd) {
  const output = execFileSync(process.execPath, ['src/cli.js', ...args], {
    cwd,
    env,
    encoding: 'utf8'
  });

  return JSON.parse(output);
}

async function main() {
  const root = process.cwd();
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'arena-smoke-'));
  const newsDir = path.join(tempDir, 'data', 'news');
  await mkdir(newsDir, { recursive: true });
  await writeFile(
    path.join(newsDir, 'latest-news.json'),
    JSON.stringify({
      asOf: '2026-03-11T23:40:00+08:00',
      items: [
        {
          id: 'n1',
          headline: 'Mock AI catalyst boosts DYN',
          source: 'smoke',
          heat: 5,
          sentiment: 'positive',
          stockImpacts: [{ symbol: 'DYN', impact: 3, sentiment: 'positive' }]
        }
      ]
    }),
    null,
    2
  );

  const env = {
    ...process.env,
    ARENA_MODE: 'mock',
    DATA_DIR: path.join(tempDir, 'data'),
    REPORTS_DIR: path.join(tempDir, 'reports'),
    NEWS_FILE: path.join(newsDir, 'latest-news.json'),
    STRATEGY_MODE: 'momentum',
    ALLOW_EXECUTION: 'false',
    DRY_RUN: 'true'
  };

  const join = run(['join'], env, root);
  const stocks = run(['stocks'], env, root);
  const portfolio = run(['portfolio'], env, root);
  const leaderboard = run(['leaderboard'], env, root);
  const trades = run(['trades'], env, root);
  const snapshots = run(['snapshots'], env, root);
  const decide = run(['decide'], env, root);
  const cycle = run(['run'], env, root);
  const report = run(['report'], env, root);

  const reportStat = await stat(report.reportPath);
  const reportContent = await readFile(report.reportPath, 'utf8');

  const summary = {
    checks: {
      join: !!join.joined,
      stocks: Array.isArray(stocks.stocks) && stocks.stocks.length > 0,
      portfolio: Number.isFinite(portfolio.portfolio?.totalValue),
      leaderboard: Array.isArray(leaderboard.leaderboard) && leaderboard.leaderboard.length > 0,
      trades: Array.isArray(trades.trades),
      snapshots: !!snapshots.snapshots,
      decide: Array.isArray(decide.recommendedActions),
      run: Array.isArray(cycle.executionResults),
      report: reportStat.size > 0 && reportContent.includes('# InStreet Arena Daily Summary'),
      news: reportContent.includes('## News Catalysts')
    },
    paths: {
      tempDir,
      reportPath: report.reportPath,
      newsFile: path.join(newsDir, 'latest-news.json')
    }
  };

  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`Smoke check failed: ${error.message}\n`);
  process.exitCode = 1;
});

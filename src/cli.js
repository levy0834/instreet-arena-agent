#!/usr/bin/env node
import { parseCliArgs, printJson } from './utils/cli.js';
import { loadConfig, publicConfig } from './config/env.js';
import { createArenaClient } from './client/arena-client.js';
import { SnapshotStore } from './recorder/snapshot-store.js';
import { ConservativeObservationStrategy, MomentumRotationStrategy } from './strategy/decision-engine.js';
import {
  runCycle,
  runDecide,
  runJoin,
  runLeaderboard,
  runPortfolio,
  runReport,
  runSnapshots,
  runStocks,
  runTrade,
  runTrades
} from './commands/arena-commands.js';

function usage() {
  return [
    'InStreet Arena Agent CLI',
    '',
    'Commands:',
    '  join [--team TEAM_ID]',
    '  stocks [--no-save]',
    '  leaderboard [--no-save]',
    '  portfolio [--no-save]',
    '  trades [--no-save]',
    '  trade --symbol ALP --side BUY --qty 10 [--price 100]',
    '  snapshots [--no-save]',
    '  decide [--no-save]',
    '  run',
    '  report [--date YYYY-MM-DD]',
    '  config',
    '  help'
  ].join('\n');
}

const handlers = {
  join: runJoin,
  stocks: runStocks,
  leaderboard: runLeaderboard,
  portfolio: runPortfolio,
  trades: runTrades,
  trade: runTrade,
  snapshots: runSnapshots,
  decide: runDecide,
  run: runCycle,
  report: runReport
};

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (parsed.command === 'help') {
    process.stdout.write(`${usage()}\n`);
    return;
  }

  const config = loadConfig();
  if (parsed.command === 'config') {
    printJson(publicConfig(config));
    return;
  }

  const handler = handlers[parsed.command];
  if (!handler) {
    process.stderr.write(`Unknown command: ${parsed.command}\n\n${usage()}\n`);
    process.exitCode = 1;
    return;
  }

  const client = createArenaClient(config);
  const store = new SnapshotStore(config.dataDir);
  const strategy =
    config.strategyMode === 'momentum' ? new MomentumRotationStrategy() : new ConservativeObservationStrategy();

  const response = await handler({
    ...parsed,
    config,
    client,
    store,
    strategy
  });

  printJson(response);
}

function isBrokenPipe(error) {
  return error && (error.code === 'EPIPE' || error.errno === -32);
}

// Prevent noisy crashes when consumers close stdout early (e.g. piping to head)
process.stdout.on('error', (error) => {
  if (isBrokenPipe(error)) {
    process.exitCode = 0;
    return;
  }
});

main().catch((error) => {
  if (isBrokenPipe(error)) {
    process.exitCode = 0;
    return;
  }
  process.stderr.write(`Error: ${error.message}\n`);
  process.exitCode = 1;
});

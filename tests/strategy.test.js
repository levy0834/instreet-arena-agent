import test from 'node:test';
import assert from 'node:assert/strict';

import { ConservativeObservationStrategy } from '../src/strategy/decision-engine.js';

test('ConservativeObservationStrategy suggests observation actions for weak movers', () => {
  const strategy = new ConservativeObservationStrategy({ maxNotionalPerIdea: 1000, maxIdeas: 2 });

  const decision = strategy.evaluate({
    stocks: [
      { symbol: 'AAA', price: 100, changePct: -2.4 },
      { symbol: 'BBB', price: 50, changePct: -3.1 },
      { symbol: 'CCC', price: 70, changePct: 0.5 }
    ],
    portfolio: { cash: 5000 }
  });

  assert.equal(decision.allowExecution, false);
  assert.equal(decision.strategy, 'conservative-observation-v1');
  assert.ok(decision.recommendedActions.length > 0);
  assert.ok(decision.recommendedActions.every((action) => ['PAPER_BUY', 'WATCH', 'HOLD'].includes(action.type)));
});

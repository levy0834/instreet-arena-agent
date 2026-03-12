import { HttpArenaClient } from './http-arena-client.js';
import { MockArenaClient } from './mock-arena-client.js';

export function createArenaClient(config) {
  if (config.mode === 'http') {
    return new HttpArenaClient(config);
  }

  return new MockArenaClient(config);
}

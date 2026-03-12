import { marketDateKey, normalizeDateInputToMarketDay } from './market-time.js';

export function toIsoString(date = new Date()) {
  return date.toISOString();
}

export function dateKey(date = new Date()) {
  return marketDateKey(date);
}

export function timestampKey(date = new Date()) {
  return toIsoString(date).replace(/[:.]/g, '-');
}

export function parseDateInput(value) {
  return normalizeDateInputToMarketDay(value);
}

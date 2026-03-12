const DEFAULT_TIME_ZONE = process.env.MARKET_TIME_ZONE || 'Asia/Shanghai';

export function marketDateParts(date = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const parts = formatter.formatToParts(date);
  const map = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return {
    year: map.year,
    month: map.month,
    day: map.day
  };
}

export function marketDateKey(date = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  const parts = marketDateParts(date, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function normalizeDateInputToMarketDay(value, timeZone = DEFAULT_TIME_ZONE) {
  if (!value) {
    return marketDateKey(new Date(), timeZone);
  }

  const matched = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!matched) {
    throw new Error(`Invalid date: ${value}. Expected YYYY-MM-DD.`);
  }

  return `${matched[1]}-${matched[2]}-${matched[3]}`;
}

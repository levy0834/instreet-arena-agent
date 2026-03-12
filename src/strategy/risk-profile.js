function asNumber(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return parsed;
}

export class RiskProfile {
  constructor(options = {}) {
    this.maxPositionPct = asNumber(options.maxPositionPct, 0.35);
    this.maxTotalPositionPct = asNumber(options.maxTotalPositionPct, 0.95);
    this.minCashReservePct = asNumber(options.minCashReservePct, 0.05);
    this.maxDailyTurnoverPct = asNumber(options.maxDailyTurnoverPct, 0.35);
    this.maxHoldings = asNumber(options.maxHoldings, 5);
    this.maxSectorExposurePct = asNumber(options.maxSectorExposurePct, 0.45);
    this.maxOrderPct = asNumber(options.maxOrderPct, Math.min(this.maxPositionPct, 0.25));
    this.cooldownMinutes = asNumber(options.cooldownMinutes, 30);
    this.allowExecution = options.allowExecution === true;
    this.dryRun = options.dryRun !== false;
  }
}

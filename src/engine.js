// Guardrailed paper-trading engine. Mandate limits are enforced here, not by the
// agent's discretion — the agent proposes, the engine disposes.
export const DEFAULT_MANDATE = {
  startingCash: 10_000,
  maxPositionPct: 0.20,     // max 20% of equity in one asset
  maxPositions: 4,
  entryThreshold: 0.18,     // min score to open
  exitThreshold: 0.02,      // exit when score falls below
  stopLossPct: -0.12,
  takeProfitPct: 0.35,
  drawdownBreakerPct: -0.15, // halt new entries beyond this portfolio drawdown
  cooldownTicks: 3,          // ticks before re-entering a sold asset
  feeBps: 25,                // simulated swap fee+slippage
};

export class PaperEngine {
  constructor(mandate = DEFAULT_MANDATE) {
    this.m = { ...mandate };
    this.cash = mandate.startingCash;
    this.positions = new Map(); // id -> {id,symbol,qty,entryPrice,entryTick}
    this.trades = [];
    this.equityCurve = [{ tick: 0, equity: this.cash }];
    this.tick = 0;
    this.cooldowns = new Map();
    this.halted = false;
    this.peakEquity = this.cash;
  }

  equity(prices) {
    let v = this.cash;
    for (const p of this.positions.values()) v += p.qty * (prices[p.id] ?? p.entryPrice);
    return v;
  }

  // scored: [{id,symbol,score,...}] ; prices: {id: price}
  step(scored, prices) {
    this.tick++;
    const actions = [];
    const eq = this.equity(prices);
    this.peakEquity = Math.max(this.peakEquity, eq);
    const dd = eq / this.peakEquity - 1;
    if (dd <= this.m.drawdownBreakerPct && !this.halted) {
      this.halted = true;
      actions.push({ type: 'HALT', reason: `drawdown breaker: portfolio ${(dd * 100).toFixed(1)}% from peak` });
    }
    if (this.halted && dd > this.m.drawdownBreakerPct / 2) { this.halted = false; actions.push({ type: 'RESUME', reason: 'drawdown recovered' }); }

    // Exits first: stop-loss / take-profit / score decay.
    for (const p of [...this.positions.values()]) {
      const price = prices[p.id]; if (!price) continue;
      const pnl = price / p.entryPrice - 1;
      const s = scored.find(x => x.id === p.id);
      let why = null;
      if (pnl <= this.m.stopLossPct) why = `stop-loss ${(pnl * 100).toFixed(1)}%`;
      else if (pnl >= this.m.takeProfitPct) why = `take-profit +${(pnl * 100).toFixed(1)}%`;
      else if (s && s.score < this.m.exitThreshold) why = `score decayed to ${s.score}`;
      if (why) actions.push(this.#sell(p, price, why));
    }
    // Entries: highest scores first, mandate-checked.
    if (!this.halted) {
      const ranked = [...scored].sort((a, b) => b.score - a.score);
      for (const c of ranked) {
        if (this.positions.size >= this.m.maxPositions) break;
        if (c.score < this.m.entryThreshold || this.positions.has(c.id)) continue;
        if ((this.cooldowns.get(c.id) ?? -1) > this.tick) continue;
        const price = prices[c.id]; if (!price) continue;
        const budget = Math.min(this.cash, this.equity(prices) * this.m.maxPositionPct);
        if (budget < 50) continue;
        actions.push(this.#buy(c, price, budget));
      }
    }
    this.equityCurve.push({ tick: this.tick, equity: +this.equity(prices).toFixed(2) });
    return actions;
  }

  #buy(c, price, budget) {
    const fee = budget * this.m.feeBps / 10_000;
    const qty = (budget - fee) / price;
    this.cash -= budget;
    this.positions.set(c.id, { id: c.id, symbol: c.symbol, qty, entryPrice: price, entryTick: this.tick });
    const t = { tick: this.tick, side: 'BUY', id: c.id, symbol: c.symbol, price, qty: +qty.toFixed(6), usd: +budget.toFixed(2), reason: `score ${c.score} ≥ ${this.m.entryThreshold}` };
    this.trades.push(t); return t;
  }

  #sell(p, price, why) {
    const gross = p.qty * price, fee = gross * this.m.feeBps / 10_000;
    this.cash += gross - fee;
    this.positions.delete(p.id);
    this.cooldowns.set(p.id, this.tick + this.m.cooldownTicks);
    const t = { tick: this.tick, side: 'SELL', id: p.id, symbol: p.symbol, price, qty: +p.qty.toFixed(6), usd: +(gross - fee).toFixed(2), pnlPct: +((price / p.entryPrice - 1) * 100).toFixed(2), reason: why };
    this.trades.push(t); return t;
  }

  snapshot(prices) {
    return {
      tick: this.tick, cash: +this.cash.toFixed(2), equity: +this.equity(prices).toFixed(2),
      halted: this.halted,
      positions: [...this.positions.values()].map(p => ({ ...p, qty: +p.qty.toFixed(6), pnlPct: prices[p.id] ? +((prices[p.id] / p.entryPrice - 1) * 100).toFixed(2) : null })),
      trades: this.trades.slice(-50), equityCurve: this.equityCurve,
    };
  }
}

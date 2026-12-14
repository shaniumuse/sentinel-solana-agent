// Sentinel agent: plan-and-execute loop with a reflection pass.
// Plan  -> choose universe & data to fetch this cycle
// Execute -> observe (CoinGecko + Solana RPC), score, act via guardrailed engine
// Reflect -> review recent outcomes, tune thresholds within mandate bounds
import { CoinGecko } from './coingecko.js';
import { solana } from './solana.js';
import { scoreCoin, chartStats } from './scoring.js';
import { PaperEngine, DEFAULT_MANDATE } from './engine.js';

export class Sentinel {
  constructor({ cg = new CoinGecko(), mandate = DEFAULT_MANDATE, universeSize = 12 } = {}) {
    this.cg = cg; this.engine = new PaperEngine(mandate);
    this.universeSize = universeSize;
    this.log = []; this.lastScores = []; this.lastMarkets = []; this.lastPrices = {};
    this.enrichment = {}; this.cycle = 0; this.thresholdBias = 0;
  }

  #note(kind, msg, data = {}) {
    const e = { at: new Date().toISOString(), cycle: this.cycle, kind, msg, ...data };
    this.log.push(e); if (this.log.length > 300) this.log.shift();
    return e;
  }

  async runCycle() {
    this.cycle++;
    // PLAN
    this.#note('plan', `Cycle ${this.cycle}: fetch Solana markets via ${this.cg.sourceLabel}, score top ${this.universeSize} by volume, enrich top candidates on-chain, then act within mandate.`);
    // OBSERVE
    const markets = await this.cg.solanaMarkets(50);
    this.lastMarkets = markets;
    const universe = markets.slice(0, this.universeSize);
    const prices = {}; for (const m of markets) prices[m.id] = m.current_price;
    this.lastPrices = prices;
    // SCORE (fetch charts only for the top few to respect rate limits)
    const scored = [];
    for (const m of universe) {
      let stats;
      try {
        const ch = await this.cg.marketChart(m.id, 30); stats = chartStats(ch.prices);
        // GeckoTerminal rows have no 7d field: derive it from chart history.
        if (m.price_change_percentage_7d_in_currency == null && ch.prices?.length > 1) {
          const last = ch.prices[ch.prices.length - 1];
          const target = last[0] - 7 * 86_400_000;
          const ref = [...ch.prices].reverse().find(p => p[0] <= target) || ch.prices[0];
          if (ref[1] > 0) m.price_change_percentage_7d_in_currency = +((last[1] / ref[1] - 1) * 100).toFixed(2);
        }
      }
      catch { stats = chartStats(null); }
      scored.push({ ...scoreCoin(m, stats), stats });
    }
    scored.sort((a, b) => b.score - a.score);
    this.lastScores = scored;
    for (const s of scored.slice(0, 5)) this.#note('score', `${s.symbol.toUpperCase()} score ${s.score}`, { reasons: s.reasons });
    // ENRICH top 3 with Solana on-chain data
    for (const s of scored.slice(0, 3)) {
      try {
        const detail = await this.cg.coin(s.id);
        const mint = detail?.platforms?.solana;
        if (mint) { this.enrichment[s.id] = await solana.enrichMint(mint); this.#note('chain', `${s.symbol.toUpperCase()} mint ${mint.slice(0, 8)}… supply ${this.enrichment[s.id]?.supply ?? 'n/a'}`); }
      } catch (e) { this.#note('warn', `enrichment failed for ${s.id}: ${e.message}`); }
    }
    // ACT (engine enforces mandate; threshold bias from reflection is bounded)
    const eff = scored.map(s => ({ ...s, score: +(s.score + this.thresholdBias).toFixed(4) }));
    const actions = this.engine.step(eff, prices);
    for (const a of actions) this.#note('action', `${a.type || a.side} ${a.symbol || ''} ${a.reason || ''}`.trim(), { action: a });
    if (!actions.length) this.#note('action', 'No trades: no candidate cleared the mandate this cycle.');
    // REFLECT every 3 cycles
    if (this.cycle % 3 === 0) this.reflect();
    return this.state();
  }

  reflect() {
    const sells = this.engine.trades.filter(t => t.side === 'SELL');
    if (!sells.length) { this.#note('reflect', 'No closed trades yet; keeping thresholds.'); return; }
    const wins = sells.filter(t => t.pnlPct > 0).length;
    const winRate = wins / sells.length;
    const before = this.thresholdBias;
    // Bounded self-tuning: raise the bar after losses, relax slightly after wins.
    if (winRate < 0.4) this.thresholdBias = Math.min(0.05, this.thresholdBias + 0.01);
    else if (winRate > 0.6) this.thresholdBias = Math.max(-0.03, this.thresholdBias - 0.01);
    this.#note('reflect', `Closed trades ${sells.length}, win rate ${(winRate * 100).toFixed(0)}%. Threshold bias ${before.toFixed(2)} → ${this.thresholdBias.toFixed(2)} (bounded ±, mandate unchanged).`);
  }

  state() {
    return {
      demoMode: this.cg.demoMode, dataSource: this.cg.source, sourceLabel: this.cg.sourceLabel,
      live: !this.cg.demoMode, cycle: this.cycle, thresholdBias: this.thresholdBias,
      mandate: this.engine.m, portfolio: this.engine.snapshot(this.lastPrices),
      scores: this.lastScores, markets: this.lastMarkets.slice(0, 20),
      enrichment: this.enrichment, log: this.log.slice(-80),
    };
  }
}

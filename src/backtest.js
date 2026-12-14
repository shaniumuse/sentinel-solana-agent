// Backtest: replay CoinGecko market_chart history through the same scoring+engine
// used live, so results are comparable to the live agent's behavior.
import { chartStats, scoreCoin } from './scoring.js';
import { PaperEngine, DEFAULT_MANDATE } from './engine.js';

export function runBacktest(seriesById, marketMeta, mandate = DEFAULT_MANDATE) {
  // seriesById: {id: [[ts,price],...]} ; marketMeta: {id: marketsRow}
  const ids = Object.keys(seriesById);
  const len = Math.min(...ids.map(id => seriesById[id].length));
  const engine = new PaperEngine(mandate);
  for (let i = 10; i < len; i++) {
    const prices = {}, scored = [];
    for (const id of ids) {
      const window = seriesById[id].slice(0, i + 1);
      const price = window[window.length - 1][1];
      prices[id] = price;
      const meta = { ...marketMeta[id], current_price: price,
        price_change_percentage_24h_in_currency: (price / seriesById[id][Math.max(0, i - 1)][1] - 1) * 100,
        price_change_percentage_7d_in_currency: (price / seriesById[id][Math.max(0, i - 7)][1] - 1) * 100 };
      scored.push(scoreCoin(meta, chartStats(window.slice(-30))));
    }
    engine.step(scored, prices);
  }
  const finalPrices = {}; for (const id of ids) finalPrices[id] = seriesById[id][len - 1][1];
  const snap = engine.snapshot(finalPrices);
  const sells = engine.trades.filter(t => t.side === 'SELL');
  return {
    startEquity: mandate.startingCash, endEquity: snap.equity,
    returnPct: +((snap.equity / mandate.startingCash - 1) * 100).toFixed(2),
    trades: engine.trades.length, closedTrades: sells.length,
    winRate: sells.length ? +(sells.filter(t => t.pnlPct > 0).length / sells.length * 100).toFixed(1) : null,
    equityCurve: snap.equityCurve, tradeLog: engine.trades,
  };
}

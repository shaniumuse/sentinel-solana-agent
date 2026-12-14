// Backtest: replay price history (CoinGecko market_chart or GeckoTerminal
// OHLCV) through the same scoring+engine used live, so results are
// comparable to the live agent's behavior. Series may have different lengths
// (young onchain pools): each asset joins when its history starts, and
// momentum lookbacks are computed by timestamp, not by index.
import { chartStats, scoreCoin } from './scoring.js';
import { PaperEngine, DEFAULT_MANDATE } from './engine.js';

function priceAtOrBefore(series, ts) {
  let p = series[0]?.[1];
  for (const [t, v] of series) { if (t <= ts) p = v; else break; }
  return p;
}

export function runBacktest(seriesById, marketMeta, mandate = DEFAULT_MANDATE) {
  // seriesById: {id: [[ts,price],...]} ; marketMeta: {id: marketsRow}
  const ids = Object.keys(seriesById).filter(id => seriesById[id]?.length > 2);
  const len = Math.max(...ids.map(id => seriesById[id].length));
  const engine = new PaperEngine(mandate);
  const lastPrices = {};
  for (let i = 10; i < len; i++) {
    const prices = { ...lastPrices }, scored = [];
    for (const id of ids) {
      const series = seriesById[id];
      if (i >= series.length) continue; // asset not yet live at this step
      const window = series.slice(0, i + 1);
      const [ts, price] = window[window.length - 1];
      prices[id] = price; lastPrices[id] = price;
      const p24 = priceAtOrBefore(window, ts - 86_400_000);
      const p7 = priceAtOrBefore(window, ts - 7 * 86_400_000);
      const meta = { ...marketMeta[id], current_price: price,
        price_change_percentage_24h_in_currency: p24 > 0 ? (price / p24 - 1) * 100 : 0,
        price_change_percentage_7d_in_currency: p7 > 0 ? (price / p7 - 1) * 100 : 0 };
      scored.push(scoreCoin(meta, chartStats(window.slice(-30))));
    }
    if (scored.length) engine.step(scored, prices);
  }
  const snap = engine.snapshot(lastPrices);
  const sells = engine.trades.filter(t => t.side === 'SELL');
  return {
    startEquity: mandate.startingCash, endEquity: snap.equity,
    returnPct: +((snap.equity / mandate.startingCash - 1) * 100).toFixed(2),
    trades: engine.trades.length, closedTrades: sells.length,
    winRate: sells.length ? +(sells.filter(t => t.pnlPct > 0).length / sells.length * 100).toFixed(1) : null,
    equityCurve: snap.equityCurve, tradeLog: engine.trades,
  };
}

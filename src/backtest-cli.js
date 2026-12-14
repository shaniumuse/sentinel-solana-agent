import { CoinGecko } from './coingecko.js';
import { runBacktest } from './backtest.js';
const cg = new CoinGecko();
const gtMode = cg.source === 'geckoterminal';
const markets = gtMode ? await cg.solanaMarkets(20) : [];
const ids = gtMode
  ? markets.slice(0, 5).map(m => m.id)
  : ['solana', 'jupiter-exchange-solana', 'raydium', 'orca', 'jito-governance-token'];
const series = {}, meta = {};
for (const id of ids) {
  const ch = await cg.marketChart(id, 90);
  series[id] = gtMode ? ch.prices : ch.prices.filter((_, i) => i % 6 === 0);
  meta[id] = markets.find(m => m.id === id) || { id, symbol: id.slice(0, 4), market_cap: 1e9, total_volume: 5e7 };
}
const r = runBacktest(series, meta);
console.log(JSON.stringify({ source: cg.sourceLabel, ...r, equityCurve: undefined, tradeLog: undefined }, null, 2));

import { CoinGecko } from './coingecko.js';
import { runBacktest } from './backtest.js';
const cg = new CoinGecko();
const ids = ['solana', 'jupiter-exchange-solana', 'raydium', 'orca', 'jito-governance-token'];
const series = {}, meta = {};
for (const id of ids) {
  const ch = await cg.marketChart(id, 90);
  series[id] = ch.prices.filter((_, i) => i % 6 === 0);
  meta[id] = { id, symbol: id.slice(0, 4), market_cap: 1e9, total_volume: 5e7 };
}
const r = runBacktest(series, meta);
console.log(JSON.stringify({ ...r, equityCurve: undefined, tradeLog: undefined }, null, 2));

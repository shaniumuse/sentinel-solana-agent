// Transparent candidate scoring. Every component is explainable and logged.
// Inputs come from CoinGecko /coins/markets rows (+ optional market_chart stats).
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export function chartStats(prices) {
  // prices: [[ts, price], ...]
  if (!prices || prices.length < 3) return { volatility: 0, drawdown: 0, trend: 0 };
  const ps = prices.map(p => p[1]);
  const rets = [];
  for (let i = 1; i < ps.length; i++) rets.push(Math.log(ps[i] / ps[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vol = Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length);
  let peak = ps[0], dd = 0;
  for (const p of ps) { peak = Math.max(peak, p); dd = Math.min(dd, p / peak - 1); }
  const trend = ps[ps.length - 1] / ps[0] - 1;
  return { volatility: vol, drawdown: dd, trend };
}

export function scoreCoin(m, stats = { volatility: 0.02, drawdown: -0.05, trend: 0 }) {
  const reasons = [];
  // Momentum: blend of 24h and 7d change, saturated.
  const mom = clamp(((m.price_change_percentage_24h_in_currency ?? 0) * 0.6 +
                     (m.price_change_percentage_7d_in_currency ?? 0) * 0.4) / 40, -1, 1);
  reasons.push(`momentum ${mom.toFixed(2)} (24h ${pct(m.price_change_percentage_24h_in_currency)}, 7d ${pct(m.price_change_percentage_7d_in_currency)})`);
  // Liquidity: 24h volume relative to market cap (turnover), log-scaled.
  const turnover = m.market_cap > 0 ? m.total_volume / m.market_cap : 0;
  const liq = clamp(Math.log10(turnover * 100 + 1) / 1.6, 0, 1);
  reasons.push(`liquidity ${liq.toFixed(2)} (turnover ${(turnover * 100).toFixed(1)}%)`);
  // Risk: penalize volatility and deep drawdowns.
  const riskPenalty = clamp(stats.volatility * 6 + Math.abs(stats.drawdown) * 1.2, 0, 1);
  reasons.push(`risk penalty ${riskPenalty.toFixed(2)} (vol ${(stats.volatility * 100).toFixed(1)}%, maxDD ${(stats.drawdown * 100).toFixed(1)}%)`);
  // Size sanity: prefer established caps over micro-caps.
  const size = clamp((Math.log10((m.market_cap || 1) ) - 5) / 4, 0, 1);
  reasons.push(`size ${size.toFixed(2)} (mcap $${fmt(m.market_cap)})`);

  const score = 0.40 * mom + 0.25 * liq + 0.15 * size - 0.35 * riskPenalty;
  return { id: m.id, symbol: m.symbol, score: +score.toFixed(4),
           components: { momentum: +mom.toFixed(3), liquidity: +liq.toFixed(3), size: +size.toFixed(3), riskPenalty: +riskPenalty.toFixed(3) },
           reasons };
}

const pct = v => v == null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const fmt = v => !v ? 'n/a' : v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${(v / 1e3).toFixed(0)}K`;

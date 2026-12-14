import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreCoin, chartStats } from '../src/scoring.js';

test('strong momentum + liquidity scores higher than weak', () => {
  const strong = { id: 'a', symbol: 'a', market_cap: 5e9, total_volume: 8e8, price_change_percentage_24h_in_currency: 18, price_change_percentage_7d_in_currency: 30 };
  const weak = { id: 'b', symbol: 'b', market_cap: 2e7, total_volume: 2e5, price_change_percentage_24h_in_currency: -8, price_change_percentage_7d_in_currency: -20 };
  assert.ok(scoreCoin(strong).score > scoreCoin(weak).score);
});

test('high volatility is penalized', () => {
  const m = { id: 'a', symbol: 'a', market_cap: 5e9, total_volume: 8e8, price_change_percentage_24h_in_currency: 10, price_change_percentage_7d_in_currency: 10 };
  const calm = scoreCoin(m, { volatility: 0.01, drawdown: -0.02, trend: 0.1 });
  const wild = scoreCoin(m, { volatility: 0.15, drawdown: -0.5, trend: 0.1 });
  assert.ok(calm.score > wild.score);
});

test('chartStats computes drawdown and trend', () => {
  const s = chartStats([[0, 100], [1, 120], [2, 60], [3, 90]]);
  assert.ok(s.drawdown <= -0.49 && s.drawdown >= -0.51);
  assert.ok(Math.abs(s.trend - -0.1) < 1e-9);
});

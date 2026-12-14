import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PaperEngine, DEFAULT_MANDATE } from '../src/engine.js';
import { runBacktest } from '../src/backtest.js';

test('engine buys above threshold and respects position cap', () => {
  const e = new PaperEngine();
  const scored = [{ id: 'sol', symbol: 'sol', score: 0.5 }, { id: 'jup', symbol: 'jup', score: 0.4 }];
  const actions = e.step(scored, { sol: 100, jup: 1 });
  assert.equal(actions.filter(a => a.side === 'BUY').length, 2);
  assert.ok(e.cash >= 10000 * (1 - 2 * DEFAULT_MANDATE.maxPositionPct) - 1);
});

test('stop-loss exits and cooldown blocks re-entry', () => {
  const e = new PaperEngine();
  e.step([{ id: 'sol', symbol: 'sol', score: 0.5 }], { sol: 100 });
  const a2 = e.step([{ id: 'sol', symbol: 'sol', score: 0.5 }], { sol: 80 }); // -20% < stop-loss
  assert.ok(a2.some(a => a.side === 'SELL'));
  const a3 = e.step([{ id: 'sol', symbol: 'sol', score: 0.9 }], { sol: 80 });
  assert.ok(!a3.some(a => a.side === 'BUY'), 'cooldown should block re-entry');
});

test('drawdown breaker halts new entries', () => {
  const e = new PaperEngine({ ...DEFAULT_MANDATE, stopLossPct: -0.9 });
  e.step([{ id: 'sol', symbol: 'sol', score: 0.5 }], { sol: 100 });
  const a = e.step([{ id: 'jup', symbol: 'jup', score: 0.9 }], { sol: 10, jup: 1 });
  assert.ok(e.halted);
  assert.ok(!a.some(x => x.side === 'BUY'));
});

test('backtest runs end-to-end on synthetic series', () => {
  const series = { sol: Array.from({ length: 60 }, (_, i) => [i, 100 * Math.exp(i * 0.01)]),
                   jup: Array.from({ length: 60 }, (_, i) => [i, 1 * Math.exp(-i * 0.005)]) };
  const meta = { sol: { id: 'sol', symbol: 'sol', market_cap: 1e10, total_volume: 1e9 },
                 jup: { id: 'jup', symbol: 'jup', market_cap: 1e9, total_volume: 1e8 } };
  const r = runBacktest(series, meta);
  assert.ok(r.endEquity > 0 && r.trades >= 1);
});

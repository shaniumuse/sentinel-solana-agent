import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GeckoTerminal, normalizePool, ohlcvToPrices } from '../src/geckoterminal.js';
import { CoinGecko } from '../src/coingecko.js';

const pool = (over = {}) => ({
  id: 'solana_POOL1', type: 'pool',
  attributes: {
    address: 'POOL1', name: 'AAA / SOL', base_token_price_usd: '0.5',
    market_cap_usd: null, fdv_usd: '2000000', reserve_in_usd: '150000',
    price_change_percentage: { h1: '3.5', h24: '-12.25' },
    volume_usd: { h24: '400000' }, transactions: { h24: { buys: 10, sells: 8 } },
    pool_created_at: '2026-12-01T00:00:00Z', ...over,
  },
  relationships: {
    base_token: { data: { id: 'solana_MINT1', type: 'token' } },
    dex: { data: { id: 'raydium', type: 'dex' } },
  },
});
const tokens = { solana_MINT1: { type: 'token', attributes: { address: 'MINT1', name: 'Alpha', symbol: 'AAA', coingecko_coin_id: null } } };

test('normalizePool maps GeckoTerminal pool to a CoinGecko-style market row', () => {
  const m = normalizePool(pool(), tokens);
  assert.equal(m.id, 'gt-MINT1');
  assert.equal(m.symbol, 'aaa');
  assert.equal(m.current_price, 0.5);
  assert.equal(m.market_cap, 2_000_000); // fdv fallback when market_cap_usd is null
  assert.equal(m.total_volume, 400_000);
  assert.equal(m.price_change_percentage_24h_in_currency, -12.25);
  assert.equal(m.mint, 'MINT1');
  assert.equal(m.pool_address, 'POOL1');
  assert.equal(m.reserve_usd, 150_000);
  assert.equal(m.source, 'geckoterminal');
});

test('ohlcvToPrices converts newest-first OHLCV to ascending [tsMs, close]', () => {
  const out = ohlcvToPrices([[2000, 1, 2, 0.5, 1.5, 10], [1000, 0.9, 1.1, 0.8, 1.0, 5], [3000, 1.5, 1.6, 1.4, null, 0]]);
  assert.deepEqual(out, [[1_000_000, 1.0], [2_000_000, 1.5]]);
});

function mockFetch(routes) {
  return async (url) => {
    const u = String(url);
    for (const [needle, body] of Object.entries(routes)) {
      if (u.includes(needle)) return { ok: true, status: 200, json: async () => body };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('GeckoTerminal trendingPools dedupes by mint and caches lookups', async () => {
  const dup = pool({ address: 'POOL2', volume_usd: { h24: '1000' } });
  dup.id = 'solana_POOL2';
  const gt = new GeckoTerminal({
    fetchImpl: mockFetch({
      trending_pools: { data: [pool(), dup], included: [{ id: 'solana_MINT1', ...tokens.solana_MINT1 }] },
    }),
  });
  gt.minGapMs = 0;
  const rows = await gt.trendingPools(10);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pool_address, 'POOL1'); // highest-volume pool kept
});

test('GeckoTerminal marketChart + coin resolve through the pool map', async () => {
  const gt = new GeckoTerminal({
    fetchImpl: mockFetch({
      trending_pools: { data: [pool()], included: [{ id: 'solana_MINT1', ...tokens.solana_MINT1 }] },
      '/ohlcv/day': { data: { attributes: { ohlcv_list: [[2000, 1, 2, 0.5, 1.5, 10], [1000, 0.9, 1.1, 0.8, 1.0, 5]] } } },
      '/ohlcv/hour': { data: { attributes: { ohlcv_list: [[2000, 1, 2, 0.5, 1.5, 10], [1000, 0.9, 1.1, 0.8, 1.0, 5]] } } },
      '/tokens/MINT1/info': { data: { attributes: { symbol: 'AAA', name: 'Alpha', gt_score: 80, holders: { count: 42 } } } },
    }),
  });
  gt.minGapMs = 0;
  const ch = await gt.marketChart('gt-MINT1', 30);
  assert.deepEqual(ch.prices, [[1_000_000, 1.0], [2_000_000, 1.5]]);
  const coin = await gt.coin('gt-MINT1');
  assert.equal(coin.platforms.solana, 'MINT1');
  assert.equal(coin.holders, 42);
});

test('CoinGecko client without a key runs LIVE via GeckoTerminal', async () => {
  const gt = new GeckoTerminal({
    fetchImpl: mockFetch({ trending_pools: { data: [pool()], included: [{ id: 'solana_MINT1', ...tokens.solana_MINT1 }] } }),
  });
  gt.minGapMs = 0;
  const cg = new CoinGecko('', { geckoTerminal: gt });
  assert.equal(cg.source, 'geckoterminal');
  const rows = await cg.solanaMarkets(10);
  assert.equal(rows[0].symbol, 'aaa');
  assert.equal(cg.demoMode, false);
  assert.match(cg.sourceLabel, /LIVE · GeckoTerminal/);
});

test('CoinGecko client falls back to DEMO sample only when GeckoTerminal fails', async () => {
  const gt = new GeckoTerminal({ fetchImpl: async () => { throw new Error('down'); } });
  gt.minGapMs = 0;
  const cg = new CoinGecko('', { geckoTerminal: gt });
  const rows = await cg.solanaMarkets(10);
  assert.ok(rows.length > 0); // bundled sample markets
  assert.equal(cg.demoMode, true);
  assert.match(cg.sourceLabel, /DEMO MODE/);
});

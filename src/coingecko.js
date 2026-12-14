// Market-data client with two live paths:
//  1. COINGECKO_API_KEY set  -> CoinGecko API (demo/pro) via x-cg-demo-api-key
//  2. No key                 -> GeckoTerminal public API (CoinGecko's onchain
//                               DEX API, keyless) for live Solana pool data
// Bundled sample data (DEMO MODE) is only a last-resort fallback if the live
// source is unreachable, so the agent loop never crashes.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GeckoTerminal } from './geckoterminal.js';

const BASE = 'https://api.coingecko.com/api/v3';
const here = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(readFileSync(join(here, '..', 'data', 'sample.json'), 'utf8'));

export class CoinGecko {
  constructor(apiKey = process.env.COINGECKO_API_KEY || '', { geckoTerminal = new GeckoTerminal(), fetchImpl = fetch } = {}) {
    this.apiKey = apiKey;
    this.gt = geckoTerminal;
    this.fetchImpl = fetchImpl;
    this.source = apiKey ? 'coingecko' : 'geckoterminal';
    this.demoMode = false;
    this.cache = new Map(); // path -> {at, data}
    this.ttlMs = 60_000;
    this.lastCallAt = 0;
    this.minGapMs = 2_200; // demo plan ~30 calls/min; stay well under
  }

  get sourceLabel() {
    if (this.demoMode) return 'DEMO MODE · sample data (live source unreachable)';
    return this.source === 'coingecko'
      ? 'LIVE · CoinGecko API'
      : 'LIVE · GeckoTerminal (CoinGecko onchain API, no key)';
  }

  async #get(path, params = {}) {
    const key = path + JSON.stringify(params);
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.data;
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) {
      if (k.startsWith('__')) continue;
      url.searchParams.set(k, v);
    }
    let lastErr;
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = Math.max(0, this.minGapMs - (Date.now() - this.lastCallAt));
      if (wait) await new Promise(r => setTimeout(r, wait));
      this.lastCallAt = Date.now();
      try {
        const res = await this.fetchImpl(url, { headers: { 'x-cg-demo-api-key': this.apiKey, accept: 'application/json' } });
        if (res.status === 429) { await new Promise(r => setTimeout(r, 2 ** attempt * 3000)); continue; }
        if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${path}`);
        const data = await res.json();
        this.cache.set(key, { at: Date.now(), data });
        return data;
      } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 2 ** attempt * 1000)); }
    }
    // Degrade gracefully to sample data instead of crashing the agent loop.
    console.warn(`[coingecko] falling back to sample for ${path}: ${lastErr?.message}`);
    this.demoMode = true;
    return this.#sampleFor(path, params);
  }

  #sampleFor(path, params) {
    if (path === '/search/trending') return sample.trending;
    if (path === '/coins/markets') return sample.markets;
    if (path.startsWith('/coins/') && path.endsWith('/market_chart')) return sample.charts[params.__id] || sample.charts.solana;
    if (path.startsWith('/coins/')) return sample.coins[params.__id] || sample.coins.solana;
    return {};
  }

  async #viaGt(fn, fallbackPath, fallbackParams = {}) {
    try {
      const out = await fn();
      this.demoMode = false;
      return out;
    } catch (e) {
      console.warn(`[geckoterminal] falling back to sample: ${e.message}`);
      this.demoMode = true;
      return this.#sampleFor(fallbackPath, fallbackParams);
    }
  }

  trending() {
    if (this.source === 'geckoterminal') return this.#viaGt(() => this.gt.trending(), '/search/trending');
    return this.#get('/search/trending');
  }

  solanaMarkets(perPage = 50) {
    if (this.source === 'geckoterminal') return this.#viaGt(() => this.gt.trendingPools(perPage), '/coins/markets');
    return this.#get('/coins/markets', {
      vs_currency: 'usd', category: 'solana-ecosystem', order: 'volume_desc',
      per_page: perPage, page: 1, price_change_percentage: '1h,24h,7d', sparkline: false,
    });
  }

  coin(id) {
    if (this.source === 'geckoterminal') return this.#viaGt(() => this.gt.coin(id), `/coins/${id}`, { __id: id });
    return this.#get(`/coins/${id}`, { localization: false, tickers: false, market_data: false, community_data: false, developer_data: false, __id: id });
  }

  marketChart(id, days = 30) {
    if (this.source === 'geckoterminal') return this.#viaGt(() => this.gt.marketChart(id, days), `/coins/${id}/market_chart`, { __id: id });
    return this.#get(`/coins/${id}/market_chart`, { vs_currency: 'usd', days, __id: id });
  }
}

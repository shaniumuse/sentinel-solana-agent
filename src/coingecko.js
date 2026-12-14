// CoinGecko API client: caching + exponential backoff for demo-plan rate limits.
// Falls back to bundled sample data (DEMO MODE) when no API key is configured.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = 'https://api.coingecko.com/api/v3';
const here = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(readFileSync(join(here, '..', 'data', 'sample.json'), 'utf8'));

export class CoinGecko {
  constructor(apiKey = process.env.COINGECKO_API_KEY || '') {
    this.apiKey = apiKey;
    this.demoMode = !apiKey;
    this.cache = new Map(); // path -> {at, data}
    this.ttlMs = 60_000;
    this.lastCallAt = 0;
    this.minGapMs = 2_200; // demo plan ~30 calls/min; stay well under
  }

  async #get(path, params = {}) {
    if (this.demoMode) return this.#sampleFor(path, params);
    const key = path + JSON.stringify(params);
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.data;
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let lastErr;
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = Math.max(0, this.minGapMs - (Date.now() - this.lastCallAt));
      if (wait) await new Promise(r => setTimeout(r, wait));
      this.lastCallAt = Date.now();
      try {
        const res = await fetch(url, { headers: { 'x-cg-demo-api-key': this.apiKey, accept: 'application/json' } });
        if (res.status === 429) { await new Promise(r => setTimeout(r, 2 ** attempt * 3000)); continue; }
        if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${path}`);
        const data = await res.json();
        this.cache.set(key, { at: Date.now(), data });
        return data;
      } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 2 ** attempt * 1000)); }
    }
    // Degrade gracefully to sample data instead of crashing the agent loop.
    console.warn(`[coingecko] falling back to sample for ${path}: ${lastErr?.message}`);
    return this.#sampleFor(path, params);
  }

  #sampleFor(path, params) {
    if (path === '/search/trending') return sample.trending;
    if (path === '/coins/markets') return sample.markets;
    if (path.startsWith('/coins/') && path.endsWith('/market_chart')) return sample.charts[params.__id] || sample.charts.solana;
    if (path.startsWith('/coins/')) return sample.coins[params.__id] || sample.coins.solana;
    return {};
  }

  trending() { return this.#get('/search/trending'); }

  solanaMarkets(perPage = 50) {
    return this.#get('/coins/markets', {
      vs_currency: 'usd', category: 'solana-ecosystem', order: 'volume_desc',
      per_page: perPage, page: 1, price_change_percentage: '1h,24h,7d', sparkline: false,
    });
  }

  coin(id) { return this.#get(`/coins/${id}`, { localization: false, tickers: false, market_data: false, community_data: false, developer_data: false, __id: id }); }

  marketChart(id, days = 30) { return this.#get(`/coins/${id}/market_chart`, { vs_currency: 'usd', days, __id: id }); }
}

// GeckoTerminal client — CoinGecko's onchain DEX API (keyless public tier).
// Used as Sentinel's live data source when no CoinGecko demo key is configured.
// Docs: https://www.geckoterminal.com/dex-api
const BASE = 'https://api.geckoterminal.com/api/v2';
const num = v => (v == null || v === '' ? null : Number(v));

export function normalizePool(pool, tokensById = {}) {
  const a = pool?.attributes || {};
  const baseRel = pool?.relationships?.base_token?.data;
  const base = tokensById[baseRel?.id]?.attributes || {};
  const mint = base.address || (baseRel?.id || '').replace(/^solana_/, '') || null;
  const mcap = num(a.market_cap_usd) ?? num(a.fdv_usd);
  return {
    id: base.coingecko_coin_id || `gt-${mint}`,
    symbol: (base.symbol || (a.name || '').split('/')[0].trim() || 'unknown').toLowerCase(),
    name: base.name || (a.name || '').split('/')[0].trim(),
    current_price: num(a.base_token_price_usd),
    market_cap: mcap,
    total_volume: num(a.volume_usd?.h24) ?? 0,
    price_change_percentage_1h_in_currency: num(a.price_change_percentage?.h1),
    price_change_percentage_24h_in_currency: num(a.price_change_percentage?.h24),
    price_change_percentage_7d_in_currency: null, // derived from OHLCV in the agent loop
    // Onchain extras (used for enrichment + transparency in the UI/logs)
    mint,
    pool_address: a.address,
    reserve_usd: num(a.reserve_in_usd),
    fdv_usd: num(a.fdv_usd),
    dex: pool?.relationships?.dex?.data?.id || null,
    pool_created_at: a.pool_created_at || null,
    transactions_24h: a.transactions?.h24 || null,
    source: 'geckoterminal',
  };
}

export function ohlcvToPrices(ohlcvList) {
  // GeckoTerminal returns [ts, open, high, low, close, volume] newest-first.
  return [...(ohlcvList || [])]
    .filter(r => Array.isArray(r) && r[4] != null)
    .map(r => [r[0] * 1000, Number(r[4])])
    .sort((a, b) => a[0] - b[0]);
}

export class GeckoTerminal {
  constructor({ fetchImpl = fetch } = {}) {
    this.fetchImpl = fetchImpl;
    this.cache = new Map();
    this.ttlMs = 60_000;
    this.lastCallAt = 0;
    this.minGapMs = 2_100; // public tier ~30 calls/min; stay well under
    this.byId = new Map(); // market id -> normalized row (for chart/coin lookups)
  }

  async #get(path, params = {}) {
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
        const res = await this.fetchImpl(url, {
          headers: { accept: 'application/json;version=20230302' },
        });
        if (res.status === 429) { await new Promise(r => setTimeout(r, 2 ** attempt * 3000)); continue; }
        if (!res.ok) throw new Error(`GeckoTerminal ${res.status} on ${path}`);
        const data = await res.json();
        this.cache.set(key, { at: Date.now(), data });
        return data;
      } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 2 ** attempt * 1000)); }
    }
    throw lastErr || new Error(`GeckoTerminal failed on ${path}`);
  }

  async trendingPools(perPage = 50) {
    const rows = [];
    const seenMint = new Set();
    for (let page = 1; rows.length < perPage && page <= 5; page++) {
      const j = await this.#get('/networks/solana/trending_pools', { page, include: 'base_token,quote_token,dex' });
      const tokens = {};
      for (const inc of j.included || []) if (inc.type === 'token') tokens[inc.id] = inc;
      const pools = (j.data || []).map(p => normalizePool(p, tokens))
        .filter(m => m.current_price > 0 && m.mint)
        .sort((a, b) => b.total_volume - a.total_volume);
      for (const m of pools) {
        if (seenMint.has(m.mint)) continue; // one row per token: its deepest trending pool
        seenMint.add(m.mint);
        rows.push(m);
        this.byId.set(m.id, m);
      }
      if (!(j.data || []).length) break;
    }
    return rows.slice(0, perPage);
  }

  async poolOhlcv(poolAddress, days = 30) {
    const fetchTf = async (timeframe, limit) => {
      const j = await this.#get(`/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}`, { aggregate: 1, limit });
      return ohlcvToPrices(j.data?.attributes?.ohlcv_list);
    };
    if (days <= 2) return { prices: await fetchTf('hour', Math.min(days * 24, 1000)) };
    const daily = await fetchTf('day', Math.min(days, 1000));
    // Young pools have few daily candles: fall back to hourly history so
    // scoring/backtests still get a usable series.
    if (daily.length < 20) {
      const hourly = await fetchTf('hour', 1000);
      if (hourly.length > daily.length) return { prices: hourly };
    }
    return { prices: daily };
  }

  async marketChart(id, days = 30) {
    let row = this.byId.get(id);
    if (!row) { await this.trendingPools(50); row = this.byId.get(id); }
    if (!row?.pool_address) throw new Error(`GeckoTerminal: no pool known for ${id}`);
    return this.poolOhlcv(row.pool_address, days);
  }

  async tokenInfo(mint) {
    const j = await this.#get(`/networks/solana/tokens/${mint}/info`);
    return j.data?.attributes || {};
  }

  async coin(id) {
    let row = this.byId.get(id);
    if (!row) { await this.trendingPools(50); row = this.byId.get(id); }
    const mint = row?.mint || (id.startsWith('gt-') ? id.slice(3) : null);
    if (!mint) throw new Error(`GeckoTerminal: no mint known for ${id}`);
    const info = await this.tokenInfo(mint);
    return {
      id, symbol: info.symbol || row?.symbol, name: info.name || row?.name,
      platforms: { solana: mint }, gt_score: info.gt_score ?? null,
      holders: info.holders?.count ?? null, source: 'geckoterminal',
    };
  }

  async trending() {
    const rows = await this.trendingPools(20);
    return { coins: rows.map(m => ({ item: { id: m.id, symbol: m.symbol, name: m.name } })) };
  }
}

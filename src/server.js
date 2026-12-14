import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Sentinel } from './agent.js';
import { runBacktest } from './backtest.js';
import { solana } from './solana.js';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'public');
const PORT = process.env.PORT || 4173;
const agent = new Sentinel();
let running = false;

async function cycle() {
  if (running) return; running = true;
  try { await agent.runCycle(); } catch (e) { console.error('cycle error', e); }
  running = false;
}
cycle();
setInterval(cycle, 90_000);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const json = (res, obj) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/state') return json(res, agent.state());
    if (url.pathname === '/api/cycle' && req.method === 'POST') { await cycle(); return json(res, agent.state()); }
    if (url.pathname === '/api/backtest' && req.method === 'POST') {
      // Keyless (GeckoTerminal) mode backtests the current top trending pools;
      // CoinGecko-key mode uses established Solana-ecosystem coins.
      const gtMode = agent.cg.source === 'geckoterminal' && !agent.cg.demoMode;
      const ids = gtMode
        ? (agent.lastMarkets.length ? agent.lastMarkets : await agent.cg.solanaMarkets(20)).slice(0, 5).map(m => m.id)
        : ['solana', 'jupiter-exchange-solana', 'raydium', 'orca', 'jito-governance-token'];
      const series = {}, meta = {};
      for (const id of ids) {
        const ch = await agent.cg.marketChart(id, 90);
        series[id] = gtMode ? ch.prices : ch.prices.filter((_, i) => i % 6 === 0); // GT daily OHLCV is already daily
        const m = agent.lastMarkets.find(x => x.id === id) || { id, symbol: id.slice(0, 4), market_cap: 1e9, total_volume: 5e7 };
        meta[id] = m;
      }
      return json(res, runBacktest(series, meta));
    }
    if (url.pathname === '/api/wallet') {
      const addr = url.searchParams.get('address');
      if (!addr) return json(res, { error: 'address required' });
      return json(res, { address: addr, sol: await solana.balanceSol(addr) });
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const path = join(pub, file);
    if (existsSync(path)) { res.writeHead(200, { 'content-type': types[extname(path)] || 'text/plain' }); return res.end(readFileSync(path)); }
    res.writeHead(404); res.end('not found');
  } catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
}).listen(PORT, () => console.log(`Sentinel running at http://localhost:${PORT} (${agent.cg.sourceLabel})`));

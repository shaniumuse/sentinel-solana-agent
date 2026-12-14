# Sentinel — Long Tail Hackathon Worklog

Track: AI Agents & Automation (Superteam × CoinGecko Long Tail)
Deadline: 2026-12-15T23:59Z

## Status (2026-12-14 ~18:15 CST)
- ✅ Product built: autonomous Solana market agent (plan → observe → decide → act → reflect)
  - CoinGecko client: `/coins/markets` (solana-ecosystem), `/coins/{id}/market_chart`,
    `/coins/{id}` (mint mapping), `/search/trending`; 60s cache, call spacing, 429 backoff,
    demo-mode fallback to bundled sample data.
  - Solana RPC enrichment: `getTokenSupply` + `getAccountInfo` verified live
    (e.g. WIF/JUP/PYTH supplies read from mainnet during demo run).
  - Transparent scoring (momentum/liquidity/size/risk) with per-coin reasons.
  - Guardrailed paper engine: position caps, stop-loss, take-profit, drawdown
    circuit breaker, cooldowns, simulated fees.
  - Reflection: bounded entry-threshold self-tuning from closed-trade win rate.
  - Backtester replays 90d CoinGecko history through the same scoring+engine.
  - Dashboard: equity curve, decision feed, market table w/ scores + CoinGecko
    attribution, positions, mandate view, backtest runner, Phantom read-only connect.
- ✅ Tests: 7/7 pass (`npm test`) — scoring, engine guardrails, backtest e2e.
- ✅ Demo verified locally: `npm start` → http://localhost:4173; agent ran 3 cycles,
  opened 4 paper positions, equity $9,980.01 (demo data). Backtest on sample
  history: +9.58%, 6 trades, 50% win rate.
- ✅ Screenshots: docs/dashboard-1.png, docs/dashboard-2.png (rendered from live
  API state via docs/make-screenshots.py; sandbox Chrome cannot start, so a
  data-faithful renderer was used).
- ✅ README complete: setup, .env.example, "How CoinGecko API is used" section,
  attribution, architecture diagram.
- ✅ Git: local repo initialized, commit 8d4067f on main, ready to push.

## Blockers / remaining
1. **GitHub push blocked in this environment**: outbound SSH is policy-denied
   ("Outbound SSH is turned off for this assistant"). Parent must either enable
   SSH permission (Settings → Permissions → Direct network protocols → ssh: Ask)
   or create the repo via browser, then push:
   ```
   cd ~/workspace/longtail/sentinel
   git remote add origin git@github.com:shaniumuse/sentinel-solana-agent.git
   git push -u origin main
   ```
   Repo name: shaniumuse/sentinel-solana-agent (public). Set About description +
   homepage to the Superteam listing.
2. **CoinGecko live key pending**: signup in progress in parallel. When the key
   lands in ~/.longtail/env, restart with COINGECKO_API_KEY set and re-verify
   live mode + refresh screenshots (badge should read LIVE).
3. **Demo video ≤3 min**: not yet produced. Script beats: problem → agent loop
   → live cycle → guardrails → backtest → reflection. Host on X post (also
   satisfies build-in-public) or YouTube/Loom; link goes in the submission form.
4. **Build-in-public posts**: tag @coingecko_api and @superteam per listing guidance.
5. **Submission form** (Superteam): app/demo link = GitHub repo (agent) or hosted
   dashboard; repo link; video link; project name + one-liner; CoinGecko role;
   Solana usage; team X account (@shaniumuse); originality checkbox.

## Notes
- No real funds, no private keys in repo; CoinGecko key only via env.
- Sample data (data/sample.json) is synthetic and only used in DEMO MODE.

## Update 2026-12-14 — keyless LIVE mode via GeckoTerminal
CoinGecko demo-key signup is captcha-blocked, so Sentinel now runs live
without a key: `src/geckoterminal.js` uses the GeckoTerminal public API
(CoinGecko's onchain DEX API) — Solana trending pools, pool OHLCV (daily,
hourly fallback for young pools), token info — normalized into the same
market rows as the CoinGecko path. With COINGECKO_API_KEY set, the original
CoinGecko API path is used unchanged. Dashboard badge shows
"LIVE · GeckoTerminal (CoinGecko onchain API, no key)"; DEMO sample data is
only a fallback if the live source is unreachable. Backtest now aligns
unequal-length series by timestamp.
Verification: 13/13 tests pass (6 new GeckoTerminal tests with mocked
responses). Live cycle against the real API: 20 real pools, 12 scored,
4 paper BUYs (agenc/two/punch/brok), on-chain enrichment via Solana RPC,
equity $9,980.01. Live backtest on trending-pool history: +36.04%,
24 trades, 11 closed, 45.5% win rate. Screenshots regenerated from live data.

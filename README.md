# 🛡 Sentinel — Autonomous Solana Market Agent

**Superteam × CoinGecko Long Tail Hackathon — AI Agents & Automation track**

Sentinel is an autonomous agent that watches the Solana ecosystem, scores
opportunities with a fully transparent model, and paper-trades under a strict
mandate it cannot override. Every decision is logged with its reasons; a
reflection pass reviews closed trades and tunes its own entry bar within
pre-set bounds. No real funds are ever moved.

![Dashboard](docs/dashboard-1.png)
![Mandate & positions](docs/dashboard-2.png)

## Why

Most "AI trading agents" are black boxes with a chat window. Sentinel is the
opposite: a small, auditable control loop where

- the **agent proposes** (scores, ranked candidates, reasons),
- the **engine disposes** (mandate limits are enforced in code, not by the
  agent's goodwill),
- and **reflection is bounded** (self-tuning can never widen risk limits).

## How it works

```
            ┌────────────────────────────────────────────────┐
            │                  SENTINEL LOOP                  │
            │                                                 │
  PLAN ───► │  choose universe, budget API calls              │
            │        │                                        │
  OBSERVE ─►│  CoinGecko: markets / trending / market_chart   │
            │  Solana RPC: mint supply, account checks        │
            │        │                                        │
  DECIDE ──►│  transparent scoring (momentum · liquidity ·    │
            │  size · volatility/drawdown risk) with reasons  │
            │        │                                        │
  ACT ─────►│  paper-trading engine enforcing the mandate:    │
            │  position caps · stop-loss · take-profit ·      │
            │  drawdown circuit breaker · cooldowns · fees    │
            │        │                                        │
  REFLECT ─►│  review closed trades, adjust entry-threshold   │
            │  bias within ±bounds, log the rationale         │
            └────────────────────────────────────────────────┘
```

Pattern choice follows the agent-pattern catalog: **plan-and-execute** for the
structured market cycle, **reflection** for threshold tuning, and
**program-aided** computation for scoring/backtests (exact math in code, not
prose). Supervision is via the dashboard: cycle state, decision feed,
guardrail status, equity curve.

## How CoinGecko API is used

CoinGecko is the agent's sensory system — every signal starts there. Sentinel
supports two live CoinGecko data paths and picks automatically:

**Path A — CoinGecko API (when `COINGECKO_API_KEY` is set)**

| Endpoint | Used for |
|---|---|
| `GET /coins/markets` (category `solana-ecosystem`, 1h/24h/7d changes) | The candidate universe: prices, volume, market cap, momentum inputs |
| `GET /coins/{id}/market_chart` | Volatility, drawdown and trend statistics for scoring; 90-day history for the backtester |
| `GET /coins/{id}` | Mapping a CoinGecko coin to its Solana mint (`platforms.solana`) for on-chain enrichment |
| `GET /search/trending` | Attention signal surfaced in the agent's planning step |

**Path B — GeckoTerminal API (no key; the default live mode)**

[GeckoTerminal](https://www.geckoterminal.com) is CoinGecko's onchain DEX
data API. Its public tier needs no key, so Sentinel runs **live out of the
box** on real Solana pool data:

| Endpoint | Used for |
|---|---|
| `GET /networks/solana/trending_pools?include=base_token,quote_token,dex` | The candidate universe: trending Solana pools with price, 1h/24h change, 24h volume, market cap/FDV, reserves and transaction counts, normalized into the same market rows Path A produces |
| `GET /networks/solana/pools/{address}/ohlcv/day` (hourly fallback for young pools) | Volatility, drawdown and trend statistics for scoring; history for the backtester; the 7d momentum input is derived from this series |
| `GET /networks/solana/tokens/{mint}/info` | Token identity, GT score and holder count; the mint feeds Solana RPC enrichment |

Both clients cache responses for 60s, space calls to respect public rate
limits, and back off exponentially on HTTP 429. The dashboard badge always
states which source is live (`LIVE · CoinGecko API` or
`LIVE · GeckoTerminal (CoinGecko onchain API, no key)`). Bundled sample data
(DEMO MODE) is only a last-resort fallback if the live source is unreachable,
and is badged as such. Market data shown in the dashboard is attributed to
CoinGecko / GeckoTerminal in the UI footer of the markets panel.

## Solana integration

- **On-chain enrichment** (`src/solana.js`): for top candidates, Sentinel
  resolves the mint via CoinGecko, then reads `getTokenSupply` and
  `getAccountInfo` from Solana mainnet RPC to verify the asset exists
  on-chain and record its supply.
- **Wallet connect** (dashboard): Phantom connect gives a read-only SOL
  balance view via `getBalance`. No signing, no transactions — Sentinel never
  touches user funds.

## Quick start

Requirements: Node.js ≥ 20. No dependencies to install.

```bash
git clone https://github.com/shaniumuse/sentinel-solana-agent
cd sentinel-solana-agent
cp .env.example .env   # optional: add COINGECKO_API_KEY to use the CoinGecko API path
npm start              # http://localhost:4173
```

No key is required to run live: without one, Sentinel uses the keyless
GeckoTerminal public API (CoinGecko's onchain DEX API) and the dashboard
badge reads `LIVE · GeckoTerminal`. To use the CoinGecko API instead, get a
free demo key at https://www.coingecko.com/en/developers/dashboard and set
`COINGECKO_API_KEY` in `.env` (or your shell). Bundled sample data (DEMO
MODE, clearly badged) only appears if the live source is unreachable.

Run the tests and the CLI backtest:

```bash
npm test
npm run backtest
```

## Project layout

```
src/coingecko.js   Market-data client: CoinGecko API path + GeckoTerminal delegation
src/geckoterminal.js  GeckoTerminal client (keyless live pools, OHLCV, token info)
src/solana.js      Read-only Solana RPC client
src/scoring.js     Transparent candidate scoring + chart statistics
src/engine.js      Guardrailed paper-trading engine (the mandate)
src/agent.js       Plan → observe → decide → act → reflect loop
src/backtest.js    Historical replay through the same scoring+engine
src/server.js      HTTP API + static dashboard
public/            Dashboard (Chart.js)
test/              Unit tests (scoring, engine guardrails, backtest)
data/sample.json   Bundled demo-mode dataset
docs/              Screenshots + snapshot renderer
```

## Mandate (default)

| Limit | Value |
|---|---|
| Starting paper cash | $10,000 |
| Max position | 20% of equity |
| Max open positions | 4 |
| Entry threshold | score ≥ 0.18 |
| Stop-loss / take-profit | −12% / +35% |
| Drawdown circuit breaker | −15% from peak halts entries |
| Re-entry cooldown | 3 cycles |
| Simulated fee+slippage | 25 bps |

## Safety

- Paper trading only. The engine has no code path that can sign or send a
  transaction.
- API keys live only in environment variables; `.env` is git-ignored and
  `.env.example` contains no real keys.
- Wallet connect is read-only (balance display).

## Team

Built by SN (shaniumuse) with Muse, an AI agent — fittingly, an agent
built by an agent, with a human setting the mandate.

*Market data by [CoinGecko](https://www.coingecko.com) and [GeckoTerminal](https://www.geckoterminal.com) (CoinGecko's onchain DEX API).*

# MarketPulse India

MarketPulse India is a full-stack NSE/BSE market intelligence, margin leverage (MTF) analytics, technical alerting, and NIFTY 50-benchmarked quantitative backtesting platform built with FastAPI, Next.js 14, PostgreSQL 16, Redis 7, and Celery.

The platform separates high-frequency market analytics onto precomputed indexed snapshots and Redis caches while supporting guest-first browser workflows, real-time Server-Sent Events (SSE) streaming, Telegram notifications, and containerized or serverless deployment.

![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=flat-square&logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-14-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?style=flat-square&logo=redis&logoColor=white)
![Celery](https://img.shields.io/badge/Celery-5.4-37814A?style=flat-square&logo=celery&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)

> **Live Demo:** _Add Vercel URL after deployment_ · **Interactive API Docs:** `/docs` (OpenAPI / Swagger)

---

## Features

### Market Intelligence & Visualization
- **Markets Home (`/`):** Live IST market session indicator, 4 benchmark hero indices (`NIFTY 50`, `SENSEX`, `BANK NIFTY`, `NIFTY MIDCAP 50`), embedded Nifty 500 heatmap, session movers, return distribution histogram, sectoral indices, top 10 heavyweights vs NIFTY 50, and a global macro strip.
- **Interactive Treemap Heatmap (`/heatmap`):** Pure TypeScript squarified treemap grouped by sector across Nifty 500, Nifty 50, and Indian ETFs (`1D` to `1Y`), sized by market cap or turnover. Includes a 4-map quad view with synchronized cross-timeframe hover on desktop and a pinned bottom inspector on mobile.
- **Market Breadth (`/breadth`) & Movers (`/movers`):** Multi-window breadth percentages (`1D` to `1Y`), 52-week range decile histograms by stock count and market cap, sector breadth heatmap matrix, and liquidity-filtered gainers, losers, and relative-volume leaders.

### Research, Screening & MTF Leverage
- **URL-Synced Screener (`/screener`):** Filter ~500 NSE equities and Indian ETFs across 25+ valuation, momentum, volume, and technical criteria with 10 ready-made Indian screens (`High Momentum`, `Oversold RSI`, `Low P/E Value`, `High Dividend`, `MTF Crowded`, etc.). Every filter state lives in the URL for direct sharing.
- **NSE MTF Leverage Dashboard (`/mtf`):** Tracks official NSE daily Margin Trade Funding disclosures across 2,200+ securities with aggregate book and net flow charts, an interactive cost-of-carry estimator, sector exposure, 20-day rolling z-score (`σ`) unusual activity detection, and crowding/squeeze-risk rankings.
- **Quote Workbench (`/ticker/[symbol]`):** Interactive `lightweight-charts` candlestick and line charts with toggleable SMA (`20/50/200`), Bollinger Bands, RSI, MACD, automatic zigzag turning-point markers, 52-week range metrics, and per-stock MTF leverage stats.
- **Multi-Asset Compare (`/compare`) & ETFs (`/etfs`):** Side-by-side comparison of 2 to 4 stocks, indices, or ETFs on rebased returns, growth of ₹10,000, annualized volatility, max drawdown, and Sharpe ratio (6.5% Indian risk-free rate).

### Guest-First Experience, Alerts & Backtesting
- **Zero Login Wall & Cloud Sync (`/watchlists`):** All market intelligence pages work immediately as a guest with browser-persisted watchlists (`localStorage`). Signing in unlocks 1-click local-to-cloud watchlist sync across devices.
- **Composite Technical Alerts (`/alerts`):** Per-ticker `ANY`/`ALL` rules covering RSI, MACD crossovers, Bollinger breakouts, volume spikes, and 52-week highs/lows, delivered via live SSE streams and Telegram Bot notifications.
- **Quantitative Strategy Backtester (`/backtest`):** Runs 5 systematic trading strategies benchmarked against `NIFTY 50`, returning equity curves, alpha, Sharpe ratio, max drawdown, win rate, and full trade logs.
- **Editorial Theme Engine:** 4 anti-FOUC themes (`Paper`, `Terminal`, `High Contrast`, `Winter`), a colorblind-safe `Blue/Orange` palette toggle, `tabular-nums` numeric alignment, `/` command search, and a mobile bottom navigation bar.

---

## System Architecture

### Request & Compute Topology

```mermaid
flowchart TD
    classDef client fill:#0c2d48,stroke:#38bdf8,stroke-width:1.5px,color:#f8fafc;
    classDef engine fill:#063b2c,stroke:#10b981,stroke-width:1.5px,color:#f8fafc;
    classDef storage fill:#431407,stroke:#f97316,stroke-width:1.5px,color:#f8fafc;
    classDef compute fill:#2e1065,stroke:#a855f7,stroke-width:1.5px,color:#f8fafc;

    subgraph EDGE["Interface Layer"]
        WEB["Next.js 14 Web App<br/>15 Routes, Guest & Auth UI"]
        API["FastAPI Async Gateway<br/>REST & SSE Streaming"]
        WEB -->|"REST / SSE"| API
    end
    style EDGE fill:#161b22,stroke:#30363d,stroke-width:1px,color:#e6edf3

    subgraph CORE["Application Engines"]
        READ["Market Read Engine<br/>Heatmap, Breadth, Screener, MTF"]
        QUANT["Quant & Alert Engine<br/>O(n) Backtester, Signals, Scheduler"]
    end
    style CORE fill:#161b22,stroke:#30363d,stroke-width:1px,color:#e6edf3

    subgraph STORAGE["Storage & Caching"]
        REDIS[("Redis 7<br/>TTL Cache, Priority ZSET, Streams")]
        PG[("PostgreSQL 16<br/>OHLCV, Snapshots, MTF, Users")]
    end
    style STORAGE fill:#161b22,stroke:#30363d,stroke-width:1px,color:#e6edf3

    subgraph ASYNC["Workers & External Services"]
        WORKERS["Celery Workers / Scheduled ETL<br/>Backtest, Alerts & Batch Sync"]
        FEEDS["Market Feeds & NSE Archives"]
        TG["Telegram Bot API"]
        WORKERS -->|"failover pull"| FEEDS
        WORKERS -->|"alert push"| TG
    end
    style ASYNC fill:#161b22,stroke:#30363d,stroke-width:1px,color:#e6edf3

    API -->|"public market reads"| READ
    API -->|"auth jobs & rules"| QUANT

    READ -->|"read-through cache"| REDIS
    READ -->|"indexed SQL"| PG

    QUANT -->|"bars & results"| PG
    QUANT -->|"async dispatch"| WORKERS

    class WEB,API client
    class READ,QUANT engine
    class REDIS,PG storage
    class WORKERS,FEEDS,TG compute
```

### Scheduled Data Sync Flow

```mermaid
flowchart LR
    classDef engine fill:#063b2c,stroke:#10b981,stroke-width:1.5px,color:#f8fafc;
    classDef storage fill:#431407,stroke:#f97316,stroke-width:1.5px,color:#f8fafc;
    classDef compute fill:#2e1065,stroke:#a855f7,stroke-width:1.5px,color:#f8fafc;

    SRC["External Sources<br/>Market Feeds & NSE Disclosures"]
    ETL["Batch Sync CLI<br/>Failover, TA & MTF Ranks"]
    DB[("PostgreSQL 16<br/>Idempotent Upserts")]
    CACHE[("Redis 7<br/>Cache Invalidation")]

    SRC -->|"15m / EOD / MTF"| ETL
    ETL -->|"ON CONFLICT"| DB
    DB -->|"refresh views"| CACHE

    class SRC compute
    class ETL engine
    class DB,CACHE storage
```

---

## Key Engineering Decisions

1. **Precomputed Read-Model (`market_snapshots`) + Redis Cache**
   Computing multi-period returns, 52-week range positions, RSI/MACD/Bollinger indicators, and 30-day sparklines on the fly across 261k+ OHLCV rows would bottleneck screeners and heatmaps. A dedicated 1-row-per-instrument `market_snapshots` table with targeted indexes serves all cross-sectional queries, backed by Redis TTL caching (`60s` to `300s`) that falls back cleanly to SQL if Redis is unreachable.

2. **Resilient Multi-Tier Batch ETL & Idempotent Writes**
   Universe ingestion, daily OHLCV updates, fundamentals backfills, and NSE MTF archive parsing run through a single standalone CLI (`app.jobs.sync_market`) using multi-tier fallbacks and batched requests to respect upstream rate limits. Daily timestamps are canonicalized to `15:30 IST` (`10:00 UTC`) and written via PostgreSQL `ON CONFLICT DO UPDATE` upserts so overlapping runs never create duplicate bars.

3. **Vectorized `O(n)` Backtester & Dual-Mode Execution**
   Technical indicator series are precomputed once per backtest rather than recalculated inside per-bar loops, running all 5 strategies against `NIFTY 50` in tens of milliseconds. In multi-container deployments, jobs execute on an isolated Celery `backtest` queue; for single-service cloud deployments (`RUN_BACKTEST_INLINE=true`), the exact same async engine runs via FastAPI `BackgroundTasks`.

4. **Demand-Aware Priority Scheduling & Real-Time SSE Fan-Out**
   Active user watchlists and live page viewers dynamically score tickers inside a Redis Sorted Set (`ZSET`), prioritizing fresh updates for watched securities. Live price updates, triggered alerts, and backtest progress flow through Redis Streams to browser `EventSource` clients using query-token fallback (`?token=`) alongside standard `Authorization: Bearer` headers.

5. **Non-Fabricated MTF Analytics**
   Official NSE daily margin funding disclosures are parsed into aggregate flows and per-stock leverage metrics (`pct_of_mcap`, `days_to_cover`, 20-day rolling z-scores, and 0-100 cross-sectional crowding ranks). If an exchange archive is unavailable or blocked, the job exits cleanly without generating synthetic figures.

---

## Data Model Overview

Managed via async SQLAlchemy 2.0 and Alembic migrations (`001_initial`, `002_last_active`, `003_india_market_foundation`):

- **Market Time-Series & Snapshots:** `instruments` (canonical symbol registry, sectors, ETF metadata, index flags), `market_snapshots` (indexed cross-sectional read-model), `price_bars` (canonical daily OHLCV), `indicators` (streaming indicator history).
- **NSE Margin Leverage (MTF):** `mtf_daily_summary` (market-wide daily book, fresh buying, liquidations, net flow), `mtf_stock_daily` (per-stock MTF book, 1D delta, 20D z-score, market-cap share, days to cover, crowding score).
- **Users, Alerts & Quant State:** `users` (bcrypt auth, Telegram chat mapping, activity timestamps), `watchlist`, `alert_rules` (composite `ANY`/`ALL` conditions), `alerts_log`, `backtest_jobs` (JSONB metrics and curves), `provider_events`.

---

## Measured Performance

Verified against the live Docker stack (`PostgreSQL 16` + `Redis 7` + `FastAPI` + `Next.js 14`):

| Benchmark / Metric | Measured Result | Notes |
| --- | --- | --- |
| **Universe & Bar Store** | `544` active snapshots, `261,030` daily bars | 497 Nifty 500 equities, 15 indices, Indian ETFs, global macro |
| **Batch Fundamentals Sync** | `15.45 s` total (`99.6%` MCap, `98.4%` P/E) | `495/497` market cap, `489/497` P/E, `494/497` P/B, `51,867` MTF rows updated |
| **Warm Market APIs (Redis)** | `1.5 ms` to `12.3 ms` | Overview `4.2 ms`, Heatmap `9.1 ms`, Breadth `1.5 ms`, MTF `3.5 ms` |
| **Cold Market APIs (SQL)** | `9.1 ms` to `92.8 ms` | Screener `15.7 ms`, Movers `21.5 ms`, Compare `27.0 ms`, Overview `84.3 ms` |
| **Vectorized Backtester** | `32.94 ms` across all 5 strategies | `RELIANCE` (495 bars) benchmarked against `NIFTY 50` |
| **SSE Fan-Out Stress Test** | `50/50` connected, `0` dropped | Median connect `49.78 ms` via `stress_test/sse_stress_test.py` |

Reproduce stress and smoke checks locally from `stress_test/`:

```bash
cd stress_test
bash smoke_test.sh
python3 sse_stress_test.py --token "<JWT_TOKEN>" --symbol RELIANCE --connections 50 --duration 30
locust -f locustfile.py --host=http://localhost:8000
```

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js 14 (App Router), TypeScript, Tailwind CSS, Zustand, TanStack Query, `lightweight-charts`, `recharts`, `lucide-react` |
| **Backend** | FastAPI, async SQLAlchemy 2.0 (`asyncpg`), Alembic, Pydantic v2, JWT (`python-jose` + `bcrypt`), SSE |
| **Data & Workers** | PostgreSQL 16, Redis 7 (Cache, ZSET, Streams), Celery + Beat, Pandas, NumPy |
| **Infrastructure** | Docker Compose, GitHub Actions, Vercel, Render, Neon, Upstash |

---

## Local Quickstart

### Prerequisites
- Docker and Docker Compose v2

### 1. Configure Environment (Optional for Local Dev)
Create a `.env` file in the repo root if overriding defaults:

| Variable | Default | Purpose |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | `marketpulse_dev` | Local PostgreSQL password |
| `SECRET_KEY` (or `JWT_SECRET`) | Dev fallback | JWT signing key (set a 32+ char secret in production) |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend API base URL for Next.js |
| `RUN_BACKTEST_INLINE` | `false` | `false` uses Celery queue; `true` runs inline via FastAPI background tasks |
| `TELEGRAM_BOT_TOKEN` | Unset | Optional BotFather token for Telegram alert delivery |

### 2. Boot Stack & Migrate

```bash
docker compose up -d --build
docker compose exec api alembic upgrade head
```

### 3. Seed Market Data, Fundamentals & MTF History

```bash
# Seed universe & 2Y daily OHLCV (~90s)
docker compose exec api python -m app.jobs.sync_market --mode seed

# Backfill full Nifty 500 fundamentals & recompute MTF crowding (~15s)
docker compose exec api python -m app.jobs.sync_market --mode fundamentals

# Backfill ~35 calendar days of official NSE MTF disclosures (~20s)
docker compose exec api python -m app.jobs.sync_market --mode mtf --days 35
```

- **Web App:** `http://localhost:3000`
- **Swagger / OpenAPI Docs:** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`

---

## Cloud Deployment

The stack supports both Docker Compose and a decoupled serverless topology (with built-in Neon TLS URL normalization, Upstash `rediss://` support, and `render.yaml` Blueprint config):

| Component | Cloud Service | Role |
| --- | --- | --- |
| **Frontend** | Vercel | Next.js 14 global edge CDN (`frontend/` root, `NEXT_PUBLIC_API_URL`) |
| **API** | Render | Containerized FastAPI service (`render.yaml`, `RUN_BACKTEST_INLINE=true`) |
| **Database** | Neon | Managed PostgreSQL 16 with TLS |
| **Cache & Streams** | Upstash | Serverless Redis (`rediss://`) |
| **Scheduled Sync** | GitHub Actions | 15m NSE intraday refresh + 19:00 IST EOD and MTF sync workflows |

---

## Project Structure

```text
marketpulse/
├── .github/workflows/        # Scheduled 15m intraday and daily EOD/MTF sync crons
├── backend/
│   ├── alembic/              # Database migrations (001 through 003)
│   └── app/
│       ├── api/routes/       # Public market intelligence, auth, watchlist, alerts, backtest, SSE
│       ├── data/             # Indian universe definitions (Nifty 500, indices, ETFs, macro)
│       ├── db/               # Async Postgres (TLS ready) and Redis clients
│       ├── jobs/             # Standalone batch ETL CLI (sync_market.py)
│       ├── models/           # SQLAlchemy 2.0 models
│       ├── providers/        # Multi-provider failover chain
│       ├── services/         # Indicators, signals, vectorized backtester, priority scheduler
│       └── workers/          # Celery tasks (ingestion, alerts, backtesting)
├── frontend/
│   └── src/
│       ├── app/              # 15 Next.js 14 App Router routes
│       ├── components/       # UI shell, TreemapHeatmap, QuoteChart, Sparkline
│       ├── lib/              # API client, INR/Crores/IST formatters, theme chart tokens
│       └── store/            # Auth, theme/palette preferences, guest watchlist store
├── stress_test/              # Smoke test, 50-conn SSE stress test, Locust load profile
├── docker-compose.yml        # 6-service local development stack
└── render.yaml               # Render deployment blueprint
```

---

## Disclaimer

Market prices, fundamentals, and NSE MTF disclosures are sourced from publicly accessible feeds and exchange archives. All data, rankings, and strategy backtests are delayed or end-of-day figures provided strictly for informational and research purposes, not investment advice.
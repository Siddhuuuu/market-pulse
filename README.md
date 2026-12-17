# MarketPulse

> Provider-agnostic market intelligence. Live signals → Telegram. Backtesting vs SPY. Built for S-tier resume impact.

## Architecture in 4 sentences

1. **Provider abstraction:** `MarketDataProvider` interface with automatic fallback chain — Alpha Vantage → Twelve Data → yfinance. Each provider manages its own token bucket. Zero code changes to swap providers.
2. **Priority scheduler:** Redis Sorted Set scored by `active_watchers × recency_weight`. Hot tickers (10+ watchers) → 12s refresh. Cold → 60-120s. Zero rate limit breaches.
3. **Event-driven pipeline:** Every price bar → Redis Stream `prices:{symbol}`. Signal engine and SSE broker consume independently. Adding consumers never touches ingestion code.
4. **Backtest isolation:** Celery worker, isolated from API event loop, reads pure Postgres OHLCV — zero provider API calls during backtest. Streams progress via Redis → SSE.

---

## Tech Stack

| Layer | Technology |
|---|---|
| API | FastAPI + asyncpg |
| Database | PostgreSQL (OHLCV bars, users, alerts, jobs) |
| Cache + Streams | Redis (Streams, Sorted Set, Hash) |
| Background Jobs | Celery + Redis broker |
| Scheduler | Celery Beat |
| Market Data | Provider Chain (Alpha Vantage → Twelve Data → yfinance) |
| Alerts | Telegram Bot API |
| Auth | JWT (python-jose) |
| Container | Docker + Docker Compose |
| Frontend | Next.js 14, TypeScript, Tailwind CSS |
| Charts | lightweight-charts (candlestick) + Recharts (equity curves) |
| Live Data | SSE (EventSource) |
| State | Zustand + TanStack Query |

---

## Quick Start

### 1. Clone and configure

```bash
git clone <repo>
cd marketpulse
cp .env.example .env
```

Edit `.env` — at minimum set a `SECRET_KEY`. All providers are optional (yfinance works with no key).

### 2. Get free API keys (optional but recommended)

| Provider | Free Tier | Link |
|---|---|---|
| Alpha Vantage | 25 req/day | https://alphavantage.co |
| Twelve Data | 8 req/min | https://twelvedata.com |
| yfinance | Unlimited* | No key needed |

*yfinance scrapes Yahoo Finance. No SLA but almost never down.

### 3. Telegram bot (optional)

```
1. Open Telegram, search @BotFather
2. /newbot → follow prompts → copy token
3. Add TELEGRAM_BOT_TOKEN to .env
4. In the app: Settings → Connect Telegram → paste your Chat ID
```

### 4. Start everything

```bash
docker compose up --build
```

Services:
- `http://localhost:3000` — Frontend
- `http://localhost:8000` — API (+ `/docs` for Swagger)
- Postgres on 5432, Redis on 6379

### 5. First run

1. Open `http://localhost:3000`
2. Register an account
3. Add tickers (AAPL, TSLA, NVDA, etc.)
4. The scheduler begins fetching within 10 seconds
5. Set alert rules on any ticker page
6. Connect Telegram in Settings to receive notifications

---

## Development

### Backend only

```bash
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env

# Start dependencies
docker compose up postgres redis -d

# Run API
uvicorn app.main:app --reload

# Run worker (in another terminal)
celery -A app.workers.celery_app worker --loglevel=info

# Run beat scheduler (in another terminal)
celery -A app.workers.celery_app beat --loglevel=info
```

### Frontend only

```bash
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local
npm run dev
```

### Database migrations

```bash
cd backend

# Auto-generate migration from model changes
alembic revision --autogenerate -m "description"

# Apply migrations
alembic upgrade head

# Rollback one
alembic downgrade -1
```

---

## Provider Chain

Providers are tried in order. Each manages its own token bucket internally — the chain never knows which provider it's talking to.

```python
# providers/chain.py
ProviderChain([
    AlphaVantageProvider(api_key=...),  # 25 req/day
    TwelveDataProvider(api_key=...),    # 8 req/min
    YFinanceProvider(),                  # unlimited scraper
])
```

To add a new provider: implement `MarketDataProvider` interface, add to chain in `providers/chain.py`. Zero other changes.

**Settings page** shows live token counts for each provider — the most impressive part of a live demo.

---

## Priority Scheduler

```
Score = active_watchers × recency_weight

Hot (≥10 watchers) → fetch every 12s
Cold (1 watcher)   → fetch every 120s
Cold (5 watchers)  → fetch every ~80s (interpolated)
```

Backed by Redis Sorted Set `scheduler:queue`. Celery Beat calls `ingestion_tick` every 10s, which reads the top due tickers and fetches them.

---

## Signal Engine

After every new bar, the signal engine evaluates:

| Signal | Condition |
|---|---|
| RSI Oversold | RSI < 30 |
| RSI Overbought | RSI > 70 |
| Volume Spike | Z-score > 2.0σ |
| MACD Cross | Signal line crossover |
| BB Breakout | Price outside bands |
| 52W High/Low | Within 1% of 52-week extreme |

Alert rules support **ANY** (at least one) or **ALL** (composite — all enabled signals must fire simultaneously).

---

## Backtester

5 preset strategies, all run against Postgres OHLCV — zero provider API calls during backtest:

| Strategy | Buy Signal | Sell Signal |
|---|---|---|
| RSI Mean Reversion | RSI < 30 | RSI > 70 |
| MACD Crossover | MACD crosses signal up | MACD crosses signal down |
| Bollinger Bounce | Price at lower band | Price at upper band |
| Golden/Death Cross | 50 MA > 200 MA | 50 MA < 200 MA |
| Volume Breakout | Price + volume surge | Price returns to mean |

Output metrics: Total Return %, Max Drawdown, Sharpe Ratio, Win Rate, SPY comparison, Alpha.

---

## API Reference

Full Swagger at `/docs`. Key endpoints:

```
POST /auth/register          Create account
POST /auth/login             Get JWT tokens
POST /auth/telegram/link     Link Telegram chat ID

GET  /watchlist              Watchlist with prices + indicators
POST /watchlist/{symbol}     Add ticker (seeds 300 bars on first add)
DELETE /watchlist/{symbol}   Remove ticker

GET  /tickers/{symbol}/bars?period=3M   OHLCV history
GET  /tickers/{symbol}/snapshot         Latest price + all indicators

PUT  /alerts/rules/{symbol}  Save alert rules (upsert)
GET  /alerts/log             Fired alerts history

POST /backtest               Queue backtest job
GET  /backtest/{job_id}      Job status + full result

GET  /stream/prices/{symbol}      SSE: live price + indicator push
GET  /stream/alerts               SSE: personal alert feed
GET  /stream/backtest/{job_id}    SSE: backtest progress

GET  /providers/status       Token counts per provider (for Settings page)
GET  /scheduler/stats        Priority queue stats
GET  /health                 Health check
```

---

## Deployment

### Railway (Backend)

```bash
# Install Railway CLI
npm install -g @railway/cli
railway login

# Deploy
cd backend
railway new
railway add postgresql redis
railway up

# Set environment variables
railway variables set SECRET_KEY=<your_key>
railway variables set ALPHA_VANTAGE_KEY=<your_key>
# ... etc
```

### Vercel (Frontend)

```bash
cd frontend
npx vercel

# Set env var
vercel env add NEXT_PUBLIC_API_URL
# Enter your Railway API URL
```

---

## Interview Q&A

**Why provider abstraction?**
Production fault tolerance. If Alpha Vantage goes down at 9:30am, the system falls back to Twelve Data transparently — no alerts missed, no pages to the on-call. And the scheduler never has to know which provider it's talking to.

**Why priority scheduler?**
Designed around the real constraint: 25 req/day on Alpha Vantage. If you fetch all tickers equally, you hit the limit by 9am. Hot tickers get refreshed every 12s; cold ones every 2 minutes. The same constraint budget buys much better coverage.

**Why Redis Streams over webhooks?**
Decoupled consumers with replay capability. The signal engine and SSE broker both consume `prices:{symbol}` — but independently. Adding a new consumer (say, a risk engine) never touches ingestion code. You also get message history for free.

**Why Celery for backtest?**
Backtests can run for 5+ seconds on 2 years of data. Running that in the API event loop would block all other requests. Isolated Celery worker on its own queue — the API just queues the job and streams progress.

**Why Postgres advisory lock?**
Safe leader election for the ingestion scheduler without an external dependency. Only one worker fetches any given ticker at a time, even across multiple workers during rolling deploys.

**Why SSE over WebSockets?**
Price data flows one direction: server → client. SSE is simpler, HTTP/2 multiplexed, and doesn't require a persistent bidirectional socket. The browser handles reconnection automatically.

---

## Benchmark Targets

| Metric | Target |
|---|---|
| Rate limit breaches | 0 across 30-day production run |
| SSE fan-out latency | < 15ms end-to-end |
| Telegram alert delivery | < 3s from bar ingestion |
| Backtest (2yr data) | < 5s for any strategy |
| Concurrent SSE subscribers | 50+ without performance degradation |

---

*MarketPulse v2.0 — Provider-Agnostic Edition*

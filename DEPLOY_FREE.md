# MarketPulse India — ₹0 Cloud Deployment Guide

Deploy the complete **MarketPulse India** stack (**Next.js 14**, **FastAPI**, **PostgreSQL 16**, **Redis 7**, and **automated NSE ingestion**) permanently for **₹0/month** without sacrificing speed, backtesting, or mobile responsiveness.

---

## Architecture at ₹0

| Component | Free Provider | Notes |
| --- | --- | --- |
| **PostgreSQL 16** | **Neon** (Free Tier) | 500 MB storage fits 540+ instruments, 2Y–5Y EOD bars, and daily MTF disclosures. |
| **Redis 7** | **Upstash Redis** (Free Tier) | Serverless `rediss://` TLS cache, SSE streams, and Pro waitlist storage. |
| **FastAPI Backend** | **Render** (Free Web Service) | Runs `./backend/Dockerfile` with `RUN_BACKTEST_INLINE=true` (33 ms vectorized backtester via `BackgroundTasks` — no paid Celery worker required). |
| **Next.js 14 Frontend** | **Vercel** (Hobby) | Global edge CDN for instant mobile and desktop loads. |
| **Scheduled Ingestion** | **GitHub Actions Cron** | Runs every 15m intraday (`09:00–16:15 IST`) and daily EOD + MTF (`19:00 IST`) using `sync_market.py`. |
| **Warm Keep-Alive** | **UptimeRobot / cron-job.org** | Optional free HTTP ping every 14m to `/health` to prevent Render free-tier sleep. |

---

## Step 1 — Neon Postgres Setup

1. Create a free project on [neon.tech](https://neon.tech) (Region: **Singapore `ap-southeast-1`** for lowest India latency).
2. Copy the connection string (it typically looks like `postgresql://user:pass@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`).
   - MarketPulse automatically normalizes `postgres://` / `postgresql://` to `postgresql+asyncpg://`, strips `sslmode`/`channel_binding`, and enables `ssl=True`.
3. Run Alembic migrations and initial seed **once** from your local machine (or inside Docker):

```bash
cd backend
export DATABASE_URL="postgresql://YOUR_NEON_URL"
export REDIS_URL="rediss://YOUR_UPSTASH_URL"

alembic upgrade head
python -m app.jobs.sync_market --mode seed
python -m app.jobs.sync_market --mode mtf --days 35
```

---

## Step 2 — Upstash Redis Setup

1. Create a free Redis database on [upstash.com](https://upstash.com) in Singapore / Mumbai-nearest region.
2. Copy the `rediss://default:<password>@<host>:<port>` TLS URL.

---

## Step 3 — Backend on Render (Free Web Service)

1. Push branch `feat/india-v3` (or `main`) to GitHub.
2. In Render Dashboard → **New +** → **Blueprint**, connect your repository and select `render.yaml` (or create a **Web Service** using Docker `./backend/Dockerfile`).
3. Fill in the promptable environment variables:
   - `DATABASE_URL` → Your Neon URL
   - `REDIS_URL` → Your Upstash `rediss://` URL
   - `SECRET_KEY` → Auto-generated 32+ char secret (or copy from `generateValue: true`)
   - `RUN_BACKTEST_INLINE` → `true`
   - `CORS_ORIGINS` → `https://your-app.vercel.app` (comma-separated if multiple)
   - `CORS_ORIGIN_REGEX` → `https://.*\.vercel\.app`
   - `TELEGRAM_BOT_TOKEN` → Optional Telegram bot token for alert delivery
4. Confirm `https://<your-render-service>.onrender.com/health` returns `{"status":"ok","postgres":"ok","redis":"ok"}`.

---

## Step 4 — Frontend on Vercel (Hobby)

1. Import your GitHub repository on [vercel.com/new](https://vercel.com/new).
2. Set **Root Directory** to `frontend`.
3. Add Environment Variable:
   - `NEXT_PUBLIC_API_URL` = `https://<your-render-service>.onrender.com` (no trailing slash)
4. Deploy! Once Vercel assigns your production domain (e.g. `https://marketpulse-india.vercel.app`), update `CORS_ORIGINS` on Render to include it.

---

## Step 5 — Automated NSE Ingestion (GitHub Actions Cron)

Two workflows are pre-configured in `.github/workflows/`:
- `.github/workflows/market-intraday.yml` — Every 15 minutes during NSE market hours (Mon–Fri, `03:30–10:45 UTC` / `09:00–16:15 IST`).
- `.github/workflows/market-eod-mtf.yml` — Mon–Fri at `13:30 UTC` (`19:00 IST`) to ingest official NSE Bhavcopy EOD + MTF daily margin books (`--days 3`).

Add two secrets under **GitHub Repo → Settings → Secrets and variables → Actions**:
1. `DATABASE_URL` — Your Neon connection string
2. `REDIS_URL` — Your Upstash `rediss://` URL

You can immediately test both jobs under the **Actions** tab via **Run workflow**.

---

## Step 6 — Optional Keep-Alive (No Cold Starts)

Free Render Web Services spin down after 15 minutes of inactivity. Add a free monitor on [uptimerobot.com](https://uptimerobot.com) or [cron-job.org](https://cron-job.org):
- URL: `https://<your-render-service>.onrender.com/health`
- Interval: Every **10–14 minutes** (or scheduled between `09:00–23:00 IST`).

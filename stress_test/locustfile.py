"""
locustfile.py — Load test for MarketPulse API.

Simulates realistic user behavior: login, browse watchlist, view tickers,
run backtests. Run with:

    locust -f locustfile.py --host=http://localhost:8000

Then open http://localhost:8089 for the web UI, or run headless (see
run_stress_test.sh for the exact command matching the README's claim of
50 concurrent users).
"""
import random
from locust import HttpUser, task, between, events

TICKERS = ["AAPL", "MSFT", "GOOGL", "TSLA", "NVDA", "AMZN", "META", "NFLX"]
STRATEGIES = ["rsi_mean_reversion", "macd_crossover", "bollinger_bounce",
              "golden_death_cross", "volume_breakout"]

# Track rate-limit breaches across the whole test run
rate_limit_breaches = 0


@events.request.add_listener
def check_rate_limits(request_type, name, response_time, response_length,
                       exception, context, **kwargs):
    global rate_limit_breaches
    response = context.get("response")
    if response is not None and response.status_code == 429:
        rate_limit_breaches += 1


class MarketPulseUser(HttpUser):
    wait_time = between(1, 3)  # think time between actions, like a real user

    def on_start(self):
        """Each simulated user registers their own account and logs in."""
        self.email = f"loadtest_{random.randint(1, 10_000_000)}@marketpulse-loadtest.com"
        self.password = "loadtest123456"

        resp = self.client.post("/auth/register", json={
            "email": self.email,
            "password": self.password,
        })
        if resp.status_code == 201:
            data = resp.json()
            self.token = data["access_token"]
        else:
            # fallback: try login in case email collided
            resp = self.client.post("/auth/login", json={
                "email": self.email,
                "password": self.password,
            })
            self.token = resp.json().get("access_token", "")

        self.headers = {"Authorization": f"Bearer {self.token}"}

        # Give each simulated user 1-3 tickers on their watchlist
        self.my_tickers = random.sample(TICKERS, k=random.randint(1, 3))
        for t in self.my_tickers:
            self.client.post(f"/watchlist/{t}", headers=self.headers, name="/watchlist/[symbol] (add)")

    @task(10)
    def view_watchlist(self):
        """Most common action — checking the dashboard."""
        self.client.get("/watchlist", headers=self.headers)

    @task(6)
    def view_ticker_snapshot(self):
        symbol = random.choice(self.my_tickers)
        self.client.get(f"/tickers/{symbol}/snapshot", headers=self.headers,
                         name="/tickers/[symbol]/snapshot")

    @task(4)
    def view_ticker_bars(self):
        symbol = random.choice(self.my_tickers)
        period = random.choice(["1M", "3M", "6M"])
        self.client.get(f"/tickers/{symbol}/bars?period={period}", headers=self.headers,
                         name="/tickers/[symbol]/bars")

    @task(3)
    def check_alerts(self):
        self.client.get("/alerts/log?limit=20", headers=self.headers)

    @task(2)
    def check_provider_status(self):
        """Settings page polling — real usage pattern."""
        self.client.get("/providers/status", headers=self.headers)

    @task(2)
    def search_tickers(self):
        query = random.choice(["A", "T", "G", "N"])
        self.client.get(f"/tickers/search?q={query}", headers=self.headers,
                         name="/tickers/search")

    @task(1)
    def queue_backtest(self):
        """Expensive operation — run it rarely, like real users would."""
        symbol = random.choice(self.my_tickers)
        strategy = random.choice(STRATEGIES)
        self.client.post("/backtest", headers=self.headers, json={
            "symbol": symbol,
            "strategy": strategy,
            "start_date": "2022-01-01",
            "end_date": "2024-01-01",
        }, name="/backtest (queue)")

    @task(1)
    def scheduler_stats(self):
        self.client.get("/scheduler/stats", headers=self.headers)


@events.test_stop.add_listener
def report_rate_limits(environment, **kwargs):
    print(f"\n{'='*50}")
    print(f"RATE LIMIT BREACHES (HTTP 429): {rate_limit_breaches}")
    print(f"{'='*50}\n")

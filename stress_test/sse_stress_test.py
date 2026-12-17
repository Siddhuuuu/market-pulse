"""
sse_stress_test.py — Tests the specific claim from the README:
"SSE fan-out delivered updates to all subscribers under 15ms end-to-end."

Opens N concurrent SSE connections to the same ticker's price stream and
measures how long each takes to receive the first live update after
connecting. Also verifies all connections stay alive without dropping.

Requires: pip install aiohttp --break-system-packages

Run:
    python3 sse_stress_test.py --token YOUR_TOKEN --symbol AAPL --connections 50 --duration 30
"""
import asyncio
import aiohttp
import argparse
import time
import statistics


async def sse_client(session, url, headers, client_id, results, stop_event):
    """One simulated SSE subscriber."""
    connect_start = time.monotonic()
    first_event_time = None
    event_count = 0
    connected = False

    try:
        async with session.get(url, headers=headers, timeout=aiohttp.ClientTimeout(total=None)) as resp:
            if resp.status != 200:
                results[client_id] = {"error": f"HTTP {resp.status}", "connected": False}
                return

            connected = True
            connect_latency = time.monotonic() - connect_start

            async for line in resp.content:
                if stop_event.is_set():
                    break
                line = line.decode("utf-8", errors="ignore").strip()
                if line.startswith("data:"):
                    event_count += 1
                    if first_event_time is None:
                        first_event_time = time.monotonic() - connect_start

    except asyncio.CancelledError:
        pass
    except Exception as e:
        results[client_id] = {"error": str(e), "connected": connected}
        return

    results[client_id] = {
        "connected": connected,
        "connect_latency_ms": round(connect_latency * 1000, 2) if connected else None,
        "first_event_latency_ms": round(first_event_time * 1000, 2) if first_event_time else None,
        "total_events": event_count,
    }


async def run_test(token: str, symbol: str, n_connections: int, duration: int, base_url: str):
    url = f"{base_url}/stream/prices/{symbol}"
    headers = {"Authorization": f"Bearer {token}"}
    results = {}
    stop_event = asyncio.Event()

    print(f"Opening {n_connections} concurrent SSE connections to {symbol}...")
    print(f"Will run for {duration}s, then measure results.\n")

    connector = aiohttp.TCPConnector(limit=n_connections + 10)
    async with aiohttp.ClientSession(connector=connector) as session:
        tasks = [
            asyncio.create_task(sse_client(session, url, headers, i, results, stop_event))
            for i in range(n_connections)
        ]

        await asyncio.sleep(duration)
        stop_event.set()

        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    # ─── Report ──────────────────────────────────────────────────────────
    connected = [r for r in results.values() if r.get("connected")]
    failed = [r for r in results.values() if not r.get("connected")]
    got_data = [r for r in connected if r.get("total_events", 0) > 0]

    print(f"{'='*60}")
    print(f"SSE STRESS TEST RESULTS — {symbol}, {n_connections} connections, {duration}s")
    print(f"{'='*60}")
    print(f"Connected successfully:  {len(connected)}/{n_connections}")
    print(f"Failed to connect:       {len(failed)}/{n_connections}")
    print(f"Received at least 1 event: {len(got_data)}/{len(connected)}")

    if connected:
        connect_latencies = [r["connect_latency_ms"] for r in connected if r["connect_latency_ms"]]
        if connect_latencies:
            print(f"\nConnection latency (ms):")
            print(f"  min:    {min(connect_latencies):.2f}")
            print(f"  median: {statistics.median(connect_latencies):.2f}")
            print(f"  max:    {max(connect_latencies):.2f}")

    if got_data:
        first_event_latencies = [r["first_event_latency_ms"] for r in got_data if r["first_event_latency_ms"]]
        if first_event_latencies:
            print(f"\nTime to first live price event (ms):")
            print(f"  min:    {min(first_event_latencies):.2f}")
            print(f"  median: {statistics.median(first_event_latencies):.2f}")
            print(f"  max:    {max(first_event_latencies):.2f}")
            print(f"\n  Note: this includes the ~10s scheduler tick interval —")
            print(f"  not pure fan-out latency. Fan-out latency is how long AFTER")
            print(f"  a bar is published it takes to reach subscribers, which this")
            print(f"  script doesn't isolate. Use the /scheduler/stats endpoint")
            print(f"  timestamps for that if you need the precise number.")

        event_counts = [r["total_events"] for r in got_data]
        print(f"\nEvents received per connection: min={min(event_counts)}, "
              f"median={statistics.median(event_counts)}, max={max(event_counts)}")

    if failed:
        print(f"\nFailure reasons:")
        error_types = {}
        for r in failed:
            err = r.get("error", "unknown")
            error_types[err] = error_types.get(err, 0) + 1
        for err, count in error_types.items():
            print(f"  {count}x: {err}")

    print(f"{'='*60}\n")

    success_rate = len(connected) / n_connections * 100
    if success_rate < 95:
        print(f"⚠️  WARNING: only {success_rate:.0f}% of connections succeeded. "
              f"Check API logs for errors under this load.")
    else:
        print(f"✅ {success_rate:.0f}% connection success rate.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--token", required=True, help="JWT access token")
    parser.add_argument("--symbol", default="AAPL")
    parser.add_argument("--connections", type=int, default=50)
    parser.add_argument("--duration", type=int, default=30, help="seconds to hold connections open")
    parser.add_argument("--url", default="http://localhost:8000")
    args = parser.parse_args()

    asyncio.run(run_test(args.token, args.symbol, args.connections, args.duration, args.url))

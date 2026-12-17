"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { backtestApi } from "@/lib/api";
import { useUIStore } from "@/store";
import { BacktestResult, EquityPoint } from "@/types";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { clsx } from "clsx";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function BacktestPage() {
  const { addToast } = useUIStore();
  const [symbol, setSymbol] = useState("AAPL");
  const [strategy, setStrategy] = useState("rsi_mean_reversion");
  const [startDate, setStartDate] = useState("2022-01-01");
  const [endDate, setEndDate] = useState("2024-01-01");
  const [progress, setProgress] = useState(0);
  const [progressMsg, setProgressMsg] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  const { data: strategies = [] } = useQuery({
    queryKey: ["strategies"],
    queryFn: () => backtestApi.getStrategies().then((r) => r.data.strategies),
  });

  const runMutation = useMutation({
    mutationFn: () =>
      backtestApi.run({ symbol: symbol.toUpperCase(), strategy, start_date: startDate, end_date: endDate }),
    onSuccess: ({ data }) => {
      setJobId(data.job_id);
      setProgress(0);
      setProgressMsg("Queued…");
      setRunning(true);
      setResult(null);
    },
    onError: (err: any) => {
      addToast({ message: err?.response?.data?.detail || "Failed to start backtest", type: "error" });
    },
  });

  // SSE progress stream
  useEffect(() => {
    if (!jobId || !running) return;

    const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
    const es = new EventSource(`${API_URL}/stream/backtest/${jobId}`);
    esRef.current = es;

    es.addEventListener("progress", (e) => {
      const data = JSON.parse(e.data);
      setProgress(data.pct);
      setProgressMsg(data.message);

      if (data.pct >= 100) {
        es.close();
        setRunning(false);
        // Fetch final result
        backtestApi.getResult(jobId).then(({ data: job }) => {
          if (job.result) setResult(job.result);
        });
      }
      if (data.error) {
        es.close();
        setRunning(false);
        addToast({ message: data.message || "Backtest failed", type: "error" });
      }
    });

    es.onerror = () => { es.close(); setRunning(false); };
    return () => { es.close(); esRef.current = null; };
  }, [jobId]);

  const { data: history = [] } = useQuery({
    queryKey: ["backtest-history"],
    queryFn: () => backtestApi.getHistory().then((r) => r.data),
  });

  // Merge equity + SPY curves for Recharts
  const chartData = result
    ? result.equity_curve.map((p: EquityPoint, i: number) => ({
        date: p.date,
        strategy: p.value,
        spy: result.spy_curve[Math.floor(i * result.spy_curve.length / result.equity_curve.length)]?.value,
      }))
    : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Backtest</h1>
        <span className="text-xs text-text-muted">Runs on stored data — zero API calls during backtest</span>
      </div>

      {/* Config form */}
      <div className="card">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="text-2xs text-text-muted block mb-1.5">Ticker</label>
            <input
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              className="bg-surface-high border border-border rounded px-3 py-2 text-sm price text-text-primary outline-none focus:border-accent-blue w-24"
            />
          </div>
          <div>
            <label className="text-2xs text-text-muted block mb-1.5">Strategy</label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value)}
              className="bg-surface-high border border-border rounded px-3 py-2 text-sm text-text-primary outline-none focus:border-accent-blue"
            >
              {strategies.map((s: any) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-2xs text-text-muted block mb-1.5">From</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-surface-high border border-border rounded px-3 py-2 text-sm text-text-primary outline-none focus:border-accent-blue"
            />
          </div>
          <div>
            <label className="text-2xs text-text-muted block mb-1.5">To</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-surface-high border border-border rounded px-3 py-2 text-sm text-text-primary outline-none focus:border-accent-blue"
            />
          </div>
          <button
            onClick={() => runMutation.mutate()}
            disabled={running || runMutation.isPending}
            className="px-5 py-2 bg-accent-blue text-white text-sm rounded hover:bg-accent-blue/90 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {running ? (
              <>
                <div className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" />
                Running…
              </>
            ) : (
              "Run Backtest →"
            )}
          </button>
        </div>

        {/* Progress bar */}
        {(running || progress > 0) && (
          <div className="mt-4 space-y-1.5">
            <div className="h-1.5 bg-surface-high rounded-full overflow-hidden">
              <div
                className="h-full bg-accent-blue rounded-full transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-xs text-text-muted">{progressMsg}</p>
          </div>
        )}
      </div>

      {/* Results */}
      {result && (
        <div className="space-y-6 animate-slide-in">
          {/* Stat cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard
              label="Total Return"
              value={`${result.total_return_pct >= 0 ? "+" : ""}${result.total_return_pct.toFixed(1)}%`}
              color={result.total_return_pct >= 0 ? "text-accent-green" : "text-accent-red"}
              sub={`SPY: ${result.spy_return_pct >= 0 ? "+" : ""}${result.spy_return_pct.toFixed(1)}%`}
            />
            <StatCard
              label="Max Drawdown"
              value={`${result.max_drawdown_pct.toFixed(1)}%`}
              color="text-accent-red"
            />
            <StatCard
              label="Sharpe Ratio"
              value={result.sharpe_ratio.toFixed(2)}
              color={result.sharpe_ratio > 1 ? "text-accent-green" : "text-text-primary"}
            />
            <StatCard
              label="Win Rate"
              value={`${result.win_rate.toFixed(0)}%`}
              sub={`${result.total_trades} trades`}
            />
          </div>

          <div className="card p-0 border border-border rounded overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-semibold">Equity Curve</h3>
              <div className="flex items-center gap-4 text-2xs text-text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-0.5 bg-accent-blue inline-block" /> Strategy
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-0.5 bg-text-muted inline-block border-dashed border-b border-text-muted" /> SPY
                </span>
                {result.alpha > 0 ? (
                  <span className="text-accent-green">Alpha: +{result.alpha.toFixed(1)}%</span>
                ) : (
                  <span className="text-accent-red">Alpha: {result.alpha.toFixed(1)}%</span>
                )}
              </div>
            </div>
            <div className="p-4">
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2A2A3A" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#8888AA", fontSize: 11 }}
                    tickFormatter={(d) => d?.slice(0, 7)}
                  />
                  <YAxis
                    tick={{ fill: "#8888AA", fontSize: 11 }}
                    tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#111118",
                      border: "1px solid #2A2A3A",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                    formatter={(v: number) => [`$${v.toFixed(2)}`]}
                  />
                  <Line
                    type="monotone"
                    dataKey="strategy"
                    stroke="#3B82F6"
                    strokeWidth={2}
                    dot={false}
                    name="Strategy"
                  />
                  <Line
                    type="monotone"
                    dataKey="spy"
                    stroke="#55557A"
                    strokeWidth={1.5}
                    strokeDasharray="6 3"
                    dot={false}
                    name="SPY"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Trades log */}
          {result.trades.length > 0 && (
            <div className="card p-0 overflow-hidden">
              <div className="px-5 py-4 border-b border-border">
                <h3 className="text-sm font-semibold">Trades</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border">
                      {["Entry Date", "Entry Price", "Exit Date", "Exit Price", "P&L %"].map((h) => (
                        <th key={h} className="px-4 py-2.5 text-left text-text-muted font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.trades.slice(0, 20).map((trade, i) => (
                      <tr
                        key={i}
                        className={clsx(
                          "border-b border-border last:border-0",
                          result.best_trade?.entry_date === trade.entry_date && "bg-accent-green/5",
                          result.worst_trade?.entry_date === trade.entry_date && "bg-accent-red/5"
                        )}
                      >
                        <td className="px-4 py-2.5 price">{trade.entry_date}</td>
                        <td className="px-4 py-2.5 price">${trade.entry_price.toFixed(2)}</td>
                        <td className="px-4 py-2.5 price">{trade.exit_date ?? "Open"}</td>
                        <td className="px-4 py-2.5 price">
                          {trade.exit_price ? `$${trade.exit_price.toFixed(2)}` : "—"}
                        </td>
                        <td className={clsx("px-4 py-2.5 price font-medium",
                          trade.pnl_pct >= 0 ? "text-accent-green" : "text-accent-red"
                        )}>
                          {trade.pnl_pct >= 0 ? "+" : ""}{trade.pnl_pct.toFixed(2)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* History */}
      {history.length > 0 && !result && (
        <div className="card p-0 overflow-hidden">
          <div className="px-5 py-4 border-b border-border">
            <h3 className="text-sm font-semibold">Past Backtests</h3>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border">
                {["Ticker", "Strategy", "Period", "Return", "Status"].map((h) => (
                  <th key={h} className="px-4 py-2.5 text-left text-text-muted font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.map((job: any) => (
                <tr key={job.id} className="border-b border-border last:border-0 hover:bg-surface-high cursor-pointer"
                  onClick={() => backtestApi.getResult(job.id).then(({ data }) => data.result && setResult(data.result))}>
                  <td className="px-4 py-2.5 price font-semibold">{job.symbol}</td>
                  <td className="px-4 py-2.5 text-text-secondary">{job.strategy.replace(/_/g, " ")}</td>
                  <td className="px-4 py-2.5 text-text-muted">{job.start_date} → {job.end_date}</td>
                  <td className={clsx("px-4 py-2.5 price font-medium",
                    job.total_return_pct >= 0 ? "text-accent-green" : "text-accent-red"
                  )}>
                    {job.total_return_pct != null ? `${job.total_return_pct >= 0 ? "+" : ""}${job.total_return_pct.toFixed(1)}%` : "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={job.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, color, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <div className="card text-center">
      <div className={clsx("price text-2xl font-bold mb-1", color ?? "text-text-primary")}>{value}</div>
      <div className="text-xs text-text-muted">{label}</div>
      {sub && <div className="text-2xs text-text-muted mt-0.5">{sub}</div>}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    done: "text-accent-green",
    running: "text-accent-blue",
    queued: "text-accent-amber",
    failed: "text-accent-red",
  };
  return <span className={clsx("text-2xs font-medium", map[status] ?? "text-text-muted")}>{status}</span>;
}

import { HeatmapTimeframe, PaletteMode, ThemeMode } from "@/types/market";

export function formatINR(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const sign = val < 0 ? "-" : "";
  const absVal = Math.abs(val);
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(absVal);
  return `${sign}₹${formatted}`;
}

export function formatPlainNumber(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function formatPriceByAsset(
  val: number | null | undefined,
  symbol?: string,
  assetType?: string
): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const sym = symbol?.toUpperCase();
  if (assetType === "INDEX" || sym === "INDIAVIX" || sym === "US10Y") {
    return formatPlainNumber(val, 2);
  }
  if (sym === "USDINR") {
    return `₹${val.toFixed(2)}`;
  }
  if (sym === "SP500" || sym === "NASDAQ100" || sym === "GOLD" || sym === "SILVER" || sym === "CRUDE" || sym === "BTC" || sym === "ETH") {
    return `$${new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val)}`;
  }
  return formatINR(val, 2);
}

export function formatCr(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(2)} L Cr`;
  }
  if (abs >= 1000) {
    return `${sign}₹${(abs / 1000).toFixed(2)} K Cr`;
  }
  if (abs >= 1) {
    return `${sign}₹${abs.toFixed(1)} Cr`;
  }
  return `${sign}₹${(abs * 100).toFixed(1)} L`;
}

export function formatPct(val: number | null | undefined, signed = true, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const prefix = signed && val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(decimals)}%`;
}

export function formatRelVol(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `${val.toFixed(2)}x`;
}

export function formatIST(isoString: string | null | undefined): string {
  if (!isoString) return "—";
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(dt);
  return `${formatted} IST`;
}

export function getThemeChartColors(theme: ThemeMode, palette: PaletteMode) {
  const isDark = theme === "terminal" || theme === "high-contrast";
  const bg =
    theme === "high-contrast"
      ? "#000000"
      : theme === "terminal"
      ? "#12161c"
      : "#ffffff";
  const text =
    theme === "high-contrast"
      ? "#b8c0cc"
      : theme === "terminal"
      ? "#8b94a3"
      : theme === "winter"
      ? "#526074"
      : "#5c616e";
  const grid =
    theme === "high-contrast"
      ? "#242424"
      : theme === "terminal"
      ? "#1c222b"
      : theme === "winter"
      ? "#e6ecf5"
      : "#ece9e1";
  const border =
    theme === "high-contrast"
      ? "#383838"
      : theme === "terminal"
      ? "#232a35"
      : theme === "winter"
      ? "#dce3ee"
      : "#e4e1d8";
  const gain =
    palette === "blue-orange"
      ? isDark
        ? "#3b82f6"
        : "#2563eb"
      : isDark
      ? "#22c55e"
      : "#15803d";
  const loss =
    palette === "blue-orange"
      ? isDark
        ? "#f97316"
        : "#ea580c"
      : isDark
      ? "#ef4444"
      : "#dc2626";
  const accent = isDark ? "#60a5fa" : "#1d4ed8";

  return { isDark, bg, text, grid, border, gain, loss, accent };
}

export function getHeatmapScaleMax(timeframe: HeatmapTimeframe): number {
  switch (timeframe) {
    case "1d":
      return 5;
    case "5d":
      return 10;
    case "1m":
      return 15;
    case "3m":
      return 25;
    case "ytd":
    case "1y":
      return 40;
    default:
      return 5;
  }
}

export function getHeatmapTileColor(
  changePct: number | null | undefined,
  timeframe: HeatmapTimeframe,
  theme: ThemeMode,
  palette: PaletteMode
): { bg: string; text: string } {
  const isDark = theme === "terminal" || theme === "high-contrast";

  if (changePct === null || changePct === undefined || Number.isNaN(changePct)) {
    return {
      bg: isDark ? "#1e242e" : "#e7e5df",
      text: isDark ? "#cbd5e1" : "#334155",
    };
  }

  const maxAbs = getHeatmapScaleMax(timeframe);
  const clamped = Math.max(-maxAbs, Math.min(maxAbs, changePct));
  const ratio = Math.abs(clamped) / maxAbs;

  if (Math.abs(changePct) < 0.05) {
    return {
      bg: isDark ? "#232a35" : "#dedad0",
      text: isDark ? "#e2e8f0" : "#1e293b",
    };
  }

  const isPos = changePct > 0;
  // Interpolate saturation/lightness smoothly for ChartRow-style legible tiles
  if (palette === "blue-orange") {
    if (isPos) {
      const l = isDark ? 24 + ratio * 22 : 86 - ratio * 42;
      const s = 68 + ratio * 18;
      return {
        bg: `hsl(217, ${s.toFixed(0)}%, ${l.toFixed(0)}%)`,
        text: isDark || ratio > 0.35 ? "#ffffff" : "#0f172a",
      };
    } else {
      const l = isDark ? 24 + ratio * 22 : 86 - ratio * 40;
      const s = 72 + ratio * 18;
      return {
        bg: `hsl(24, ${s.toFixed(0)}%, ${l.toFixed(0)}%)`,
        text: isDark || ratio > 0.35 ? "#ffffff" : "#1c1917",
      };
    }
  }

  // Default green-red palette
  if (isPos) {
    const l = isDark ? 22 + ratio * 20 : 86 - ratio * 48;
    const s = 54 + ratio * 22;
    return {
      bg: `hsl(142, ${s.toFixed(0)}%, ${l.toFixed(0)}%)`,
      text: isDark || ratio > 0.3 ? "#ffffff" : "#052e16",
    };
  } else {
    const l = isDark ? 24 + ratio * 22 : 87 - ratio * 44;
    const s = 62 + ratio * 22;
    return {
      bg: `hsl(0, ${s.toFixed(0)}%, ${l.toFixed(0)}%)`,
      text: isDark || ratio > 0.32 ? "#ffffff" : "#450a0a",
    };
  }
}

"use client";

import { useId } from "react";

interface SparklineProps {
  data: number[] | null | undefined;
  prevClose?: number | null;
  changePct?: number | null;
  width?: number;
  height?: number;
  className?: string;
}

export function Sparkline({
  data,
  prevClose,
  changePct,
  width = 88,
  height = 28,
  className = "",
}: SparklineProps) {
  const gradId = useId();

  if (!data || data.length < 2) {
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={className}
        aria-hidden="true"
      >
        <line
          x1={2}
          y1={height / 2}
          x2={width - 2}
          y2={height / 2}
          stroke="var(--border-strong)"
          strokeWidth={1}
          strokeDasharray="2 2"
        />
      </svg>
    );
  }

  const first = data[0];
  const last = data[data.length - 1];
  const isUp = changePct != null ? changePct >= 0 : last >= first;
  const strokeColor = isUp ? "var(--gain)" : "var(--loss)";

  const minVal = Math.min(...data, ...(prevClose != null ? [prevClose] : []));
  const maxVal = Math.max(...data, ...(prevClose != null ? [prevClose] : []));
  const span = maxVal - minVal || 1;
  const padX = 2;
  const padY = 3;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const points = data.map((val, idx) => {
    const x = padX + (idx / (data.length - 1)) * usableW;
    const y = padY + (1 - (val - minVal) / span) * usableH;
    return { x, y };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;
  const lastPt = points[points.length - 1];

  const prevY =
    prevClose != null ? padY + (1 - (prevClose - minVal) / span) * usableH : null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {prevY !== null && Number.isFinite(prevY) && (
        <line
          x1={padX}
          y1={prevY}
          x2={width - padX}
          y2={prevY}
          stroke="var(--muted)"
          strokeWidth={0.8}
          strokeDasharray="2 2"
          opacity={0.55}
        />
      )}

      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={strokeColor} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastPt.x} cy={lastPt.y} r={1.8} fill={strokeColor} />
    </svg>
  );
}

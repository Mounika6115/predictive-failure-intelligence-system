import React from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { isNum } from "../../lib/format.js";

const GRID = "#edf1f7";
const TICK = { fill: "#7b8ba3", fontSize: 11 };

export function ChartTooltip({ active, payload, label, unit = "%", digits = 1, labelFormatter }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((entry) => entry.value != null && !Array.isArray(entry.value));
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-label">{labelFormatter ? labelFormatter(label) : label}</div>
      {rows.map((entry) => (
        <div className="chart-tooltip-row" key={`${entry.name}-${entry.dataKey}`}>
          <span className="chart-tooltip-dot" style={{ background: entry.color || entry.stroke || "var(--primary)" }} />
          <span>{entry.name}</span>
          <strong>
            {typeof entry.value === "number" ? `${entry.value.toFixed(digits)}${unit}` : String(entry.value)}
          </strong>
        </div>
      ))}
    </div>
  );
}

export function ChartLegend({ items }) {
  return (
    <div className="chart-legend">
      {items.map((item) => (
        <span key={item.label}>
          <i style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

export function RiskTrendChart({ data, thresholds, height = 260, showLegend = true }) {
  const med = (thresholds?.medium ?? 0.1) * 100;
  const high = (thresholds?.high ?? 0.45) * 100;
  const chartData = (data || []).map((point) => ({
    ...point,
    band: isNum(point.lo) && isNum(point.hi) ? [point.lo, point.hi] : null,
  }));
  return (
    <div className="chart-frame">
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={chartData} margin={{ top: 8, right: 10, bottom: 0, left: -14 }}>
          <defs>
            <linearGradient id="riskAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4f7df3" stopOpacity={0.24} />
              <stop offset="100%" stopColor="#4f7df3" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <ReferenceArea y1={0} y2={med} fill="#22c55e" fillOpacity={0.06} />
          <ReferenceArea y1={med} y2={high} fill="#f59e0b" fillOpacity={0.09} />
          <ReferenceArea y1={high} y2={100} fill="#ef4444" fillOpacity={0.09} />
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="t" tick={TICK} minTickGap={42} tickLine={false} axisLine={false} />
          <YAxis domain={[0, 100]} tick={TICK} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} width={48} />
          <Tooltip content={<ChartTooltip labelFormatter={(value) => `Time ${value}`} />} />
          <Area
            type="monotone"
            dataKey="band"
            name="80% interval"
            stroke="none"
            fill="url(#riskAreaFill)"
            isAnimationActive
            animationDuration={420}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="prob"
            name="Failure probability"
            stroke="#2d5fe0"
            strokeWidth={2.2}
            dot={false}
            isAnimationActive
            animationDuration={420}
            connectNulls
          />
          <ReferenceLine y={med} stroke="#f59e0b" strokeDasharray="4 4" strokeOpacity={0.7} />
          <ReferenceLine y={high} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity={0.7} />
        </ComposedChart>
      </ResponsiveContainer>
      {showLegend ? (
        <div className="chart-legend chart-legend-zones">
          <span>
            <i style={{ background: "#22c55e" }} /> Low
          </span>
          <span>
            <i style={{ background: "#f59e0b" }} /> Medium
          </span>
          <span>
            <i style={{ background: "#ef4444" }} /> High
          </span>
          <span className="chart-legend-note">
            Shading shows the current model cut-offs ({med.toFixed(0)}% / {high.toFixed(0)}%); the band is the 80% member-disagreement interval.
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function ResourceTrendChart({ data, series, height = 250, showLegend = true }) {
  return (
    <div className="chart-frame">
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data || []} margin={{ top: 8, right: 10, bottom: 0, left: -14 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="t" tick={TICK} minTickGap={42} tickLine={false} axisLine={false} />
          <YAxis domain={[0, 100]} tick={TICK} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} width={46} />
          <Tooltip content={<ChartTooltip labelFormatter={(value) => `Time ${value}`} />} />
          {series.map((line) => (
            <Line
              key={line.key}
              type="monotone"
              dataKey={line.key}
              name={line.label}
              stroke={line.color}
              strokeWidth={2}
              dot={false}
              isAnimationActive
              animationDuration={420}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
      {showLegend ? <ChartLegend items={series} /> : null}
    </div>
  );
}

export function LatencyTrendChart({ data, height = 170, limit = 2000 }) {
  return (
    <div className="chart-frame">
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data || []} margin={{ top: 8, right: 10, bottom: 0, left: -6 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="t" tick={TICK} minTickGap={42} tickLine={false} axisLine={false} />
          <YAxis tick={TICK} tickFormatter={(v) => `${Math.round(v)}`} tickLine={false} axisLine={false} width={46} />
          <Tooltip content={<ChartTooltip unit=" ms" digits={0} labelFormatter={(value) => `Time ${value}`} />} />
          <ReferenceLine y={limit} stroke="#ef4444" strokeDasharray="5 4" ifOverflow="extendDomain" />
          <Line
            type="monotone"
            dataKey="latency"
            name="Response time"
            stroke="#0f766e"
            strokeWidth={2}
            dot={false}
            isAnimationActive
            animationDuration={420}
          />
        </LineChart>
      </ResponsiveContainer>
      <div className="chart-legend">
        <span>
          <i style={{ background: "#0f766e" }} /> Response time (ms)
        </span>
        <span>
          <i style={{ background: "#ef4444" }} /> Failure limit ({limit.toLocaleString()} ms)
        </span>
      </div>
    </div>
  );
}

export function TrafficSweepChart({ data, currentMultiplier = 1, height = 220 }) {
  const chartData = (data || []).map((point) => ({ ...point, p: isNum(point.probability) ? +(point.probability * 100).toFixed(1) : null }));
  return (
    <div className="chart-frame">
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: -14 }}>
          <defs>
            <linearGradient id="sweepFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7c3aed" stopOpacity={0.2} />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="traffic_multiplier"
            tick={TICK}
            tickFormatter={(v) => `${v}×`}
            tickLine={false}
            axisLine={false}
          />
          <YAxis domain={[0, 100]} tick={TICK} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} width={46} />
          <Tooltip
            content={<ChartTooltip labelFormatter={(value) => `Traffic ${value}×`} />}
          />
          <Area type="monotone" dataKey="p" name="Failure probability" stroke="none" fill="url(#sweepFill)" isAnimationActive animationDuration={420} />
          <Line type="monotone" dataKey="p" name="Failure probability" stroke="#7c3aed" strokeWidth={2.2} dot={{ r: 2 }} isAnimationActive animationDuration={420} />
          <ReferenceLine x={currentMultiplier} stroke="#7c3aed" strokeDasharray="5 4" />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ReliabilityChart({ curve = [], height = 200 }) {
  const data = curve.map((point) => ({
    bucket: `${Math.round(point.mean_predicted * 100)}%`,
    predicted: +(point.mean_predicted * 100).toFixed(1),
    observed: +(point.observed_rate * 100).toFixed(1),
    n: point.n,
  }));
  return (
    <div className="chart-frame">
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 10, bottom: 0, left: -14 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="bucket" tick={TICK} tickLine={false} axisLine={false} />
          <YAxis domain={[0, 100]} tick={TICK} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} width={46} />
          <Tooltip content={<ChartTooltip labelFormatter={(value) => `Predicted bucket ${value}`} />} />
          <Bar dataKey="observed" name="Observed failure rate" fill="#4f7df3" radius={[4, 4, 0, 0]} isAnimationActive animationDuration={420} />
          <Line type="linear" dataKey="predicted" name="Mean predicted" stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} isAnimationActive animationDuration={420} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Sparkline({ values = [], color = "#4f7df3", width = 92, height = 30 }) {
  const clean = values.filter((v) => isNum(v));
  if (clean.length < 2) return <span className="sparkline-empty" />;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const points = clean
    .map((value, index) => {
      const x = (index / (clean.length - 1)) * (width - 2) + 1;
      const y = height - 2 - ((value - min) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MiniBars({ values = [], color = "#4f7df3", width = 92, height = 30 }) {
  const clean = values.filter((v) => isNum(v));
  if (!clean.length) return <span className="sparkline-empty" />;
  const max = Math.max(...clean, 1);
  const gap = 2;
  const barWidth = Math.max(1, (width - gap * (clean.length - 1)) / clean.length);
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {clean.map((value, index) => {
        const h = Math.max(1, (value / max) * (height - 2));
        return (
          <rect
            key={index}
            x={index * (barWidth + gap)}
            y={height - h}
            width={barWidth}
            height={h}
            rx={1}
            fill={color}
            opacity={0.35 + (0.65 * index) / Math.max(clean.length - 1, 1)}
          />
        );
      })}
    </svg>
  );
}

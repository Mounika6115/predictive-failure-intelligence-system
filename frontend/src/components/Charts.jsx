import React from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const TILES = [
  ["cpu", "CPU", "%"], ["mem", "Memory", "%"], ["disk", "Disk", "%"],
  ["db_pct", "DB connections", "%"], ["latency_ms", "Response time", " ms"],
];

export function MetricTiles({ metrics }) {
  return (
    <div className="tiles">
      {TILES.map(([k, label, unit]) => {
        const v = metrics?.[k];
        const pct = k === "latency_ms" ? Math.min((v ?? 0) / 20, 100) : v ?? 0;
        return (
          <div className="panel tile" key={k}>
            <div className="label">{label}</div>
            <div className="val">{v == null ? "–" : `${k === "latency_ms" ? Math.round(v) : v.toFixed(1)}${unit}`}</div>
            <div className="bar"><i className={pct > 90 ? "hot" : pct > 75 ? "warm" : ""} style={{ width: `${pct}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}

const tick = { fontSize: 11, fill: "#5a6b79" };

/** The "risk runway": probability moving through shaded Low / Medium / High zones. */
export function RiskRunway({ history, thresholds }) {
  const med = (thresholds?.medium ?? 0.1) * 100, high = (thresholds?.high ?? 0.45) * 100;
  const data = history.map((h) => ({ ...h, band: h.lo != null ? [h.lo, h.hi] : null }));
  return (
    <section className="panel">
      <h2>Risk over time</h2>
      <ResponsiveContainer width="100%" height={230}>
        <AreaChart data={data} margin={{ left: -10, right: 8, top: 6 }}>
          <ReferenceArea y1={0} y2={med} fill="#2f8f5b" fillOpacity={0.08} />
          <ReferenceArea y1={med} y2={high} fill="#c98a06" fillOpacity={0.12} />
          <ReferenceArea y1={high} y2={100} fill="#c93a2e" fillOpacity={0.12} />
          <CartesianGrid stroke="#e3e9ee" vertical={false} />
          <XAxis dataKey="t" tick={tick} minTickGap={40} />
          <YAxis domain={[0, 100]} tick={tick} unit="%" />
          <Tooltip formatter={(v) => (Array.isArray(v) ? `${v[0]}% to ${v[1]}%` : `${v}%`)} />
          <Area dataKey="band" stroke="none" fill="#14222e" fillOpacity={0.15} name="80% range" isAnimationActive animationDuration={420} />
          <Area dataKey="prob" stroke="#14222e" strokeWidth={2} fill="none" name="Failure probability" isAnimationActive animationDuration={420} connectNulls />
        </AreaChart>
      </ResponsiveContainer>
      <div className="note">Shaded zones: Low, Medium, High. Cut-offs were chosen on validation data, not by hand.</div>
    </section>
  );
}

export function ResourceCharts({ history }) {
  return (
    <section className="panel">
      <h2>Live metrics</h2>
      <ResponsiveContainer width="100%" height={170}>
        <LineChart data={history} margin={{ left: -10, right: 8 }}>
          <CartesianGrid stroke="#e3e9ee" vertical={false} />
          <XAxis dataKey="t" tick={tick} minTickGap={40} />
          <YAxis domain={[0, 100]} tick={tick} unit="%" />
          <Tooltip />
          <Line dataKey="cpu" name="CPU" stroke="#0b6e8a" dot={false} strokeWidth={2} isAnimationActive animationDuration={420} />
          <Line dataKey="mem" name="Memory" stroke="#c93a2e" dot={false} strokeWidth={2} isAnimationActive animationDuration={420} />
          <Line dataKey="disk" name="Disk" stroke="#7d8b97" dot={false} strokeWidth={2} isAnimationActive animationDuration={420} />
          <Line dataKey="db_pct" name="DB connections" stroke="#c98a06" dot={false} strokeWidth={2} isAnimationActive animationDuration={420} />
        </LineChart>
      </ResponsiveContainer>
      <div className="note">Blue CPU, red memory, grey disk, amber database connections</div>
      <ResponsiveContainer width="100%" height={110}>
        <LineChart data={history} margin={{ left: -10, right: 8, top: 8 }}>
          <XAxis dataKey="t" hide />
          <YAxis tick={tick} unit=" ms" />
          <Tooltip formatter={(v) => `${Math.round(v)} ms`} />
          <ReferenceLine y={2000} stroke="#c93a2e" strokeDasharray="4 3" />
          <Line dataKey="latency" name="Response time" stroke="#14222e" dot={false} strokeWidth={2} isAnimationActive animationDuration={420} />
        </LineChart>
      </ResponsiveContainer>
      <div className="note">Response time (dashed line marks the 2,000 ms failure limit)</div>
    </section>
  );
}

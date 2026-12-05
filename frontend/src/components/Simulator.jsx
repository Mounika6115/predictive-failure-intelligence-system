import React, { useEffect, useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { postJSON } from "../api.js";

function Slider({ label, value, min, max, step, unit, onChange }) {
  return (
    <div className="slider">
      <label><span>{label}</span><b>{value}{unit}</b></label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} aria-label={label} />
    </div>
  );
}

export default function Simulator({ metrics }) {
  const [s, setS] = useState({ cpu_pct: 40, mem_pct: 55, db_connections: 30, traffic_multiplier: 1, trend: "steady" });
  const [res, setRes] = useState(null);
  const [error, setError] = useState("");
  const seeded = useRef(false);

  useEffect(() => {   // start the sliders at the current real state, once
    if (metrics && !seeded.current) {
      seeded.current = true;
      setS((x) => ({ ...x, cpu_pct: Math.round(metrics.cpu), mem_pct: Math.round(metrics.mem), db_connections: Math.round(metrics.db_connections ?? 0) }));
    }
  }, [metrics]);

  useEffect(() => {   // debounce so dragging a slider does not spam the API
    const id = setTimeout(() => postJSON("/api/simulate", s).then((r) => { setRes(r); setError(""); }).catch((e) => setError(e.message)), 250);
    return () => clearTimeout(id);
  }, [s]);

  const set = (k) => (v) => setS((x) => ({ ...x, [k]: v }));
  const card = (title, r) => (
    <div>
      <div className="note">{title}</div>
      <div className="p">{(r.probability * 100).toFixed(1)}%</div>
      <span className={`badge ${r.risk_level}`}>{r.risk_level} risk</span>
      <div className="note" style={{ marginTop: 6 }}>CPU {r.conditions.cpu}% · memory {r.conditions.mem}% · DB {r.conditions.db_pct}% · response {Math.round(r.conditions.latency_ms)} ms</div>
    </div>
  );
  return (
    <section className="panel">
      <h2>What-if simulation <span className="badge synthetic">simulated</span></h2>
      <div className="sim-grid">
        <div>
          <Slider label="CPU load" value={s.cpu_pct} min={0} max={100} step={1} unit="%" onChange={set("cpu_pct")} />
          <Slider label="Memory usage" value={s.mem_pct} min={0} max={100} step={1} unit="%" onChange={set("mem_pct")} />
          <Slider label="Database connections" value={s.db_connections} min={0} max={100} step={1} unit="" onChange={set("db_connections")} />
          <Slider label="Server traffic" value={s.traffic_multiplier} min={0.5} max={4} step={0.1} unit="×" onChange={set("traffic_multiplier")} />
          <div className="seg" role="group" aria-label="Trend">
            {["steady", "rising"].map((t) => <button key={t} className={s.trend === t ? "on" : ""} onClick={() => set("trend")(t)}>{t === "steady" ? "Held steady" : "Rising to this level"}</button>)}
          </div>
        </div>
        <div>
          {error && <p className="note">Could not simulate: {error}</p>}
          {res && (
            <>
              <div className="compare">
                {card("Current state, held steady", res.baseline)}
                {card("Your scenario", res.scenario)}
              </div>
              <p>Risk changes by <b>{res.delta_probability >= 0 ? "+" : ""}{(res.delta_probability * 100).toFixed(1)} points</b> compared with the current state.</p>
              <ResponsiveContainer width="100%" height={170}>
                <LineChart data={res.sweep.map((x) => ({ ...x, p: +(x.probability * 100).toFixed(1) }))} margin={{ left: -10, right: 8, top: 8 }}>
                  <CartesianGrid stroke="#e3e9ee" vertical={false} />
                  <XAxis dataKey="traffic_multiplier" tickFormatter={(v) => `${v}×`} tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => `${v}%`} labelFormatter={(v) => `Traffic ${v}×`} />
                  <ReferenceLine x={s.traffic_multiplier} stroke="#0b6e8a" strokeDasharray="4 3" />
                  <Line dataKey="p" stroke="#14222e" strokeWidth={2} dot={{ r: 2 }} name="Failure probability" isAnimationActive animationDuration={420} />
                </LineChart>
              </ResponsiveContainer>
              <div className="note">Failure risk as traffic grows, keeping your other sliders. {res.label}. Assumptions: {res.assumptions.join("; ")}.</div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

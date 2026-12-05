import React from "react";

export default function RiskPanel({ prediction }) {
  if (!prediction || prediction.status === "warming_up") {
    return (
      <section className="panel risk">
        <h2>Failure risk</h2>
        <p className="empty">Collecting about a minute of history before the first prediction.</p>
      </section>
    );
  }
  const p = prediction;
  const pct = (x) => (x * 100).toFixed(0);
  return (
    <section className={`panel risk ${p.risk_level}`} aria-live="polite">
      <h2>Chance of failure in the next {p.horizon_minutes} minutes</h2>
      <div className="big">{(p.probability * 100).toFixed(1)}%</div>
      <div className="level">{p.risk_level[0].toUpperCase() + p.risk_level.slice(1)} risk</div>
      <div className="range" title="80% interval from model disagreement">
        <div className="span" style={{ left: `${p.interval_low * 100}%`, width: `${Math.max((p.interval_high - p.interval_low) * 100, 1)}%` }} />
      </div>
      <div className="note">Likely range {pct(p.interval_low)}% to {pct(p.interval_high)}%</div>
      <dl className="facts">
        <dt>Confidence</dt><dd>{pct(p.confidence)}%{p.warming_up ? " (still gathering history)" : ""}</dd>
        <dt>Time to limit</dt>
        <dd>{p.eta ? `about ${p.eta.minutes} min until ${p.eta.label.toLowerCase()} hits its limit, if the trend continues` : "No limit approaching on current trends"}</dd>
        <dt>Unusual behaviour</dt><dd>{p.anomaly.flag ? "Yes, differs from healthy patterns" : "No"}</dd>
      </dl>
      <p className="note" style={{ marginTop: 12 }}>Probability comes from the trained model, never from the language model. It was trained on <span className="badge synthetic">synthetic data</span></p>
    </section>
  );
}

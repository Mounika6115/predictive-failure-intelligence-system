import React from "react";
import { clamp, fmtProbability, isNum, riskMeta } from "../../lib/format.js";

export function SemiGauge({ value = 0, tone = "ok", caption = "Failure probability", footer, size = "lg" }) {
  const safe = clamp(Number(value) || 0, 0, 100);
  return (
    <div className={`semi-gauge semi-gauge-${tone} semi-gauge-${size}`}>
      <svg viewBox="0 0 240 142" role="img" aria-label={`${safe.toFixed(1)}% ${caption}`}>
        <path className="semi-gauge-track" d="M20 122 A100 100 0 0 1 220 122" pathLength="100" />
        <path
          className="semi-gauge-fill"
          d="M20 122 A100 100 0 0 1 220 122"
          pathLength="100"
          strokeDasharray={`${safe} ${100 - safe}`}
        />
      </svg>
      <div className="semi-gauge-center">
        <span className="semi-gauge-value">
          {safe.toFixed(1)}
          <small>%</small>
        </span>
        <span className="semi-gauge-caption">{caption}</span>
      </div>
      <div className="semi-gauge-scale">
        <span>0%</span>
        <span>50%</span>
        <span>100%</span>
      </div>
      {footer ? <div className="semi-gauge-footer">{footer}</div> : null}
    </div>
  );
}

export function RiskGauge({ prediction, compact = false }) {
  const level = prediction?.status === "warming_up" ? "none" : prediction?.risk_level || "none";
  const meta = riskMeta(level);
  const probability = isNum(prediction?.probability) ? prediction.probability * 100 : 0;
  return (
    <div className={`risk-gauge-wrap ${compact ? "is-compact" : ""}`.trim()}>
      <SemiGauge
        value={prediction?.status === "warming_up" ? 0 : probability}
        tone={meta.tone}
        caption={`failure risk / ${prediction?.horizon_minutes ?? 15} min`}
      />
      <div className="risk-gauge-meta">
        <span className={`risk-level risk-level-${meta.tone}`}>{meta.label}</span>
        {!compact && prediction && prediction.status !== "warming_up" ? (
          <span className="risk-gauge-range">
            Chance of failure within {prediction.horizon_minutes} minutes · likely range{" "}
            {fmtProbability(prediction.interval_low, 0)}–{fmtProbability(prediction.interval_high, 0)}
          </span>
        ) : null}
        {!compact && (!prediction || prediction.status === "warming_up") ? (
          <span className="risk-gauge-range">Waiting for enough history to score a window.</span>
        ) : null}
      </div>
    </div>
  );
}

export function RiskIntervalBar({ prediction }) {
  if (!prediction || !isNum(prediction.interval_low) || !isNum(prediction.interval_high)) return null;
  const low = clamp(prediction.interval_low * 100, 0, 100);
  const high = clamp(prediction.interval_high * 100, 0, 100);
  const mid = clamp((prediction.probability || 0) * 100, 0, 100);
  return (
    <div className="interval-block">
      <div className="interval-labels">
        <span>Likely range</span>
        <strong>
          {fmtProbability(prediction.interval_low, 0)} – {fmtProbability(prediction.interval_high, 0)}
        </strong>
      </div>
      <div className="interval-track" aria-hidden="true">
        <span className="interval-span" style={{ left: `${low}%`, width: `${Math.max(high - low, 1)}%` }} />
        <span className="interval-marker" style={{ left: `${mid}%` }} />
      </div>
      <div className="interval-scale">
        <span>0%</span>
        <span>50%</span>
        <span>100%</span>
      </div>
    </div>
  );
}

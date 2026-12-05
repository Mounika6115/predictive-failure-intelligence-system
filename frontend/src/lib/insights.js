import { clamp, isNum, fmtPct } from "./format.js";

const CATEGORY = {
  mem: { label: "Memory exhaustion", detail: "Heap or cache growth approaching the memory limit" },
  cpu: { label: "Compute saturation", detail: "CPU utilisation climbing toward queue saturation" },
  disk: { label: "Storage exhaustion", detail: "Disk usage growing toward a write failure" },
  db_pct: { label: "Database pool exhaustion", detail: "Connection pool approaching its maximum" },
  latency_ms: { label: "Latency degradation", detail: "Response time rising above the service objective" },
};

export function failureCategories(prediction) {
  const factors = prediction?.top_factors || [];
  return factors.map((f) => ({
    key: f.metric,
    label: CATEGORY[f.metric]?.label || f.label || f.metric,
    detail: CATEGORY[f.metric]?.detail || "Contributes to the current risk estimate",
    contribution: f.contribution,
    points: Math.round((f.contribution || 0) * 1000) / 10,
    current: f.current,
    unit: f.unit,
    trend: f.trend_per_min,
  }));
}

export function deriveHealth(prediction, metrics, alerts = []) {
  if (!prediction || prediction.status === "warming_up") {
    return {
      score: null,
      label: "Collecting data",
      tone: "neutral",
      detail: "The first prediction appears after about a minute of history.",
    };
  }
  const util = Math.max(
    ...["cpu", "mem", "disk", "db_pct"].map((k) => (isNum(metrics?.[k]) ? metrics[k] : 0)),
    0,
  );
  const probability = isNum(prediction.probability) ? prediction.probability : 0;
  const critical = alerts.filter((a) => a.level === "critical").length;
  const warnings = alerts.filter((a) => a.level === "warning").length;
  const alertPenalty = Math.min(12, critical * 5 + warnings * 2);
  const score = Math.round(clamp(100 - probability * 100 * 0.6 - util * 0.3 - alertPenalty, 0, 100));
  const label = score >= 80 ? "Healthy" : score >= 60 ? "Degraded" : score >= 40 ? "At risk" : "Critical";
  const tone = score >= 80 ? "ok" : score >= 60 ? "warn" : "danger";
  return {
    score,
    label,
    tone,
    detail: `Derived from ML risk (${fmtPct(probability * 100, 1)}), peak resource utilisation (${fmtPct(util, 0)}) and ${alerts.length} stored alert${alerts.length === 1 ? "" : "s"}.`,
  };
}

export function deriveWarnings(prediction, metrics, alerts = []) {
  const out = [];
  const push = (w) => {
    if (!out.some((x) => x.id === w.id)) out.push(w);
  };
  if (prediction && prediction.status !== "warming_up") {
    if (prediction.risk_level === "high") {
      push({
        id: "ml-high",
        level: "critical",
        title: "High failure risk predicted",
        detail: `${fmtPct(prediction.probability * 100, 1)} probability within ${prediction.horizon_minutes} minutes.`,
        source: "ML model",
      });
    } else if (prediction.risk_level === "medium") {
      push({
        id: "ml-medium",
        level: "warning",
        title: "Elevated failure risk",
        detail: `${fmtPct(prediction.probability * 100, 1)} probability within ${prediction.horizon_minutes} minutes.`,
        source: "ML model",
      });
    }
    if (prediction.anomaly?.flag) {
      push({
        id: "anomaly",
        level: "warning",
        title: "Unusual behaviour detected",
        detail: "The Isolation Forest marks the current feature window as different from healthy patterns.",
        source: "Anomaly model",
      });
    }
    if (prediction.eta && prediction.eta.minutes <= 15) {
      push({
        id: "eta",
        level: "warning",
        title: `${prediction.eta.label} may hit its limit`,
        detail: `About ${prediction.eta.minutes} minutes on the current trend (linear extrapolation, not ML).`,
        source: "Trend estimate",
      });
    }
  }
  const checks = [
    ["cpu", 90, "CPU utilisation above 90%"],
    ["mem", 90, "Memory utilisation above 90%"],
    ["disk", 90, "Disk utilisation above 90%"],
    ["db_pct", 85, "Database connections above 85% of the pool"],
    ["latency_ms", 2000, "Response time above the 2,000 ms limit"],
  ];
  for (const [key, limit, title] of checks) {
    const value = metrics?.[key];
    if (isNum(value) && value >= limit) {
      push({
        id: `metric-${key}`,
        level: key === "latency_ms" ? "critical" : "warning",
        title,
        detail: `Current reading: ${key === "latency_ms" ? `${Math.round(value)} ms` : fmtPct(value, 1)}.`,
        source: "Live metrics",
      });
    }
  }
  const latestCritical = alerts.find((a) => a.level === "critical");
  if (latestCritical) {
    push({
      id: "alert-critical",
      level: "critical",
      title: "Critical alert on record",
      detail: latestCritical.message,
      source: "Alert feed",
    });
  }
  return out;
}

export const SEVERITY_META = {
  critical: { label: "Critical", tone: "danger", rank: 3 },
  high: { label: "High risk", tone: "warn", rank: 2 },
  medium: { label: "Medium risk", tone: "info", rank: 1 },
  low: { label: "Low", tone: "neutral", rank: 0 },
};

export function alertSeverity(alert) {
  if (!alert) return "low";
  if (alert.level === "critical") return "critical";
  const m = String(alert.message || "").match(/\b(HIGH|MEDIUM|LOW)\b/);
  if (m) return m[1] === "HIGH" ? "high" : m[1] === "MEDIUM" ? "medium" : "low";
  return alert.level === "warning" ? "high" : "low";
}

const GUIDANCE = [
  { re: /memory|mem\b|heap|oom/i, category: "Memory", action: "Capture a memory profile, compare with the last deploy, and restart instances gradually if growth continues." },
  { re: /database|connection|pool/i, category: "Database", action: "Inspect sessions for idle-in-transaction state, confirm connections are released on error paths, and reduce pool pressure." },
  { re: /disk|storage|logs/i, category: "Storage", action: "Rotate or compress logs, delete temporary files, and verify volume headroom before it reaches zero." },
  { re: /cpu|compute|traffic|load/i, category: "Compute", action: "Scale out or shed non-critical work, then profile the busiest endpoints for hot loops or slow queries." },
  { re: /latency|response|retry|timeout/i, category: "Latency", action: "Identify the saturated dependency first, add retry backoff, and use circuit breakers until response time recovers." },
];

export function alertGuidance(message) {
  const hit = GUIDANCE.find((g) => g.re.test(message || ""));
  return hit
    ? { category: hit.category, action: hit.action, derived: true }
    : { category: "General", action: "Review the related metrics and the current ML risk assessment before taking action.", derived: true };
}

/** Lightweight markdown-ish parser for the LLM/template explanation. */
export function parseExplanation(text) {
  if (!text) return [];
  const sections = [];
  let current = { title: "Summary", lines: [] };
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const m = line.match(/^\*\*([^*]+?)\*\*\s*(.*)$/);
    if (m) {
      if (current.lines.length || current.title !== "Summary") sections.push(current);
      current = { title: m[1].replace(/[:.]$/, "").trim(), lines: m[2] ? [m[2]] : [] };
    } else if (line) {
      current.lines.push(line);
    } else if (current.lines.length && current.lines[current.lines.length - 1] !== "") {
      current.lines.push("");
    }
  }
  if (current.lines.length || current.title !== "Summary") sections.push(current);
  return sections.filter((s) => s.title || s.lines.length);
}

export function findSection(sections, ...keywords) {
  const lowered = keywords.map((k) => k.toLowerCase());
  return sections.find((s) => lowered.some((k) => s.title.toLowerCase().includes(k)));
}

export function listItems(lines = []) {
  return lines
    .map((l) => l.replace(/^(?:\d+[.)]|[-•])\s+/, "").trim())
    .filter((l) => l && !/^\*\*[^*]+\*\*$/.test(l));
}

export function proseText(lines = []) {
  return lines.filter((l) => l && !/^(?:\d+[.)]|[-•])\s+/.test(l)).join(" ").trim();
}

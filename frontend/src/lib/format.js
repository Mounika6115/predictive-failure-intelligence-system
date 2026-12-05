export const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

export function isNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

export function fmtNum(v, digits = 1) {
  if (!isNum(v)) return "—";
  return v.toFixed(digits);
}

export function fmtMetric(v, unit = "", digits = 1) {
  if (!isNum(v)) return "—";
  const n = Number.isInteger(v) && digits > 0 ? v.toFixed(0) : v.toFixed(digits);
  return `${n}${unit}`;
}

/** fraction (0.42) -> "42%" */
export function fmtProbability(v, digits = 1) {
  if (!isNum(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}

/** value already in 0..100 -> "42%" */
export function fmtPct(v, digits = 0) {
  if (!isNum(v)) return "—";
  return `${v.toFixed(digits)}%`;
}

export function fmtClock(ts, withSeconds = true) {
  const d = ts instanceof Date ? ts : new Date(Number(ts) * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: false,
  });
}

export function fmtDateTime(ts) {
  const d = ts instanceof Date ? ts : new Date(Number(ts) * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function fmtRelative(ts) {
  if (!ts) return "—";
  const seconds = Math.max(0, Math.round(Date.now() / 1000 - Number(ts)));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function fmtUptime(seconds) {
  if (!isNum(seconds)) return "—";
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

export const RISK_META = {
  low: { label: "Low risk", tone: "ok", short: "Low" },
  medium: { label: "Medium risk", tone: "warn", short: "Medium" },
  high: { label: "High risk", tone: "danger", short: "High" },
  none: { label: "Awaiting data", tone: "neutral", short: "—" },
};

export function riskMeta(level) {
  return RISK_META[level] || RISK_META.none;
}

export function utilizationTone(value) {
  if (!isNum(value)) return "neutral";
  if (value >= 90) return "danger";
  if (value >= 75) return "warn";
  if (value >= 55) return "info";
  return "ok";
}

export function rangeLabel(seconds) {
  if (seconds >= 3600) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 60)}m`;
}

export function humanizeMetric(key) {
  return {
    cpu: "CPU usage",
    mem: "Memory usage",
    disk: "Disk usage",
    latency_ms: "Response time",
    db_pct: "Database connections",
    db_connections: "DB connections",
  }[key] || key;
}

export function toPoint(row) {
  return {
    ...row,
    t: fmtClock(row.ts),
    latency: isNum(row.latency) ? row.latency : row.latency_ms,
    prob: isNum(row.probability)
      ? +(row.probability * 100).toFixed(1)
      : isNum(row.prob)
        ? row.prob
        : undefined,
    lo: isNum(row.interval_low) ? +(row.interval_low * 100).toFixed(1) : row.lo,
    hi: isNum(row.interval_high) ? +(row.interval_high * 100).toFixed(1) : row.hi,
  };
}

export function mergeSeries(...series) {
  const byTs = new Map();
  for (const rows of series) {
    for (const row of rows || []) {
      if (!row || !isNum(row.ts)) continue;
      byTs.set(Math.round(row.ts), { ...(byTs.get(Math.round(row.ts)) || {}), ...row });
    }
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

/** Keep charts fast when the backend returns a long window. */
export function downsampleSeries(rows, maxPoints = 360) {
  if (!rows || rows.length <= maxPoints) return rows || [];
  const stride = Math.ceil(rows.length / maxPoints);
  const out = [];
  for (let index = 0; index < rows.length; index += stride) out.push(rows[index]);
  const last = rows[rows.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

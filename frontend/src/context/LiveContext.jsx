import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getJSON } from "../api.js";
import { usePreferences } from "../hooks/usePreferences.js";
import { fmtClock, isNum } from "../lib/format.js";

const LiveContext = createContext(null);
const MAX_POINTS = 900;
const SEEN_KEY = "pfis.alertsSeen";

function mergeAlerts(previous, incoming, limit = 120) {
  const seen = new Map();
  for (const alert of [...incoming, ...previous]) {
    if (!alert) continue;
    const key = `${Math.round(Number(alert.ts) || 0)}|${alert.message || ""}`;
    if (!seen.has(key)) seen.set(key, alert);
  }
  return [...seen.values()].sort((a, b) => b.ts - a.ts).slice(0, limit);
}

function upsertPoint(points, point) {
  const key = Math.round(Number(point.ts));
  const index = points.findIndex((p) => Math.round(Number(p.ts)) === key);
  const next = index >= 0 ? [...points.slice(0, index), { ...points[index], ...point }, ...points.slice(index + 1)] : [...points, point];
  return next.slice(-MAX_POINTS);
}

function metricPoint(row) {
  return {
    ...row,
    ts: Number(row.ts),
    t: fmtClock(row.ts),
    latency: row.latency_ms,
    prob: isNum(row.probability) ? +(row.probability * 100).toFixed(1) : undefined,
  };
}

export function LiveProvider({ children }) {
  const { prefs } = usePreferences();
  const [history, setHistory] = useState([]);
  const [latest, setLatest] = useState(null);
  const [connected, setConnected] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [alertsSeen, setAlertsSeen] = useState(() => Number(localStorage.getItem(SEEN_KEY) || 0));
  const modeRef = useRef(null);
  const wsRef = useRef(null);
  const mounted = useRef(true);

  const loadMetrics = useCallback(async (seconds = 300) => {
    try {
      const data = await getJSON(`/api/metrics?seconds=${seconds}`);
      if (!mounted.current) return;
      setHistory((data.rows || []).map(metricPoint).slice(-MAX_POINTS));
    } catch {
      /* keep the live buffer */
    }
  }, []);

  const refresh = useCallback(async () => {
    const results = await Promise.allSettled([
      getJSON("/api/status"),
      getJSON("/api/alerts?limit=100"),
      getJSON("/api/metrics?seconds=300"),
    ]);
    if (!mounted.current) return;
    const [statusRes, alertsRes, metricsRes] = results;
    if (statusRes.status === "fulfilled") {
      setStatus(statusRes.value);
      setStatusError(false);
    } else {
      setStatusError(true);
    }
    if (alertsRes.status === "fulfilled") {
      setAlerts((prev) => mergeAlerts(prev, alertsRes.value.alerts || []));
    }
    if (metricsRes.status === "fulfilled") {
      setHistory((metricsRes.value.rows || []).map(metricPoint).slice(-MAX_POINTS));
    }
    setLastRefresh(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    const interval = Math.max(5, Number(prefs.statusRefreshSeconds) || 15) * 1000;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      Promise.allSettled([getJSON("/api/status"), getJSON("/api/alerts?limit=100")]).then(([statusRes, alertsRes]) => {
        if (cancelled) return;
        if (statusRes.status === "fulfilled") {
          setStatus(statusRes.value);
          setStatusError(false);
        } else {
          setStatusError(true);
        }
        if (alertsRes.status === "fulfilled") {
          setAlerts((prev) => mergeAlerts(prev, alertsRes.value.alerts || []));
        }
      });
    }, interval);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [prefs.statusRefreshSeconds]);

  useEffect(() => {
    let closed = false;
    let retry;

    const connect = () => {
      if (closed) return;
      const proto = location.protocol === "https:" ? "wss" : "ws";
      let ws;
      try {
        ws = new WebSocket(`${proto}://${location.host}/ws/live`);
      } catch {
        retry = setTimeout(connect, 2500);
        return;
      }
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message.type !== "tick") return;
        if (message.mode !== modeRef.current) {
          modeRef.current = message.mode;
          setHistory([]);
          loadMetrics(300);
        }
        setLatest(message);
        setLastRefresh(Date.now());
        const p = message.prediction;
        const point = metricPoint({
          ts: message.ts,
          ...message.metrics,
          probability: p?.probability,
        });
        setHistory((h) => upsertPoint(h, point));
        if (message.alerts?.length) {
          setAlerts((prev) => mergeAlerts(prev, message.alerts));
        }
      };
      ws.onclose = () => {
        setConnected(false);
        if (!closed) retry = setTimeout(connect, 2500);
      };
      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          /* ignore */
        }
      }
    };
  }, [loadMetrics]);

  const markAlertsRead = useCallback(() => {
    const now = Date.now() / 1000;
    setAlertsSeen(now);
    try {
      localStorage.setItem(SEEN_KEY, String(now));
    } catch {
      /* ignore */
    }
  }, []);

  const unreadAlerts = useMemo(
    () => alerts.filter((a) => Number(a.ts) > alertsSeen).length,
    [alerts, alertsSeen],
  );

  const prediction = latest?.prediction || null;
  const metrics = latest?.metrics || null;
  const mode = latest?.mode || status?.mode || "live";

  const value = {
    history,
    latest,
    prediction,
    metrics,
    connected,
    alerts,
    status,
    statusError,
    loading,
    lastRefresh,
    mode,
    unreadAlerts,
    markAlertsRead,
    refresh,
    loadMetrics,
  };

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive() {
  const context = useContext(LiveContext);
  if (!context) throw new Error("useLive must be used inside LiveProvider");
  return context;
}

import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "../ui/Icon.jsx";
import { RiskBadge, Spinner } from "../ui/Primitives.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useLive } from "../../context/LiveContext.jsx";
import { usePreferences } from "../../hooks/usePreferences.js";
import { postJSON } from "../../api.js";
import { fmtClock } from "../../lib/format.js";
import { roleLabel, userInitials } from "../../lib/user.js";
import { pageMeta } from "../../navigation.js";

const SCENARIOS = [
  ["memory_leak", "Memory leak"],
  ["cpu_saturation", "CPU saturation"],
  ["db_exhaustion", "DB pool exhaustion"],
  ["disk_fill", "Disk filling up"],
  ["latency_spiral", "Latency spiral"],
];

export default function Topbar({ onOpenMobile }) {
  const { mode, connected, prediction, unreadAlerts, markAlertsRead, refresh, lastRefresh } = useLive();
  const { user, logout } = useAuth();
  const { prefs } = usePreferences();
  const [scenario, setScenario] = useState("memory_leak");
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  const meta = pageMeta(location.pathname);
  const riskLevel = prediction?.risk_level || "none";

  useEffect(() => {
    if (!flash) return undefined;
    const id = setTimeout(() => setFlash(""), 4500);
    return () => clearTimeout(id);
  }, [flash]);

  const startReplay = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await postJSON("/api/demo/start", { scenario });
      setFlash(`Replay started · ${result.steps_total ?? "—"} synthetic steps`);
      await refresh();
    } catch (err) {
      setError(err.message || "Could not start replay");
    } finally {
      setBusy(false);
    }
  };

  const stopReplay = async () => {
    setBusy(true);
    setError("");
    try {
      await postJSON("/api/demo/stop");
      setFlash("Returned to live system metrics");
      await refresh();
    } catch (err) {
      setError(err.message || "Could not stop replay");
    } finally {
      setBusy(false);
    }
  };

  const openAlerts = () => {
    markAlertsRead();
    navigate("/alerts");
  };

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      navigate("/login", { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="icon-btn topbar-menu" type="button" onClick={onOpenMobile} aria-label="Open navigation">
          <Icon name="menu" size={20} />
        </button>
        <div className="topbar-title">
          <span className="topbar-breadcrumb">{meta.section}</span>
          <strong>{meta.title}</strong>
        </div>
      </div>

      <div className="topbar-actions">
        {error ? (
          <span className="topbar-flash is-error" role="alert">
            <Icon name="alertCircle" size={14} /> {error}
          </span>
        ) : flash ? (
          <span className="topbar-flash" role="status">
            <Icon name="checkCircle" size={14} /> {flash}
          </span>
        ) : null}

        <div className="topbar-health">
          <span className={`connection-pill ${connected ? "is-online" : "is-offline"}`} title={connected ? "WebSocket live feed connected" : "WebSocket reconnecting"}>
            <span className="connection-dot" />
            <span className="hide-sm">{connected ? "Live" : "Reconnecting"}</span>
          </span>
          <span className={`mode-pill ${mode === "replay" ? "is-replay" : ""}`} title={mode === "replay" ? "Synthetic demo replay" : "Real system metrics"}>
            <Icon name={mode === "replay" ? "flask" : "activity"} size={13} />
            <span className="hide-xs">{mode === "replay" ? "Demo replay" : "Live system"}</span>
          </span>
          <RiskBadge level={riskLevel} className="topbar-risk" />
          {lastRefresh ? <span className="topbar-synced hide-md">Synced {fmtClock(lastRefresh / 1000)}</span> : null}
        </div>

        <div className="topbar-demo">
          {mode === "live" ? (
            <>
              <select
                className="select-compact"
                value={scenario}
                onChange={(event) => setScenario(event.target.value)}
                aria-label="Demo scenario"
                disabled={busy}
              >
                {SCENARIOS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <button className="btn btn-primary btn-sm" type="button" onClick={startReplay} disabled={busy}>
                {busy ? <Spinner size={14} /> : <Icon name="play" size={14} />}
                <span className="hide-sm">Replay a failure</span>
                <span className="show-sm">Replay</span>
              </button>
            </>
          ) : (
            <button className="btn btn-secondary btn-sm" type="button" onClick={stopReplay} disabled={busy}>
              {busy ? <Spinner size={14} /> : <Icon name="stop" size={14} />}
              Back to live
            </button>
          )}
        </div>

        <div className="topbar-tools">
          <button className="icon-btn" type="button" onClick={refresh} aria-label="Refresh data" title="Refresh data">
            <Icon name="refresh" size={17} />
          </button>
          {prefs.notifications ? (
            <button className="icon-btn icon-btn-bell" type="button" onClick={openAlerts} aria-label={`${unreadAlerts} unread alerts`} title="Alert Center">
              <Icon name="bell" size={17} />
              {unreadAlerts > 0 ? <span className="notification-badge">{unreadAlerts > 9 ? "9+" : unreadAlerts}</span> : null}
            </button>
          ) : null}
        </div>

        <div className="topbar-profile" title={user ? `Signed in as ${user.email}` : "Signed in"}>
          <span className="profile-avatar" aria-hidden="true">{userInitials(user)}</span>
          <span className="profile-copy">
            <strong>{user?.display_name || "Signed in"}</strong>
            <small>{roleLabel(user?.role)}</small>
          </span>
          <button
            className="topbar-signout"
            type="button"
            onClick={signOut}
            disabled={signingOut}
            title="Sign out"
            aria-label="Sign out of PFIS"
          >
            {signingOut ? <Spinner size={14} /> : <Icon name="logout" size={16} />}
          </button>
        </div>
      </div>
    </header>
  );
}

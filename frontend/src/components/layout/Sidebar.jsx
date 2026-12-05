import React, { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import Icon from "../ui/Icon.jsx";
import { Spinner } from "../ui/Primitives.jsx";
import { NAV_GROUPS } from "../../navigation.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { useLive } from "../../context/LiveContext.jsx";
import { roleLabel, userInitials } from "../../lib/user.js";

export default function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }) {
  const { connected, mode, status, unreadAlerts } = useLive();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const llm = status?.llm;

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      onCloseMobile();
      navigate("/login", { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <>
      <div className={`mobile-scrim ${mobileOpen ? "is-visible" : ""}`.trim()} onClick={onCloseMobile} aria-hidden="true" />
      <aside className={`sidebar ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`.trim()}>
        <div className="sidebar-brand">
          <div className="brand-mark" aria-hidden="true">
            <span className="brand-mark-core">P</span>
            <span className="brand-mark-pulse" />
          </div>
          <div className="brand-copy">
            <div className="brand-name">
              PFIS<span className="brand-dot">.</span>
            </div>
            <div className="brand-sub">Predictive Failure Intelligence</div>
          </div>
          <button className="icon-btn sidebar-close" type="button" onClick={onCloseMobile} aria-label="Close navigation">
            <Icon name="close" size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Primary navigation">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav-item ${isActive ? "is-active" : ""}`.trim()}
                  onClick={onCloseMobile}
                  title={collapsed ? item.label : undefined}
                >
                  <span className="nav-icon">
                    <Icon name={item.icon} size={19} />
                  </span>
                  <span className="nav-text">{item.label}</span>
                  {item.to === "/alerts" && unreadAlerts > 0 ? <span className="nav-badge">{unreadAlerts > 9 ? "9+" : unreadAlerts}</span> : null}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-status-card">
            <span className={`status-orb ${connected ? "is-online" : "is-offline"}`} />
            <div className="sidebar-status-copy">
              <strong>{connected ? "Live feed connected" : "Reconnecting…"}</strong>
              <small>{mode === "replay" ? "Demo replay · synthetic" : "Live system metrics"}</small>
            </div>
          </div>
          <div className="sidebar-account" title={user ? `${user.email} · ${roleLabel(user.role)}` : "Signed in"}>
            <span className="sidebar-account-avatar" aria-hidden="true">{userInitials(user)}</span>
            <span className="sidebar-account-copy">
              <strong>{user?.display_name || "Signed in"}</strong>
              <small>{user?.email || roleLabel(user?.role)}</small>
            </span>
            <button
              className="sidebar-signout"
              type="button"
              onClick={signOut}
              disabled={signingOut}
              title="Sign out"
              aria-label="Sign out of PFIS"
            >
              {signingOut ? <Spinner size={14} /> : <Icon name="logout" size={15} />}
            </button>
          </div>
          <div className="sidebar-meta">
            <span className="sidebar-meta-row">
              <Icon name="shield" size={14} />
              <span>{llm ? (llm.available ? `LLM: ${llm.model}` : "LLM off · templates") : "LLM check…"}</span>
            </span>
            <span className="sidebar-meta-row">
              <Icon name="layers" size={14} />
              <span>{status ? `${status.documents} incident documents` : "Loading platform…"}</span>
            </span>
          </div>
          <button className="sidebar-collapse" type="button" onClick={onToggleCollapse} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <Icon name={collapsed ? "chevronRight" : "chevronLeft"} size={16} />
            <span>Collapse</span>
          </button>
          <div className="sidebar-version">PFIS Console v1.0 · Local</div>
        </div>
      </aside>
    </>
  );
}

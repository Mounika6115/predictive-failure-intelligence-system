import React from "react";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import AppShell from "./components/layout/AppShell.jsx";
import Icon from "./components/ui/Icon.jsx";
import { Spinner } from "./components/ui/Primitives.jsx";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { LiveProvider } from "./context/LiveContext.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Monitoring from "./pages/Monitoring.jsx";
import Prediction from "./pages/Prediction.jsx";
import IncidentIntelligence from "./pages/IncidentIntelligence.jsx";
import Recommendations from "./pages/Recommendations.jsx";
import SimulationLab from "./pages/SimulationLab.jsx";
import AlertCenter from "./pages/AlertCenter.jsx";
import Settings from "./pages/Settings.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";

function NotFound() {
  return (
    <div className="not-found">
      <div className="not-found-code">404</div>
      <h1>Page not found</h1>
      <p>The requested PFIS workspace route does not exist. Use the navigation to return to a monitored page.</p>
      <Link to="/" className="btn btn-primary">
        Return to Executive Dashboard
      </Link>
    </div>
  );
}

function SessionLoader() {
  return (
    <div className="auth-loading" role="status" aria-live="polite">
      <div className="auth-loading-mark">
        <Icon name="shield" size={22} />
      </div>
      <div>
        <strong>PFIS</strong>
        <span>Verifying secure session…</span>
      </div>
      <Spinner size={18} />
    </div>
  );
}

function ProtectedRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <SessionLoader />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <Outlet />;
}

function PublicOnlyRoute() {
  const { user, loading } = useAuth();
  if (loading) return <SessionLoader />;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}

function AuthenticatedShell() {
  return (
    <LiveProvider>
      <AppShell />
    </LiveProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<PublicOnlyRoute />}>
            <Route path="login" element={<Login />} />
            <Route path="register" element={<Register />} />
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route element={<AuthenticatedShell />}>
              <Route index element={<Dashboard />} />
              <Route path="monitoring" element={<Monitoring />} />
              <Route path="prediction" element={<Prediction />} />
              <Route path="incidents" element={<IncidentIntelligence />} />
              <Route path="recommendations" element={<Recommendations />} />
              <Route path="simulation" element={<SimulationLab />} />
              <Route path="alerts" element={<AlertCenter />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

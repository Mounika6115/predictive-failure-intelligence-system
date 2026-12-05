import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Icon from "../components/ui/Icon.jsx";
import { Spinner } from "../components/ui/Primitives.jsx";
import { useAuth } from "../context/AuthContext.jsx";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function safeRedirect(value) {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) return "/";
  return value;
}

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const emailRef = useRef(null);

  const [email, setEmail] = useState(location.state?.email || "");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [successMessage, setSuccessMessage] = useState(
    location.state?.registrationComplete ? "Account created successfully. Sign in with your new credentials." : "",
  );

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  const validate = () => {
    const errors = {};
    const trimmed = email.trim();
    if (!trimmed) errors.email = "Enter your work email address.";
    else if (!EMAIL_RE.test(trimmed)) errors.email = "Enter a valid email address.";
    if (!password) errors.password = "Enter your password.";
    return errors;
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const errors = validate();
    setFieldErrors(errors);
    setFormError("");
    if (Object.keys(errors).length > 0) return;

    setBusy(true);
    try {
      await login({ email: email.trim(), password, rememberMe });
      navigate(safeRedirect(location.state?.from), { replace: true });
    } catch (err) {
      if (err.status === 401) {
        setFormError("The email or password you entered is incorrect.");
      } else if (err.status === 429) {
        setFormError("Too many failed attempts. Wait a few minutes and try again.");
      } else if (err.status === 503) {
        setFormError("Authentication is disabled on this server. Contact your administrator.");
      } else {
        setFormError(err.message || "Sign-in failed. Check your connection and try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const clearFieldError = (field) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  return (
    <div className="login-shell">
      <div className="login-backdrop" aria-hidden="true">
        <span className="login-orb login-orb-a" />
        <span className="login-orb login-orb-b" />
        <span className="login-grid" />
      </div>

      <section className="login-story" aria-label="About PFIS">
        <div className="login-brand">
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
        </div>

        <div className="login-story-copy">
          <span className="login-eyebrow">
            <span className="login-eyebrow-dot" /> Operational intelligence platform
          </span>
          <h1>
            See failure
            <br />
            before it happens.
          </h1>
          <p>
            One secure workspace for live telemetry, calibrated failure risk, incident retrieval and
            grounded recommendations — running entirely on your infrastructure.
          </p>
        </div>

        <ul className="login-features">
          <li>
            <span className="login-feature-icon">
              <Icon name="brain" size={18} />
            </span>
            <span>
              <strong>Calibrated risk prediction</strong>
              <small>Model-backed probability, interval and lead time.</small>
            </span>
          </li>
          <li>
            <span className="login-feature-icon">
              <Icon name="search" size={18} />
            </span>
            <span>
              <strong>Incident intelligence</strong>
              <small>Retrieval with citations from your own runbooks.</small>
            </span>
          </li>
          <li>
            <span className="login-feature-icon">
              <Icon name="shield" size={18} />
            </span>
            <span>
              <strong>Protected by default</strong>
              <small>Server-side sessions, hashed passwords and audited access.</small>
            </span>
          </li>
        </ul>

        <div className="login-story-foot">
          <span>
            <Icon name="server" size={14} /> Local-first deployment
          </span>
          <span>
            <Icon name="lock" size={14} /> HttpOnly session cookies
          </span>
        </div>
      </section>

      <section className="login-panel" aria-label="Sign in">
        <form className="login-card" onSubmit={onSubmit} noValidate>
          <div className="login-card-head">
            <span className="login-eyebrow login-eyebrow-muted">Secure workspace</span>
            <h2>Welcome Back</h2>
            <p>Sign in to access your Predictive Failure Intelligence Platform.</p>
          </div>

          {formError ? (
            <div className="login-alert" role="alert" aria-live="polite">
              <Icon name="alertCircle" size={17} />
              <span>{formError}</span>
            </div>
          ) : null}
          {successMessage ? (
            <div className="login-success" role="status" aria-live="polite">
              <Icon name="checkCircle" size={17} />
              <span>{successMessage}</span>
            </div>
          ) : null}

          <div className="login-field">
            <label htmlFor="login-email">Email address</label>
            <div className={`login-input ${fieldErrors.email ? "is-invalid" : ""}`.trim()}>
              <Icon name="mail" size={17} />
              <input
                id="login-email"
                ref={emailRef}
                type="email"
                name="email"
                inputMode="email"
                autoComplete="username"
                placeholder="you@company.com"
                value={email}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  clearFieldError("email");
                  setFormError("");
                }}
              />
            </div>
            {fieldErrors.email ? (
              <small className="login-field-error" id="login-email-error">
                {fieldErrors.email}
              </small>
            ) : null}
          </div>

          <div className="login-field">
            <div className="login-field-row">
              <label htmlFor="login-password">Password</label>
              <span className="login-inline-hint">Case-sensitive</span>
            </div>
            <div className={`login-input ${fieldErrors.password ? "is-invalid" : ""}`.trim()}>
              <Icon name="lock" size={17} />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
                onChange={(event) => {
                  setPassword(event.target.value);
                  clearFieldError("password");
                  setFormError("");
                }}
              />
              <button
                className="login-reveal"
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                tabIndex={busy ? -1 : 0}
              >
                <Icon name={showPassword ? "eyeOff" : "eye"} size={17} />
              </button>
            </div>
            {fieldErrors.password ? (
              <small className="login-field-error" id="login-password-error">
                {fieldErrors.password}
              </small>
            ) : null}
          </div>

          <div className="login-options">
            <label className="login-check">
              <input
                type="checkbox"
                checked={rememberMe}
                disabled={busy}
                onChange={(event) => setRememberMe(event.target.checked)}
              />
              <span className="login-check-box" aria-hidden="true">
                <Icon name="check" size={12} />
              </span>
              <span>Remember me on this device</span>
            </label>
            <span className="login-reset-note">Password reset is handled by your administrator</span>
          </div>

          <button className="login-submit" type="submit" disabled={busy}>
            <span className="login-submit-label">
              {busy ? <Spinner size={16} /> : <Icon name="lock" size={16} />}
              <span>{busy ? "Signing in…" : "Sign in"}</span>
            </span>
            {!busy ? <Icon name="arrowRight" size={16} className="login-submit-arrow" /> : null}
          </button>

          <div className="login-create-account">
            <span>New to PFIS?</span>
            <Link to="/register">Create Account</Link>
          </div>

          <div className="login-card-foot">
            <span>
              <Icon name="shield" size={14} /> Credentials are verified on the PFIS server.
            </span>
          </div>
        </form>

        <p className="login-version">PFIS Console v1.0 · Local workspace</p>
      </section>
    </div>
  );
}

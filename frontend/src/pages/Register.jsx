import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "../components/ui/Icon.jsx";
import { Spinner } from "../components/ui/Primitives.jsx";
import { useAuth } from "../context/AuthContext.jsx";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const nameRef = useRef(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const validate = () => {
    const errors = {};
    if (fullName.trim().length < 2) errors.fullName = "Enter your full name.";
    if (!email.trim()) errors.email = "Enter your email address.";
    else if (!EMAIL_RE.test(email.trim())) errors.email = "Enter a valid email address.";
    if (password.length < 10) errors.password = "Password must be at least 10 characters.";
    else if (!/[A-Z]/.test(password)) errors.password = "Add at least one uppercase letter.";
    else if (!/[a-z]/.test(password)) errors.password = "Add at least one lowercase letter.";
    else if (!/[0-9]/.test(password)) errors.password = "Add at least one number.";
    if (!confirmPassword) errors.confirmPassword = "Confirm your password.";
    else if (password !== confirmPassword) errors.confirmPassword = "Passwords do not match.";
    return errors;
  };

  const clearFieldError = (field) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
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
      await register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        confirmPassword,
      });
      navigate("/login", {
        replace: true,
        state: { registrationComplete: true, email: email.trim() },
      });
    } catch (err) {
      if (err.status === 409) {
        setFieldErrors({ email: "An account with this email already exists." });
        setFormError("This email is already registered.");
      } else if (err.status === 400) {
        setFormError(err.message || "Check the account details and try again.");
      } else {
        setFormError(err.message || "Account creation failed. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-shell register-shell">
      <div className="login-backdrop" aria-hidden="true">
        <span className="login-orb login-orb-a" />
        <span className="login-orb login-orb-b" />
        <span className="login-grid" />
      </div>
      <section className="login-story" aria-label="About PFIS">
        <div className="login-brand">
          <div className="brand-mark" aria-hidden="true"><span className="brand-mark-core">P</span><span className="brand-mark-pulse" /></div>
          <div className="brand-copy">
            <div className="brand-name">PFIS<span className="brand-dot">.</span></div>
            <div className="brand-sub">Predictive Failure Intelligence</div>
          </div>
        </div>
        <div className="login-story-copy">
          <span className="login-eyebrow"><span className="login-eyebrow-dot" /> Create your workspace</span>
          <h1>Join the<br />intelligence layer.</h1>
          <p>Open PFIS as a user to monitor systems, explore predictions and collaborate with grounded incident intelligence.</p>
        </div>
      </section>

      <section className="login-panel" aria-label="Create account">
        <form className="login-card register-card" onSubmit={onSubmit} noValidate>
          <div className="login-card-head">
            <span className="login-eyebrow login-eyebrow-muted">New PFIS account</span>
            <h2>Create Account</h2>
            <p>Create a personal account to access the PFIS workspace.</p>
          </div>
          {formError ? <div className="login-alert" role="alert"><Icon name="alertCircle" size={17} /><span>{formError}</span></div> : null}

          {[
            { field: "fullName", label: "Full name", icon: "user", type: "text", value: fullName, setValue: setFullName, placeholder: "Your full name", autoComplete: "name", ref: nameRef },
            { field: "email", label: "Email address", icon: "mail", type: "email", value: email, setValue: setEmail, placeholder: "you@company.com", autoComplete: "email" },
          ].map((item) => (
            <div className="login-field" key={item.field}>
              <label htmlFor={`register-${item.field}`}>{item.label}</label>
              <div className={`login-input ${fieldErrors[item.field] ? "is-invalid" : ""}`.trim()}>
                <Icon name={item.icon} size={17} />
                <input
                  id={`register-${item.field}`}
                  ref={item.ref}
                  type={item.type}
                  value={item.value}
                  placeholder={item.placeholder}
                  autoComplete={item.autoComplete}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors[item.field])}
                  onChange={(event) => {
                    item.setValue(event.target.value);
                    clearFieldError(item.field);
                    setFormError("");
                  }}
                />
              </div>
              {fieldErrors[item.field] ? <small className="login-field-error">{fieldErrors[item.field]}</small> : null}
            </div>
          ))}

          {[
            { field: "password", label: "Password", value: password, setValue: setPassword, placeholder: "At least 10 characters" },
            { field: "confirmPassword", label: "Confirm password", value: confirmPassword, setValue: setConfirmPassword, placeholder: "Re-enter your password" },
          ].map((item) => (
            <div className="login-field" key={item.field}>
              <label htmlFor={`register-${item.field}`}>{item.label}</label>
              <div className={`login-input ${fieldErrors[item.field] ? "is-invalid" : ""}`.trim()}>
                <Icon name="lock" size={17} />
                <input
                  id={`register-${item.field}`}
                  type={showPassword ? "text" : "password"}
                  value={item.value}
                  placeholder={item.placeholder}
                  autoComplete="new-password"
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors[item.field])}
                  onChange={(event) => {
                    item.setValue(event.target.value);
                    clearFieldError(item.field);
                    setFormError("");
                  }}
                />
                {item.field === "password" ? (
                  <button className="login-reveal" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide passwords" : "Show passwords"}>
                    <Icon name={showPassword ? "eyeOff" : "eye"} size={17} />
                  </button>
                ) : null}
              </div>
              {fieldErrors[item.field] ? <small className="login-field-error">{fieldErrors[item.field]}</small> : null}
            </div>
          ))}

          <button className="login-submit" type="submit" disabled={busy}>
            <span className="login-submit-label">{busy ? <Spinner size={16} /> : <Icon name="user" size={16} />}<span>{busy ? "Creating account…" : "Create Account"}</span></span>
          </button>
          <div className="login-create-account"><span>Already have an account?</span><Link to="/login">Sign in</Link></div>
        </form>
      </section>
    </div>
  );
}

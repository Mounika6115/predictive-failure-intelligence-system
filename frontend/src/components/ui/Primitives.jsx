import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import { riskMeta } from "../../lib/format.js";

export function PageHeader({ eyebrow, title, description, actions, children }) {
  return (
    <header className="page-head">
      <div className="page-head-copy">
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="page-head-actions">{actions}</div> : null}
    </header>
  );
}

export function Card({ as: Tag = "section", className = "", children, ...rest }) {
  return (
    <Tag className={`card ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}

export function SectionHeader({ title, subtitle, icon, actions, className = "" }) {
  return (
    <div className={`card-head ${className}`.trim()}>
      <div className="card-head-copy">
        {icon ? (
          <span className="card-head-icon">
            <Icon name={icon} size={18} />
          </span>
        ) : null}
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="card-head-actions">{actions}</div> : null}
    </div>
  );
}

export function Badge({ tone = "neutral", children, dot = false, icon, className = "" }) {
  return (
    <span className={`badge badge-${tone} ${className}`.trim()}>
      {dot ? <span className="badge-dot" aria-hidden="true" /> : null}
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  );
}

export function RiskBadge({ level, className = "" }) {
  const meta = riskMeta(level);
  return (
    <Badge tone={meta.tone} dot className={className}>
      {meta.label}
    </Badge>
  );
}

export function StatCard({ label, value, unit, icon, tone = "neutral", sub, progress, spark, className = "" }) {
  const [displayValue, setDisplayValue] = useState(value);
  const previousValue = useRef(value);

  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplayValue(value);
      previousValue.current = value;
      return;
    }

    const next = typeof value === "number" ? value : Number.parseFloat(value);
    const previous = typeof previousValue.current === "number"
      ? previousValue.current
      : Number.parseFloat(previousValue.current);
    if (!Number.isFinite(next) || !Number.isFinite(previous)) {
      setDisplayValue(value);
      previousValue.current = value;
      return;
    }

    let frame;
    const started = performance.now();
    const decimals = Math.max(
      (String(value).split(".")[1] || "").length,
      (String(previousValue.current).split(".")[1] || "").length,
      0,
    );
    const tick = (now) => {
      const amount = Math.min(1, (now - started) / 420);
      const eased = 1 - Math.pow(1 - amount, 3);
      const current = previous + (next - previous) * eased;
      setDisplayValue(decimals ? current.toFixed(decimals) : String(Math.round(current)));
      if (amount < 1) frame = requestAnimationFrame(tick);
      else previousValue.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return (
    <Card className={`stat-card stat-${tone} ${className}`.trim()}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon ? (
          <span className={`stat-icon tone-${tone}`}>
            <Icon name={icon} size={17} />
          </span>
        ) : null}
      </div>
      <div className="stat-value-row">
        <span className="stat-value">{displayValue ?? "—"}</span>
        {unit ? <span className="stat-unit">{unit}</span> : null}
      </div>
      {typeof progress === "number" ? <ProgressBar value={progress} tone={tone} /> : null}
      <div className="stat-foot">
        <span>{sub || "\u00A0"}</span>
        {spark}
      </div>
    </Card>
  );
}

export function ProgressBar({ value = 0, tone = "info", height = 6, label }) {
  const width = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div
      className={`progress progress-${tone}`}
      style={{ height }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
      aria-label={label}
    >
      <span style={{ width: `${width}%` }} />
    </div>
  );
}

export function Spinner({ size = 16 }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}

export function Skeleton({ height = 16, width = "100%", className = "" }) {
  return <span className={`skeleton ${className}`.trim()} style={{ height, width }} aria-hidden="true" />;
}

export function EmptyState({ icon = "info", title, description, action, compact = false }) {
  return (
    <div className={`empty-state ${compact ? "is-compact" : ""}`.trim()}>
      <span className="empty-state-icon">
        <Icon name={icon} size={compact ? 20 : 26} />
      </span>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({ title = "Unable to load data", message, onRetry }) {
  return (
    <div className="error-state" role="alert">
      <span className="error-state-icon">
        <Icon name="alertTriangle" size={22} />
      </span>
      <div>
        <h3>{title}</h3>
        {message ? <p>{message}</p> : null}
      </div>
      {onRetry ? (
        <button className="btn btn-ghost btn-sm" onClick={onRetry} type="button">
          <Icon name="refresh" size={14} /> Retry
        </button>
      ) : null}
    </div>
  );
}

export function InlineMarkdown({ text = "" }) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, index) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : <React.Fragment key={index}>{part}</React.Fragment>,
  );
}

/** Render the explanation text, keeping simple bullets/numbers as lists. */
export function RichText({ lines = [], className = "" }) {
  const blocks = [];
  let list = null;
  const flush = () => {
    if (list) {
      blocks.push(
        <ul key={`list-${blocks.length}`} className="rich-list">
          {list.map((item, index) => (
            <li key={index}>
              <InlineMarkdown text={item} />
            </li>
          ))}
        </ul>,
      );
      list = null;
    }
  };
  for (const raw of lines) {
    const line = String(raw || "").trim();
    if (!line) {
      flush();
      continue;
    }
    const item = line.match(/^(?:\d+[.)]|[-•])\s+(.*)$/);
    if (item) {
      if (!list) list = [];
      list.push(item[1]);
    } else {
      flush();
      blocks.push(
        <p key={`p-${blocks.length}`}>
          <InlineMarkdown text={line} />
        </p>,
      );
    }
  }
  flush();
  return <div className={`rich-text ${className}`.trim()}>{blocks}</div>;
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={value === option.value ? "is-active" : ""}
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
        >
          {option.icon ? <Icon name={option.icon} size={14} /> : null}
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled = false }) {
  return (
    <label className={`toggle-row ${disabled ? "is-disabled" : ""}`.trim()}>
      <span>
        <strong>{label}</strong>
        {description ? <small>{description}</small> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`toggle ${checked ? "is-on" : ""}`.trim()}
        onClick={() => !disabled && onChange(!checked)}
        disabled={disabled}
      >
        <span />
      </button>
    </label>
  );
}

export function Slider({ label, value, min, max, step = 1, unit = "", onChange, help, minLabel, maxLabel }) {
  return (
    <div className="slider-field">
      <div className="slider-label">
        <span>
          {label}
          {help ? <small>{help}</small> : null}
        </span>
        <strong>
          {value}
          {unit}
        </strong>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
      <div className="slider-scale">
        <span>{minLabel ?? `${min}${unit}`}</span>
        <span>{maxLabel ?? `${max}${unit}`}</span>
      </div>
    </div>
  );
}

export function DefinitionRow({ label, children, tone }) {
  return (
    <div className="definition-row">
      <dt>{label}</dt>
      <dd className={tone ? `tone-${tone}` : ""}>{children}</dd>
    </div>
  );
}

export function ToneDot({ tone = "neutral" }) {
  return <span className={`tone-dot tone-dot-${tone}`} aria-hidden="true" />;
}

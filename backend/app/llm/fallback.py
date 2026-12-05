"""Deterministic explanation used when no LLM is available (or when the guardrail rejects the LLM)."""
from __future__ import annotations

PLAYBOOK = {
    "mem": {
        "why": "Memory keeps growing instead of levelling off. That usually means a leak or a cache with no size limit. If it reaches the limit the operating system will kill the process (out-of-memory).",
        "simple": "The server is slowly running out of working space, like a desk piling up with papers that never get cleared.",
        "actions": ["Take a heap dump or memory profile before restarting anything.", "Roll back or disable the most recent release if growth started after it.", "Restart instances one at a time behind the load balancer.", "Add size limits and expiry to in-memory caches."],
        "troubleshoot": ["Is the growth steady (leak) or a sawtooth (normal garbage collection)?", "List the top processes by resident memory.", "Compare the start of the growth with the last deploy time."]},
    "cpu": {
        "why": "CPU is climbing, which makes requests wait in a queue, so response time grows quickly as it nears the limit. Overload can then cascade when health checks start failing.",
        "simple": "The server is working almost as hard as it can, so new work has to wait in line.",
        "actions": ["Scale out or add instances now.", "Enable rate limiting and shed non-critical work.", "Profile the busiest endpoints for hot loops or slow queries."],
        "troubleshoot": ["Did request volume rise at the same time, or only CPU?", "Check for a runaway process or a noisy neighbour.", "Look at the slowest endpoints and recent deploys."]},
    "disk": {
        "why": "Disk usage keeps growing. When the disk is full, databases and logs cannot write and the service fails.",
        "simple": "The storage is filling up and will eventually have no room left to save anything.",
        "actions": ["Rotate and compress logs.", "Remove temporary files and old backups.", "Expand the volume if the growth is legitimate."],
        "troubleshoot": ["Find the largest directories.", "Check which path is growing fastest.", "Verify log rotation is configured."]},
    "db_pct": {
        "why": "Database connection usage is rising toward the pool limit. When the pool is empty new requests wait and time out, which often shows up as a sudden latency spike.",
        "simple": "The database has a limited number of seats and they are almost all taken.",
        "actions": ["Terminate idle-in-transaction sessions.", "Reduce per-service pool sizes or add a connection pooler.", "Roll back the latest change if connections started leaking after it."],
        "troubleshoot": ["List sessions by state and age.", "Check for connections not released on error paths.", "Look for slow queries holding connections."]},
    "latency_ms": {
        "why": "Response time is elevated, a sign that something upstream is saturated or retries are piling up.",
        "simple": "Pages are getting slower because the system is struggling to keep up.",
        "actions": ["Check which resource is saturated first.", "Enable backoff and circuit breakers for retries.", "Shed load until response time recovers."],
        "troubleshoot": ["Compare latency with CPU, memory and connections.", "Check downstream dependencies.", "Look for a retry storm."]},
}


def template_explanation(fact_sheet: dict) -> str:
    risk = fact_sheet["risk_level"].upper()
    p, lo, hi = fact_sheet["failure_probability_pct"], fact_sheet["interval_pct"][0], fact_sheet["interval_pct"][1]
    horizon = fact_sheet["horizon_minutes"]
    factors = fact_sheet["top_factors"]
    lines = [f"**Risk: {risk}.** The model estimates a {p}% chance of a failure within the next {horizon} minutes "
             f"(likely range {lo}% to {hi}%, confidence {fact_sheet['confidence_pct']}%)."]
    if not factors or fact_sheet["risk_level"] == "low":
        lines.append("\n**Why:** the metrics look like normal operation and no failure pattern is developing.")
        if factors:
            lines.append(f"\nSmall watch item: {factors[0]['text']} (only {factors[0]['contribution_pts']} points of risk).")
        lines.append("\n**Suggested actions:**\n1. Keep monitoring.\n2. No action needed right now.")
        return "\n".join(lines)
    main = factors[0]
    pb = PLAYBOOK.get(main["metric_key"], PLAYBOOK["latency_ms"])
    lines.append("\n**Why this might happen:** " + pb["why"])
    lines.append("\n**What the data shows:**\n" + "\n".join(f"- {f['text']} (contributes {f['contribution_pts']} points of risk)" for f in factors))
    if fact_sheet.get("eta"):
        e = fact_sheet["eta"]
        lines.append(f"\nIf the current trend continues, {e['label']} would reach its limit in about {e['minutes']} minutes (simple extrapolation, not the ML model).")
    lines.append("\n**Preventive actions:**\n" + "\n".join(f"{i}. {a}" for i, a in enumerate(pb["actions"], 1)))
    lines.append("\n**Troubleshooting steps:**\n" + "\n".join(f"{i}. {a}" for i, a in enumerate(pb["troubleshoot"], 1)))
    if fact_sheet["similar_incidents"]:
        lines.append("\n**Similar past incidents:** " + "; ".join(f"{i['id']} ({i['title']})" for i in fact_sheet["similar_incidents"]))
    lines.append("\n**In simple words:** " + pb["simple"])
    return "\n".join(lines)

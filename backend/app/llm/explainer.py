"""Builds the fact sheet from ML output, asks the LLM to explain it, validates, falls back if needed."""
from __future__ import annotations

import logging
import time

from app.llm import guardrails
from app.llm.fallback import template_explanation
from app.llm.provider import LLMUnavailable

log = logging.getLogger(__name__)

SYSTEM = (
    "You are an SRE assistant. You explain a failure-risk assessment produced by a separate machine-learning model. "
    "RULES: (1) Use ONLY the numbers in the FACT SHEET. (2) Never estimate, invent or change any probability, percentage or time. "
    "(3) Do not use any other numbers. (4) Base advice on the FACT SHEET and the INCIDENT CONTEXT only. (5) Be concise and use plain language."
)


def build_fact_sheet(pred: dict, incidents: list[dict]) -> dict:
    return {
        "risk_level": pred["risk_level"],
        "failure_probability_pct": round(pred["probability"] * 100, 1),
        "interval_pct": [round(pred["interval_low"] * 100, 1), round(pred["interval_high"] * 100, 1)],
        "confidence_pct": round(pred["confidence"] * 100, 1),
        "horizon_minutes": pred["horizon_minutes"],
        "top_factors": [{"metric_key": f["metric"], "text": f["text"], "current": f["current"],
                         "trend_per_min": f["trend_per_min"], "contribution_pts": round(f["contribution"] * 100, 1)}
                        for f in pred["top_factors"]],
        "eta": pred["eta"] and {"label": pred["eta"]["label"], "minutes": pred["eta"]["minutes"]},
        "anomaly_detected": pred["anomaly"]["flag"],
        "similar_incidents": [{"id": i["doc_id"], "title": i["title"]} for i in incidents],
    }


def build_prompt(fact_sheet: dict, incidents: list[dict]) -> str:
    ctx = "\n".join(f"[{i['doc_id']}] {i['title']} ({i['section']}): {i['snippet']}" for i in incidents) or "(none)"
    return (
        f"FACT SHEET (from the ML model, authoritative):\n{fact_sheet}\n\n"
        f"INCIDENT CONTEXT (retrieved past incidents/runbooks, cite them by id):\n{ctx}\n\n"
        "Write, in markdown, with exactly these sections:\n"
        "**Why this might happen:** 2-3 sentences.\n"
        "**Preventive actions:** numbered list of up to 4.\n"
        "**Troubleshooting steps:** numbered list of up to 3.\n"
        "**Related incidents:** how the incident context relates to now, citing ids like INC-001.\n"
        "**In simple words:** one sentence a non-engineer would understand.\n"
        "Do not mention any number that is not in the FACT SHEET."
    )


class Explainer:
    def __init__(self, provider, cache_ttl: float = 45.0):
        self.provider = provider
        self.ttl = cache_ttl
        self._cache: dict[tuple, tuple[float, dict]] = {}

    def explain(self, pred: dict, incidents: list[dict]) -> dict:
        fs = build_fact_sheet(pred, incidents)
        key = (fs["risk_level"], tuple(f["metric_key"] for f in fs["top_factors"]), tuple(i["id"] for i in fs["similar_incidents"]))
        hit = self._cache.get(key)
        if hit and time.time() - hit[0] < self.ttl:
            return hit[1]
        result = {"text": "", "generated_by": "template", "guardrail": {"checked": False, "rejected": False, "offending": []}}
        if self.provider and fs["top_factors"] and fs["risk_level"] != "low":   # calm states need no LLM call
            try:
                text = self.provider.generate(SYSTEM, build_prompt(fs, incidents))
                ok, bad = guardrails.validate(text, fs)
                result["guardrail"] = {"checked": True, "rejected": not ok, "offending": bad}
                if ok and text:
                    result.update(text=text, generated_by=self.provider.name)
                else:
                    log.warning("LLM output rejected by guardrail (invented numbers: %s); using template", bad)
            except LLMUnavailable as exc:
                log.info("LLM unavailable (%s); using template", exc)
        if not result["text"]:
            result["text"] = template_explanation(fs)
        result["fact_sheet"] = fs
        self._cache[key] = (time.time(), result)
        return result

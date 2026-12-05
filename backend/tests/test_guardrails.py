from app.llm.explainer import Explainer, build_fact_sheet
from app.llm.guardrails import validate

FS = {"failure_probability_pct": 72.5, "interval_pct": [60.0, 80.0], "horizon_minutes": 15, "eta": {"minutes": 12.3}}


def test_accepts_numbers_from_fact_sheet_ids_and_step_numbers():
    ok, bad = validate("Risk is 72.5% (range 60% to 80%), about 12.3 minutes. See INC-002. 1. Restart. 2. Check.", FS)
    assert ok and not bad


def test_rejects_invented_probability():
    ok, bad = validate("There is a 91% chance of failure.", FS)
    assert not ok and "91%" in bad[0]


def test_rejects_invented_time():
    ok, bad = validate("It will fail in 45 minutes.", FS)
    assert not ok


class BadLLM:
    name = "bad"
    def generate(self, system, prompt):
        return "**Why:** probability is 99%."


class GoodLLM:
    name = "good"
    def generate(self, system, prompt):
        return "**Why this might happen:** memory is rising. **Related incidents:** see INC-001."


PRED = {"risk_level": "high", "probability": 0.8, "interval_low": 0.7, "interval_high": 0.9, "confidence": 0.9,
        "horizon_minutes": 15, "eta": None, "anomaly": {"flag": True},
        "top_factors": [{"metric": "mem", "text": "Memory usage is 91.0% and rising", "current": 91.0, "trend_per_min": 0.5, "contribution": 0.6}]}
INC = [{"doc_id": "INC-001", "title": "Leak", "section": "Symptoms", "snippet": "x"}]


def test_explainer_falls_back_when_llm_invents_numbers():
    out = Explainer(BadLLM()).explain(PRED, INC)
    assert out["generated_by"] == "template" and out["guardrail"]["rejected"]
    assert "99%" not in out["text"] and "80.0%" in out["text"]


def test_explainer_uses_llm_when_clean():
    out = Explainer(GoodLLM()).explain(PRED, INC)
    assert out["generated_by"] == "good"


def test_fact_sheet_contains_only_ml_numbers():
    fs = build_fact_sheet(PRED, INC)
    assert fs["failure_probability_pct"] == 80.0


def test_low_risk_gets_calm_template_and_no_llm_call():
    low = {**PRED, "risk_level": "low", "probability": 0.03, "interval_low": 0.01, "interval_high": 0.06}
    out = Explainer(BadLLM()).explain(low, INC)          # BadLLM would be rejected if it were called
    assert out["generated_by"] == "template" and not out["guardrail"]["checked"]
    assert "normal operation" in out["text"] and "Preventive" not in out["text"]
